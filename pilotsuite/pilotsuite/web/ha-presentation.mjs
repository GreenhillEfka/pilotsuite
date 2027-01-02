import {roomPilotEnabled,roomPilotReady} from './ha-room-pilot.mjs';
import {zoneModuleNames,zonePages,brainLineRule,controlSetKey,restoreControlSet,showControlGroup,zoneFacts,lightAfterrun,showZoneControls,housePreviewIntent,quickIntent,bindPlayerPress,playerPressMatches,climateIntent,stepLinks,attachDimmer,attachPlayerControls,playerControlsAvailable} from './ha-zone-controls.mjs';
import {refreshInventoryReport} from './zone-device-inventory-visual.mjs';
import {cameraView} from './ha-camera.mjs';
import {profileFor} from './ha-profile.mjs';
import {refreshRuleLabels} from './rule-flow-visual.mjs';
import {bindInsights} from './ha-insights.mjs';
import {bindRules,windowStarts,windowRuns} from './ha-rules.mjs';
import {deviceSymbol,brainShapeKeys,brainVolumeSlot,connectBrainRules,refreshBrainReadings,refreshBrainRoomCoverage,releasedBrainZoom,captureBrainView,restoreBrainView} from './brain-scene-renderer.mjs';
import {exchange} from './ha-actions.mjs';
import {cardLabels,memberTools,readMeasurement,selectedMeasurement,selectedClimateMeasurement} from './ha-member.mjs';
import {collectHaZones,zoneDeviceGroups,acceptReadings,anchorReading,liveMetric,brainMemberInfo,verifiedActiveEffects,ageHealth,ageRoomCoverage,roomProjection} from './ha-zone-data.mjs';
import {composeSelectedStockZonePane,composeSelectedStockHistory} from './stock-selected-zone-pane.mjs';
import {mountPilotSuitePresentation} from './passive-presentation-entry.mjs';
import {BRAIN_DESIGN_MESH} from './brain-semantic-mesh.mjs';

const view_id='selected-stock-zone-pane';
const names=new Map([['on','Ein'],['off','Aus'],['playing','Wiedergabe'],['paused','Pausiert'],
  ['unavailable','Nicht verfügbar'],['unknown','Unbekannt'],['standby','Standby'],['no_warning','Keine Warnung gemeldet'],['idle','Inaktiv'],['buffering','Lädt']]);
export function reportText(member){
  if(typeof member.id==='string'&&member.id.startsWith('script.')){
    if(member.state==='on')return 'Läuft';
    if(member.state==='off')return 'Inaktiv';
  }
  const value=names.get(member.state)??member.state;
  if(!value)return 'Keine Meldung';
  if(member.state==='on'&&Number.isFinite(member.brightnessPct))return value+' · '+member.brightnessPct+' %';
  return member.numeric!=null&&member.unit?value+' '+member.unit:value;
}

export function simulationMessage(sample,rule,destination,labels){
  const name=row=>labels.get(row.member_id)??row.label;
  return name(rule)+' · '+sample.message+' '+sample.data.action+' · '+name(destination)+(sample.data.music_script?' · parallel '+sample.data.music_script:'')+'.';
}
const messages=new Map([
  ['configuration','Die App-Konfiguration konnte nicht geladen werden. Prüfe das Zonenkennzeichen.'],
  ['app_access','Beim Start fehlte die HA-App-Verbindung. Prüfe im App-Protokoll die Meldung „HA app environment“.'],
  ['app_handshake','Der HA-WebSocket hat beim Verbindungsaufbau unerwartet geantwortet. Bitte nach dem HA-Start erneut laden.'],
  ['app_rejected','Home Assistant hat die App-Verbindung abgelehnt. Bitte den App-Zugriff im Supervisor prüfen.'],
  ['ingress_missing','Die HA-Einbettung fehlt. Öffne PilotSuite erneut über die HA-Seitenleiste.'],
  ['admin_required','Bitte PilotSuite als aktiver HA-Administrator öffnen.'],
  ['open_in_ha','Die Herkunft des Aufrufs ist unklar. Öffne PilotSuite erneut im Home-Assistant-Menü. Falls das im WLAN weiter auftritt, verwende die sichere HA-Adresse.'],
  ['unsupported_transport','HA hat eine unerwartete Anfragemethode übermittelt.'],
  ['approval_required','Verbinde PilotSuite einmalig mit deinem Home-Assistant-Konto. Die Freigabe erfolgt in einem eigenen HA-Tab.'],
  ['disconnected','Verbindung getrennt. Es werden keine Hausdaten angezeigt.'],
  ['owner_unknown','Öffne PilotSuite über Home Assistant. Die aktuelle Benutzerzuordnung fehlt.'],
  ['owner_mismatch','Das freigegebene HA-Konto passt nicht zum aktiven Nutzer.'],
  ['origin_mismatch','Öffne die App über dieselbe HTTPS-Adresse wie in der App-Konfiguration.'],
  ['read_unavailable','Home Assistant hat die benötigten Bestandsdaten nicht bereitgestellt.'],
  ['marker_missing','Das konfigurierte Kennzeichen für Habituszonen fehlt in den HA-Labels.'],
  ['no_matching_zones','Keine eindeutige Habituszone gefunden. Prüfe Kennzeichen, Zonenlabel und Anwesenheitssensor in HA.'],
  ['inconsistent_data','Home Assistant hat widersprüchliche Zuordnungen gemeldet.'],
  ['ha_unavailable','Home Assistant ist gerade nicht erreichbar. Es werden keine alten Werte angezeigt.'],
  ['display','Die Daten konnten keiner sicheren gemeinsamen Ansicht zugeordnet werden.']
]);
// Ephemeral tab-local selection. Never persisted, never an identity or credential.
let windowKey;
export async function post(path, signal, review=false){
  if(path!=='./snapshot'&&path!=='./disconnect')throw new Error('invalid_request');
  const headers={'X-PilotSuite-View':'zones'};
  if(path==='./snapshot'&&review===true)headers['X-PilotSuite-Label-Review']='extended';
  if(path==='./snapshot'&&globalThis.crypto?.getRandomValues){
    windowKey??=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    headers['X-PilotSuite-Window']=windowKey;
  }
  // Core serves the embedded document with no-referrer. For our own
  // same-origin POSTs let the browser supply just the origin, never an
  // ingress path. This also covers WebKit on local HTTP without Fetch Metadata.
  const r=await fetch(path,{method:'POST',credentials:'same-origin',mode:'same-origin',
    referrerPolicy:globalThis.location?.protocol==='http:'?'strict-origin':'',
    headers,redirect:'error',cache:'no-store',signal});
  const data=await r.json();
  if(!r.ok)throw new Error(messages.has(data?.status)?data.status:'ha_unavailable');
  return data;
}

// Identity is the HA anchor registry ID and the selected label together.
// Only current, explicit, non-conflicting choices can claim a design shape.
const slotName=id=>{
  const [basis,level]=id.split('~');
  const [side,part,height]=basis.split(':')[1].split('-');
  const title=side==='C'?'Mitte oben':[side==='L'?'Links':'Rechts',
    ({front:'vorne',mid:'mittig',rear:'hinten'})[part],height==='upper'?'oben':'unten'].join(' · ');
  return level?title+' · Teil '+(Number(level)+1):title;
};
// Symbolic positions only within an explicitly assigned design volume.
// Convex combinations of the cell centre and verified mesh vertices stay
// inside the cell. Never use a location, label order or another zone's slot.
const faces=new Map(BRAIN_DESIGN_MESH.faces.map(f=>[f.face_id,f]));
function visualMarkers(zone,slot){
  const members=zone.input?.deviceContent?.entity_metadata??[];
  const vertices=[...new Set(slot.faces.flatMap(f=>faces.get(f.face_id).polygon))];
  const ordered=[...members].sort((a,b)=>a.member_id.localeCompare(b.member_id));
  return ordered.map(({member_id},i)=>{
    const step=(i*0.6180339887498949)%1;
    const vertex=BRAIN_DESIGN_MESH.vertices[vertices[Math.floor(step*vertices.length)]];
    const radius=0.28+0.52*((i*0.4142135623730951)%1);
    const position=slot.geometry.center.map((v,k)=>v+radius*(vertex[k]-v));
    return {member_id,position};
  });
}


export function designFor({zones,slots},showMembers=false){
  if(!Array.isArray(slots)||!slots.length||slots.length>brainShapeKeys.length||!zones.length)return null;
  const snapshot_id=zones[0].scope.snapshot_id,claims=new Map(),claimed=new Set(),duplicate=new Set();
  for(const entry of slots){
    if(!brainVolumeSlot(entry?.shape_id))continue;
    const {shape_id,zone_id}=entry;
    if(claimed.has(zone_id))duplicate.add(zone_id);
    claimed.add(zone_id);
    claims.set(shape_id,claims.has(shape_id)?null:entry);
  }
  const result=[];
  // Keep the original display order and use stable identifiers for subdivisions.
  const order=[...BRAIN_DESIGN_MESH.slots.map(s=>s.shape_id),...brainShapeKeys.slice(BRAIN_DESIGN_MESH.slots.length)];
  for(const key of order){
    const row=claims.get(key);
    if(!row||duplicate.has(row.zone_id))continue;
    const {zone_id,label_id}=row,slot=brainVolumeSlot(key);
    const match=zones.filter(({scope})=>scope.zone_id===zone_id&&scope.tag===label_id&&
      scope.snapshot_id===snapshot_id&&scope.revision===snapshot_id);
    if(match.length!==1)continue;
    result.push({scope:{snapshot_id,revision:match[0].scope.revision,zone_id},geometry:slot.geometry,...(showMembers?{placements:visualMarkers(match[0],slot)}:{})});
  }
  return result.length?{snapshot_id,zones:result}:null;
}


export async function saveLayout(data,signal){
  const res=await fetch('./layout',{method:'POST',credentials:'same-origin',mode:'same-origin',
    referrerPolicy:globalThis.location?.protocol==='http:'?'strict-origin':'',
    headers:{'X-PilotSuite-View':'zones','Content-Type':'application/json'},
    body:JSON.stringify(data),redirect:'error',cache:'no-store',signal});
  const result=await res.json();
  if(!res.ok||result.status!=='saved'||!Array.isArray(result.slots)||!result.layout_ref)
    throw new Error('layout_expired');
  return result;
}

export function editLayout(doc,editor,view,current,save,apply){
  const {box,fields,suggest,save:submit,note}=editor;
  const controls=[];
  const option=(parent,text,value)=>{
    const opt=doc.createElement('option');
    opt.textContent=text;opt.value=value;parent.append(opt);
  };
  fields.textContent='';note.textContent='';submit.disabled=false;suggest.disabled=false;
  const choices=new Set(brainShapeKeys.slice(0,Math.max(BRAIN_DESIGN_MESH.slots.length,view.zones.length)));
  for(const row of view.slots??[])if(brainVolumeSlot(row?.shape_id))choices.add(row.shape_id);
  if(Array.isArray(view.layout_reserved))for(const key of view.layout_reserved)choices.delete(key);
  const assign=(select,key)=>{
    if(key&&choices.size>64&&select.children.length<=2){
      select.textContent='';option(select,'Ohne Form','');option(select,slotName(key),key);
    }
    select.value=key;
  };
  for(const {title,scope} of view.zones){
    const label=doc.createElement('label'),select=doc.createElement('select');
    label.textContent=title;
    option(select,'Ohne Form','');
    // Large installations only need a full option list on the active row.
    const fill=()=>{
      if(select.children.length===choices.size+1)return;
      const value=select.value;
      select.textContent='';option(select,'Ohne Form','');
      for(const key of choices)option(select,slotName(key),key);
      select.value=value;
    };
    if(choices.size>64)select.onfocus=select.onpointerdown=fill;
    else fill();
    label.append(select);fields.append(label);controls.push({select,scope});
  }
  const sync=()=>{
    const main=designFor(view);
    const selected=new Map(main?.zones.map(x=>[x.scope.zone_id,x.geometry.shape_id]));
    for(const {select,scope:{zone_id:id}} of controls)assign(select,selected.get(id)??'');
    return main;
  };
  sync();box.hidden=false;
  if(view.layout_unavailable){
    for(const {select} of controls)select.disabled=true;
    submit.disabled=suggest.disabled=true;
    submit.onclick=suggest.onclick=null;
    note.textContent='Gespeicherte Zuordnung nicht verfügbar. Bitte aktualisiere die Hausansicht.';
    return;
  }
  submit.disabled=suggest.disabled=false;
  suggest.onclick=()=>{
    if(!current())return;
    const used=new Set(controls.map(c=>c.select.value));
    const free=[...choices].filter(key=>!used.has(key));
    const pending=controls.filter(c=>!c.select.value);
    const count=Math.min(pending.length,free.length);
    for(let i=0;i<count;i++)assign(pending[i].select,free[i]);
    note.textContent=!pending.length?'Alle Zonen sind bereits zugeordnet.':
      !count?'Keine freie Region verfügbar.':
      'Vorschlag zur Prüfung. Erst beim Speichern wird er übernommen.'+
      (count<pending.length?' Für weitere Zonen ist keine freie Region verfügbar.':'');
  };
  const disable=value=>{
    submit.disabled=suggest.disabled=value;
    for(const {select} of controls)select.disabled=value;
  };
  submit.onclick=async()=>{
    if(!current()||submit.disabled)return;
    const slots=controls.filter(c=>c.select.value).map(({select,scope})=>({
      zone_id:scope.zone_id,label_id:scope.tag,shape_id:select.value}));
    if(new Set(slots.map(x=>x.shape_id)).size!==slots.length){
      note.textContent='Eine Form ist mehrfach belegt. Bitte wähle für jede Zone eine eigene Form.';
      return;
    }
    disable(true);note.textContent='Zuordnung wird gespeichert …';
    try{
      const data=await save({ref:view.layout_ref,slots});
      if(!current())return;
      view.slots=data.slots;view.layout_ref=data.layout_ref;
      view.layout_overflow=data.layout_overflow;
      note.textContent='Zuordnung gespeichert.';
      const chosen=sync();
      apply(chosen);
      if(chosen&&doc.querySelector?.('[data-brain-jump]')){
        button(note,'Brain öffnen',()=>{
          const jump=doc.querySelector('[data-brain-jump]');
          if(current()&&jump?.isConnected){box.open=false;jump.click();}
        });
      }
    }catch{
      if(current())note.textContent='Speichern nicht bestätigt. Bitte aktualisiere die Hausansicht und prüfe die Zuordnung.';
    }finally{if(current())disable(false);}
  };
}

// HA may replace the iframe when the sidebar changes. The tab can carry
// one short-lived navigation hint, never a snapshot, name, user identifier,
// request, dialog, draft, command or layout reference. A fresh HA read and
// a unique match in its current scope are required even for this hint.
const paneKey='pilotsuite:reading-position:v1';
const paneTabs=new Set([...Object.keys(zoneModuleNames()),...Object.keys(zonePages)]);
const paneSections=new Set(['detail','brain','settings',...Object.keys(zonePages)]);
function matchingPane(section,tab){
  return paneSections.has(section)&&(!Object.hasOwn(zonePages,section)||section===tab);
}
// No registry IDs, actions, state, drafts or device names in session storage.
// A short ordinal is useful only in a fresh, identical, owner-bound inventory.
function paneMembers(view,id){
  const rows=view?.zones?.find(z=>z.scope.zone_id===id)?.input?.deviceContent?.entity_metadata;
  if(!rows?.length||rows.length>100000)return [];
  const ids=rows.map(r=>r.member_id).sort();
  return new Set(ids).size===ids.length?ids:[];
}
function validPosition(pos){
  return Array.isArray(pos)&&pos.length===3&&pos.every(Number.isSafeInteger)&&
    pos[0]>=0&&pos[0]<pos[1]&&pos[1]<=100000&&Math.abs(pos[2])<=4096;
}
function readingPosition(doc,view,id,prefs){
  const win=doc.defaultView,panel=doc.getElementById?.('ps-module-body');
  if(prefs.section!=='detail'||!(win?.scrollY>0)||!panel||panel.dataset.active!==prefs.module)return;
  const top=win.innerHeight*.25;
  let best,dist=Infinity;
  for(const card of panel.querySelectorAll('article[data-direct-member]')){
    const rect=card.getBoundingClientRect();
    if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=win.innerHeight)continue;
    const d=Math.abs(rect.top-top);
    if(d<dist){best=[card.dataset.directMember,Math.round(rect.top)];dist=d;}
  }
  if(!best)return;
  const members=paneMembers(view,id),pos=[members.indexOf(best[0]),members.length,best[1]];
  if(validPosition(pos))return pos;
}
function paneHint(view,id,prefs,at,pos){
  const key=view?.view_keys?.[id];
  if(view?.events?.connected!==true||typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key)||
     !matchingPane(prefs.section,prefs.module))return null;
  const tab=paneTabs.has(prefs.module)?prefs.module:null;
  return {key,at,tab,section:prefs.section,...(tab&&prefs.section==='detail'&&validPosition(pos)?{pos}:{})};
}
function savePane(doc,hint){
  try{
    const store=doc.defaultView?.sessionStorage;
    store?.removeItem(paneKey);
    if(hint)store?.setItem(paneKey,JSON.stringify(hint));
  }catch{} // Private storage may be disabled.
}
export function rememberPane(doc,view,id,prefs,now=Date.now()){
  savePane(doc,paneHint(view,id,prefs,now,readingPosition(doc,view,id,prefs)));
}
export function takePane(doc,view,now=Date.now()){
  try{
    const store=doc.defaultView?.sessionStorage,text=store?.getItem(paneKey);
    store?.removeItem(paneKey);
    if(!text||text.length>220||view?.events?.connected!==true)return null;
    const {key,at,tab,section,pos}=JSON.parse(text);
    if(!Number.isSafeInteger(at)||!Number.isSafeInteger(now)||now<at||now-at>=90000||
        typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key)||
        !matchingPane(section,tab)||!(tab===null||paneTabs.has(tab)))return null;
    const hits=view.zones.filter(z=>view.view_keys?.[z.scope.zone_id]===key);
    if(hits.length===1)return {zone_id:hits[0].scope.zone_id,module:tab,section,
      ...(tab&&section==='detail'&&validPosition(pos)?{pos}:{})};
  }catch{}
  return null;
}

// The house and Brain need the other zones' projections, never the
// disposable device-card DOM. Keep the full input for actual selection.
export function otherZoneView(doc,input,plan){
  const {deviceContent,...summary}=input;
  const view=composeSelectedStockZonePane(doc,summary,{plan,stockSnapshotText:reportText});
  if(view.status!=='assembled')throw new Error('display');
  return view.appView.zoneViews[0];
}

export function startHaPresentation({root,status,picker,connect,disconnect,refresh,plan,request=post,editor=null,save=saveLayout,readSeries=readMeasurement,actions=null}){
  const doc=root.ownerDocument;
  let active=null,session=null,choice=null,choosePane=null,selected=null,seq=0,stopped=false,disconnecting=false;
  let dockZone=null,visibleView=null,parked=null,interruptedPane=null;
  const preferences={section:'house',module:null,defaults:new Map()};
  // Session display preference, not entity data or a HA configuration.
  // Refreshes and native card returns keep a deliberate user choice.
  const brainValuePreferences={values:false,zoneValues:true};
  let interacted=false,interaction=0,intent=0,paused=false,closeCameras=()=>{},refreshStarts=null,endStarts=null,refreshValues=null,refreshHealth=null,refreshRoomCoverage=null;
  const live=doc.getElementById?.('ps-live');
  const notify=text=>{if(live&&live.textContent!==text){live.textContent=text;live.hidden=!text;}};
  const clear=()=>{
    active?.abort();active=null;visibleView=null;
    clearView();
  };
  function clearView(){
    dockZone?.(false);dockZone=null;
    endStarts?.();endStarts=refreshStarts=refreshValues=refreshHealth=refreshRoomCoverage=null;
    closeCameras();closeCameras=()=>{};
    notify('');
    actions?.releaseZone();
    const menu=doc.getElementById?.('ps-navigation');
    if(menu){menu.hidden=true;menu.textContent='';}
    const board=doc.getElementById?.('ps-zones');
    if(board){board.replaceChildren();board.hidden=true;}
    const jump=doc.getElementById?.('ps-jumps');
    if(jump){jump.textContent='';jump.hidden=true;}
    const rules=doc.getElementById?.('ps-rules');
    if(rules){rules.textContent='';rules.hidden=true;rules.ontoggle=null;}
    actions?.membership?.(()=>null);
    const profile=doc.getElementById?.('ps-profile');
    if(profile){profile.textContent='';profile.hidden=true;profile.open=false;}
    const insights=doc.getElementById?.('ps-insights');
    if(insights){insights.ontoggle=null;insights.textContent='';insights.hidden=true;insights.open=false;}
    const styx=doc.getElementById?.('ps-styx');
    if(styx){styx.ontoggle=null;styx.textContent='';styx.hidden=true;}
    session?.release();
    session=null;choice=null;choosePane=null;
    root.textContent='';picker.textContent='';picker.disabled=true;root.hidden=true;
    if(connect)connect.hidden=true;if(disconnect)disconnect.hidden=true;
    if(editor){
      editor.box.hidden=true;editor.box.open=false;editor.fields.textContent='';
      editor.suggest.onclick=null;editor.save.onclick=null;editor.note.textContent='';
    }
  };
  function inform(code,fallback=messages.get('ha_unavailable')){
    status.textContent=code==='ha_unavailable'?fallback:messages.get(code)??fallback;
    if(connect)connect.hidden=!['approval_required','disconnected'].includes(code);
    if(disconnect)disconnect.hidden=!['marker_missing','no_matching_zones','owner_mismatch','read_unavailable','inconsistent_data','display'].includes(code);
  }

  function display(result,received=performance.now(),draft=null,previousPins=null){
    const {zones}=result;
    if(!zones.length){inform(result.reason);return;}
    const markers=doc.getElementById?.('brain-markers');
    let brainLayout=designFor(result,markers?.checked);
    if(markers){
      markers.onchange=()=>{
        if(active!==generationId||stopped)return;
        brainLayout=designFor(result,markers.checked);
        choice(selected);
      };
    }
    const titles=new Map(zones.map(z=>[z.scope.zone_id,z.title]));
    // The tile count and the mounted list share this snapshot's one grouping.
    const grouped=new Map(zones.map(z=>[z,zoneDeviceGroups(z).groups]));
    const facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
    const networks=new Map(zones.map(z=>[z.scope.zone_id,facts.get(z).rules]));
    let effectDirty=false;
    const syncEffectProofs=()=>{
      const proven=verifiedActiveEffects(zones,result.active_effects,result.effectEvents??result.events);
      for(const rules of networks.values())for(const item of rules){
        const prior=item.activeEffects??[],next=proven.get(item.program)??[];
        if(prior.length!==next.length||prior.some((row,i)=>row.key!==next[i].key)){
          item.activeEffects=next;effectDirty=true;
        }
      }
    };
    syncEffectProofs();
    // Reuse the exact live anchor shown on each zone tile, including when
    // another zone is selected. Never infer occupancy from a light or a run.
    const byZone=new Map(zones.map(z=>[z.scope.zone_id,z]));
    // Sticky pilot authority boundary: a malformed/retired projected DTO
    // must not reopen any older zone-level configuration writer.
    const roomPilot=z=>roomPilotEnabled(z,preferences);
    const brainRooms=scope=>{
      const owner=byZone.get(scope?.zone_id);
      return owner&&roomPilot(owner)&&roomPilotReady(owner,preferences)&&['zone_id','revision','snapshot_id'].every(k=>owner.scope[k]===scope[k])?
        roomProjection(owner):null;
    };
    // The overview and the selected segment must use the same local
    // membership, even for a physical device shared across several zones.
    // Shared across both surfaces and zone changes within this mounted view.
    const brainDisplay={};
    const regionInventory=scope=>{
      const owner=byZone.get(scope?.zone_id);
      return owner&&owner.scope.revision===scope.revision&&owner.scope.snapshot_id===scope.snapshot_id?
        {scope:owner.scope,rows:owner.input.deviceContent.entity_metadata.map(row=>({...row,...brainMemberInfo(owner,row)})),
         devices:grouped.get(owner)}:null;
    };
    // Use the same accepted, mutable HA reading as the zone card, including
    // other regions on the overview. Never bind by display name or device.
    const pointState=(scope,row)=>{
      const owner=byZone.get(scope.zone_id);
      if(!owner||owner.scope.revision!==scope.revision||owner.scope.snapshot_id!==scope.snapshot_id)return null;
      const entry=owner.liveReports.get(row.member_id);
      if(!entry||entry.row.snapshot_id!==scope.snapshot_id||entry.row.entity_id!==row.entity_id||
         entry.row.device_id!==row.device_id||owner.deviceLinks.get(entry.link)?.row!==entry.row)return null;
      return entry.link.stock_member.state;
    };
    const zonePresence=scope=>{
      const owner=byZone.get(scope?.zone_id);
      if(!owner||owner.scope.revision!==scope.revision||owner.scope.snapshot_id!==scope.snapshot_id)return 'unknown';
      return facts.get(owner).presence??'unknown';
    };
    // Resolve house names once from this snapshot. The Brain and local
    // controls keep their independent, selected-zone disambiguation.
    const houseRows=new Map();
    for(const z of zones)for(const row of z.input.deviceContent.entity_metadata){
      const prev=houseRows.get(row.member_id);
      if(!prev)houseRows.set(row.member_id,row);
      else if(prev.label!==row.label)houseRows.set(row.member_id,{...prev,label:prev.entity_id});
    }
    const houseNames=cardLabels([...houseRows.values()]);
    const formatHouseMember=id=>{
      const row=houseRows.get(id);
      return row?(houseNames.get(row)??row.label):id;
    };
    const otherViews=new Map(),profile=profileFor(result,previousPins);
    let observed=received;
    let restoreReport;
    const programs=new Map();
    for(const z of zones)for(const item of z.programs)
      if(item.row.domain==='automation'&&(item.hasGraph||item.startRevision))
        programs.set(item.row.entity_id,item);
    result.hasRules=programs.size>0;
    result.hasReadings=zones.some(z=>z.liveReports.size>0||z.anchorReport?.stamp!=null);
    const formatZone=id=>titles.get(id)??id;
    const labels=new Map();
    const generationId=active;
    let generation=0;
    for(const z of zones){
      const o=doc.createElement('option');
      o.value=z.scope.zone_id;o.textContent=z.title;picker.append(o);
    }
    // The house has no selected zone. Keep native option indices stable.
    const chooser=picker.closest?.('label');
    const offerOverview=!!chooser&&!!doc.getElementById?.('ps-navigation');
    if(offerOverview){
      const all=doc.createElement('option');
      all.value='';all.textContent='Alle Zonen';picker.append(all);
    }
    let showRulePath=null,launchHouseOriginal=null,launchHousePresence=null;
    // A line in another region uses the same zone remount as a region tap.
    // Preserve the overview pose, but never retain an element from the old frame.
    function focusRegion(zoneId,shapeId,line=null){
      picker.focus({preventScroll:true});
      if(doc.activeElement!==picker)return false;
      const previous=root.querySelector('.ps-anatomical');
      const zoom=line?captureBrainView(previous):releasedBrainZoom(previous);
      preferences.section='brain';
      choice(zoneId);
      const fresh=byKey(root,'[data-shape-id]','data-shape-id',shapeId);
      const panel=fresh?.closest('.ps-brain-3d');
      if(!panel||selected!==zoneId)return false;
      panel.tabIndex=-1;
      panel.focus({preventScroll:true});
      const activate=()=>{
        if(generationId!==active||stopped||doc.hidden||!fresh.isConnected||
            selected!==zoneId||doc.activeElement!==panel)return;
        if(!line)fresh.click();
        if(zoom){
          const now=captureBrainView(panel);
          const restore=line?now?.level==='full'&&zoom.level==='full':
            now?.level==='zone'&&now.zone_id===zoom.zone_id&&now.shape_id===zoom.shape_id;
          if(restore)restoreBrainView(panel,{...now,orbit:zoom.orbit});
        }
        const canvas=panel.querySelector('canvas.ps-brain-3d__canvas')??panel.querySelector('canvas');
        panel.scrollIntoView({block:'start'});
        canvas?.focus({preventScroll:true});
        if(line&&canvas&&doc.activeElement===canvas)
          showRulePath?.(line.scope,line.id,line.revision,canvas,line.edgeId);
      };
      if(fresh.disabled)panel.addEventListener('ps-atlas-ready',activate,{once:true});
      else activate();
      return true;
    }
    function choose(id){
      if(generationId!==active||stopped||!root.isConnected)return;
      showRulePath=launchHouseOriginal=launchHousePresence=null;
      dockZone?.(false);dockZone=null;
      const zone=zones.find(z=>z.scope.zone_id===id);
      if(!zone)throw new Error('display');
      // A shared player's name may be unique in the next zone but collide here.
      // Capture precisely the labels shown on the selected zone's device cards.
      const rows=zone.input.deviceContent.entity_metadata,qualified=cardLabels(rows);
      labels.clear();
      for(const row of rows)labels.set(row.member_id,qualified.get(row)??row.label);
      const context={view_id,...zone.scope,...zone.input.layout};
      const otherZoneViews=zones.filter(z=>z!==zone).map(z=>{
        if(!otherViews.has(z))otherViews.set(z,otherZoneView(doc,z.input,plan));
        return otherViews.get(z);
      });
      const input={...zone.input,otherZoneViews};
      closeCameras();closeCameras=()=>{};
      generation++;
      if(session.select({generation,context}).status!=='selected')throw new Error('display');
      const out=session.deliver({delivery:{generation,context,input},brainLayout});
      if(out.status!=='mounted'||out.presentation?.house_status!=='presented'||
          out.result.device_content_status!=='included')throw new Error('display');
      otherViews.set(zone,out.result.appView.zoneViews[0]);
      actions?.releaseZone();
      if(selected!==id){
        preferences.module=null;
        if(!['house','brain','settings'].includes(preferences.section))preferences.section='detail';
      }
      let homePick=false;
      function updateStatus(){
        const time=new Date(zone.scope.snapshot_id.split(' · ')[0]).toLocaleTimeString('de-DE');
        status.textContent=zones.length+(zones.length===1?' Zone · ':' Zonen · ')+(homePick?'Alle Zonen':zone.title)+' · Abgerufen um '+time+
          (result.incomplete?' · Weitere Zuordnungen unklar.':result.excluded?' · '+result.excluded+' nicht eindeutig zugeordnet.':'')+
          (result.layout_unavailable?' · Brain-Zuordnung momentan nicht verfügbar.':
            brainLayout?' · Brain mit '+brainLayout.zones.length+' von '+zones.length+' Zonen.':
            editor?' · Unter „Brain anordnen“ kannst du die Regionen zuweisen.':'');
      }
      selected=picker.value=id;
      choosePane=null;
      const ticket=generation;
      const current=()=>generationId===active&&ticket===generation&&!stopped&&!doc.hidden&&
        root.isConnected&&selected===id&&picker.value===(homePick?'':id);
      const cards=mountedCards(root);
      const {original,originalPoint,pointCheck}=originalControls(doc,zone,cards,current,()=>intent);
      // A house opener is an explicit navigation gesture, not a new
      // command owner. Only the exact currently mounted native form may
      // submit; no other zone's form, action reference or member alias.
      launchHouseOriginal=(member,role,origin,preview=false)=>{
        const exact=rows.filter(row=>row.member_id===member.member_id&&row.entity_id===member.entity_id);
        const bound=()=>current()&&preferences.section==='house'&&exact.length===1&&exact[0]===member&&
          origin?.isConnected&&origin.getAttribute('aria-busy')!=='true'&&
          origin.dataset[preview?'housePreviewMember':'houseMember']===member.member_id&&
          origin.dataset[preview?'housePreviewRole':'houseRole']===role&&
          origin.closest('.ps-z-house-card')?.dataset.houseZone===id&&
          !origin.closest('[hidden],[inert]')&&origin.checkVisibility?.()!==false&&
          (role==='end'&&zone.endScript===member&&member.domain==='script'||
           role==='light'&&member.domain==='light'&&zone.platforms.get(member.member_id)==='group');
        if(!bound())return;
        if(!preview){
          actions?.releaseHouse?.();
          return original(member.member_id,origin);
        }
        const fresh=()=>housePreviewIntent(zone,facts.get(zone),zones,member,role);
        const intent=fresh();
        if(!intent||origin.disabled||!actions?.openEntity)return;
        // Reuse the existing owner-confirmed HA action preview. The house
        // label and the read-time group extent do not establish authority.
        const house={zone_id:id,tag:zone.scope.tag,anchor:zone.scope.anchor,role,
          member_id:member.member_id,entity_id:member.entity_id,y:origin.getBoundingClientRect().top};
        origin.focus({preventScroll:true});
        if(doc.activeElement!==origin)return;
        actions.openEntity(member,bound,origin,intent.action,{},{
          name:zone.title+' · '+member.label+' · '+member.entity_id,title:intent.title,state:intent.state,house,
          // The server owns the original and fresh leaf-set proof. Only
          // this selected group's existing snapshot member key is sent.
          ...(role==='light'?{houseLight:{count:intent.count,shared:intent.shared,selection:{
            ref:result.layout_ref,zone_id:id,label_id:zone.scope.tag,
            member_id:member.member_id,entity_id:member.entity_id}}}:{}),
          ready:()=>bound()&&!origin.disabled&&JSON.stringify(fresh())===JSON.stringify(intent)
        });
      };
      memberTools(root,zone,result,current,async (fields,opener,active)=>{
        let reply;
        try{
          reply=await readSeries(fields,AbortSignal.any([generationId.signal,AbortSignal.timeout(45000)]));
        }catch(e){
          if(current()&&['admin_required','approval_required','owner_mismatch','owner_unknown','selection_expired'].includes(e.message)){
            clear();inform(e.message==='selection_expired'?'read_unavailable':e.message);
          }
          throw e;
        }
        if(!active()||!cards.get(fields.member_id)?.contains(opener))return null;
        if(reply?.status==='history_climate')return selectedClimateMeasurement(doc,zone,fields.member_id,reply);
        const input=selectedMeasurement(zone,fields.member_id,reply);
        return composeSelectedStockHistory(doc,input,{plan,stockSnapshotText:reportText});
      },context=>note?.history(context),pointCheck);
      const inspector=root.querySelector?.('.ps-anatomical .ps-brain-inspector');
      if(inspector&&markers&&brainLayout?.zones.length){
        const toggle=button(inspector,markers.checked?'Gerätepunkte ausblenden':'Gerätepunkte einblenden',()=>{
          if(!current()||!toggle.isConnected||!markers.isConnected||markers.disabled)return;
          // The old pane must be free of focus before the owner's existing redraw.
          picker.focus({preventScroll:true});
          if(!current()||doc.activeElement!==picker)return;
          markers.click();
          const updated=root.querySelector('.ps-anatomical');
          if(updated){
            updated.querySelector('.ps-brain-inspector button[aria-pressed]')?.focus({preventScroll:true});
            updated.scrollIntoView({block:'start'});
          }
        });
        toggle.setAttribute('aria-pressed',String(markers.checked));
      }
      for(const card of cards.values())if(card)compactMemberMetadata(card);
      // Report pages are created lazily. Use the same mounted member and
      // verified original form as the zone and Brain, including shared IDs.
      const reports=root.querySelector?.('[data-overview-group="house-members"]');
      // The live controls already head the zone. Keep the original report
      // and its rule links together, one disclosure away, without cloning it.
      const moduleReport=root.querySelector?.('.ps-presentation-root__selected .ps-module-detail');
      if(reports&&moduleReport&&!moduleReport.closest('.ps-zone-report')){
        const fold=doc.createElement('details'),heading=doc.createElement('summary');
        fold.className='ps-zone-report';
        heading.textContent='Moduldetails · '+zone.title;
        moduleReport.before(fold);
        fold.append(heading,moduleReport);
      }
      function mountReportRow(row){
        if(!current()||!row.open||!row.matches?.('details.ps-house-overview__member')||
           !reports.contains(row)||row.querySelector('.ps-report-tools'))return;
        const member=row.dataset.memberId;
        for(const line of row.querySelectorAll('li[data-report-zone]')){
          const owner=byZone.get(line.dataset.reportZone);
          const local=owner?.input.deviceContent.entity_metadata.filter(item=>item.member_id===member);
          if(local?.length!==1||houseRows.get(member)?.entity_id!==local[0].entity_id)continue;
          const tools=controls(line);
          tools.classList.add('ps-report-tools');
          const show=(origin,original)=>{
            if(!current()||!origin.isConnected||!row.open||!reports.contains(origin))return;
            const same=owner===zone;
            if(!same){
              const group=row.closest('.ps-house-overview__report-group');
              const query=group?.querySelector('.ps-report-filter')?.value;
              picker.focus({preventScroll:true});
              if(!current()||doc.activeElement!==picker)return;
              preferences.section='detail';
              choice(owner.scope.zone_id);
              if(generationId!==active||stopped||doc.hidden||selected!==owner.scope.zone_id||
                 picker.value!==selected)return;
              origin=restoreReport?.(group?.dataset.group,query,member,owner,original);
              if(!origin?.isConnected)return;
            }
            const card=(same?cards:mountedCards(root)).get(member);
            if(!card?.isConnected)return;
            if(!original){
              linkMember(root,card,origin);
              presentHere(card,origin);
              return;
            }
            const form=card.querySelector('form[action="./original"]');
            const submit=form?.querySelector('button[type="submit"]');
            if(!submit?.isConnected)return;
            if(same)origin.focus({preventScroll:true});
            else visit(origin);
            if(doc.activeElement===origin)form.requestSubmit();
          };
          button(tools,'Zur Gerätekarte',b=>show(b,false)).dataset.reportAction='card';
          if(result.layout_ref)button(tools,'Original in HA',b=>show(b,true)).dataset.reportAction='original';
        }
      }
      reports?.addEventListener?.('toggle',event=>mountReportRow(event.target),true);
      restoreReport=(key,query,member,owner,original)=>{
        if(!current()||zone!==owner||!reports?.isConnected)return;
        const group=byKey(reports,'details[data-group]','data-group',key);
        if(!group)return;
        group.open=true;
        const filter=group.querySelector('.ps-report-filter');
        if(filter){
          if(query){filter.value=query;filter.dispatchEvent(new doc.defaultView.Event('input'));}
          group.dispatchEvent(new doc.defaultView.CustomEvent('ps-report-reveal',{detail:member}));
        }
        const row=byKey(group,'details[data-member-id]','data-member-id',member);
        if(!row)return;
        row.open=true;mountReportRow(row);
        const line=byKey(row,'li[data-report-zone]','data-report-zone',owner.scope.zone_id);
        if(line)return byKey(line,'[data-report-action]','data-report-action',original?'original':'card');
      };
      const own=byKey(root,'[data-zone-id]','data-zone-id',zone.scope.zone_id);
      const nativeRows=firstById(own,'[data-native-id]','data-native-id');
      const ruleRows=firstById(root,'article[data-rule-id]','data-rule-id');
      const local=facts.get(zone);
      const entries=new Map(Object.values(local.groups).flat().map(x=>[x.row.member_id,x]));
      const detailVolumes=bindZoneNavigation(doc,root,zone,current,actions,cards,own,nativeRows,ruleRows,
        !!editor&&!!result.layout_ref&&!brainLayout?.zones.length,labels,entries);
      actions?.membership?.(()=>current()?profile.index:null,(row,house=null,helper=null)=>{
        if(!current()||!/^registry:[a-f0-9]{32}$/.test(row.member_id)||
           rows.filter(m=>m.entity_id===row.entity_id&&m.member_id===row.member_id).length!==1)return null;
        const {zone_id,tag,anchor}=zone.scope;
        if(helper){
          if(house||helper.zone_id!==zone_id||helper.tag!==tag||helper.anchor!==anchor||
             helper.member_id!==row.member_id||helper.entity_id!==row.entity_id||row.domain!=='input_number')return null;
          const actual=rows.find(r=>r.member_id===row.member_id&&r.entity_id===row.entity_id);
          const rule=facts.get(zone).rules.find(r=>r.id===helper.rule_id&&r.revision===helper.revision&&r.refs.includes(actual));
          if(!rule||rule.program.startRevision!==helper.revision)return null;
          const board=doc.getElementById('ps-zones');
          const surface=helper.surface??'rule';
          if(!['rule','soundcloud'].includes(surface))return null;
          const editors=Array.from(board?.querySelectorAll('[data-rule-helper-id]')??[]).filter(e=>
            e.dataset.ruleHelperId===row.entity_id&&e.dataset.ruleHelperRevision===helper.revision&&e.dataset.ruleHelperSurface===surface&&
            (surface==='soundcloud'?e.closest('[data-soundcloud-rule]')?.dataset.soundcloudRule:e.closest('[data-rule]')?.dataset.rule)===helper.rule_id);
          const editor=editors.length===1?editors[0]:null;
          const button=editor?.querySelector('summary');
          if(!editor?.isConnected||!button)return null;
          const plan=board.querySelector('.ps-module-plan');
          const entries=Array.from(plan?.querySelectorAll('[data-module-rule]')??[]).filter(e=>
            e.dataset.moduleRule===rule.id&&e.dataset.moduleRevision===rule.revision);
          const entry=entries.length===1?entries[0]:null;
          const show=shape=>{
            if(!current()||!editor.isConnected)return;
            if(shape?.plan&&plan?.isConnected)plan.open=true;
            if(shape?.entry&&entry?.isConnected)entry.open=true;
            for(let el=editor;el&&el!==board;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
            visit(button);
          };
          return {key:JSON.stringify(['helper',surface,zone_id,tag,anchor,rule.id,rule.revision,row.entity_id,row.member_id,actual.device_id]),
            shape:{plan:plan?.open===true,entry:entry?.open===true},visit:show,
            reading:()=>{
              const value=facts.get(zone).helpers.get(actual);
              return current()&&value?{state:value.state,unit:value.unit}:null;
            },
            refreshHelper:async origin=>{
              if(!current()||!origin?.isConnected||!editor.contains(origin))return null;
              return await read(false,null,{origin,pins:profile.pinSelection()})?true:null;
            }};
        }
        if(house){
          if(preferences.section!=='house'||house.zone_id!==zone_id||house.tag!==tag||house.anchor!==anchor||
             house.member_id!==row.member_id||house.entity_id!==row.entity_id)return null;
          const local=rows.find(r=>r.member_id===row.member_id&&r.entity_id===row.entity_id);
          if(!(house.role==='end'&&zone.endScript===local&&local?.domain==='script'||
               house.role==='light'&&local?.domain==='light'&&zone.platforms.get(row.member_id)==='group'))return null;
          const board=doc.getElementById('ps-zones');
          const tile=board&&byKey(board,'.ps-z-house-card[data-house-zone]','data-house-zone',zone_id);
          const preview=()=>Array.from(tile?.querySelectorAll('[data-house-preview-member]')??[]).find(b=>
            b.dataset.housePreviewMember===row.member_id&&b.dataset.housePreviewRole===house.role);
          const originalButton=()=>Array.from(tile?.querySelectorAll('[data-house-member]')??[]).find(b=>
            b.dataset.houseMember===row.member_id&&b.dataset.houseRole===house.role);
          const target=()=>{const b=preview();return b&&!b.disabled?b:originalButton();};
          if(!tile?.isConnected||!target())return null;
          const showAt=(b,y,focus=false)=>{
            if(!current()||!b?.isConnected||preferences.section!=='house')return;
            for(let p=b.parentElement;p&&p!==tile;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
            if(focus)b.focus({preventScroll:true});
            const top=b.getBoundingClientRect().top;
            if((!focus||doc.activeElement===b)&&Number.isFinite(y)&&Number.isFinite(top))
              doc.defaultView.scrollBy({top:top-y,behavior:'instant'});
          };
          return {key:JSON.stringify(['house',zone_id,tag,anchor,row.entity_id,row.member_id,house.role,local.device_id]),
            shape:house.y,visit:y=>showAt(target(),y,true),
            // Preserve the house behind its still-open receipt. The regular
            // refresh transition holds the old DOM until fresh data arrives;
            // it retires the old callbacks immediately, not the new receipt.
            refreshHouse:async origin=>{
              if(!current()||!origin?.isConnected||!tile.contains(origin))return null;
              const unfolded=[...board.querySelectorAll('.ps-z-house-card')].filter(card=>
                card.querySelector('details.ps-z-house-light')?.open).map(card=>card.dataset.houseZone);
              const transition={origin,pins:profile.pinSelection()};
              return await read(false,null,transition)?{unfolded}:null;
            },
            restoreHouse:unfolded=>{
              for(const card of board?.querySelectorAll('.ps-z-house-card')??[]){
                if(!unfolded.includes(card.dataset.houseZone))continue;
                const fold=card.querySelector('details.ps-z-house-light');
                if(fold)fold.open=true;
              }
              // The preview button may now be disabled; it still anchors
              // the background. Only an explicit return focuses a usable
              // control, e.g. the corresponding original HA button.
              showAt(preview()??originalButton(),house.y);
            }};
        }
        const card=cards.get(row.member_id);
        const own=byKey(root,'[data-zone-id]','data-zone-id',zone_id);
        const target=card||(own&&byKey(own,'[data-native-id]','data-native-id',row.entity_id));
        if(!target?.isConnected)return null;
        const sheet=card&&dismissSheet.get(card),issued=intent;
        const thermostat=row.domain==='climate'?facts.get(zone).groups.climate.find(e=>
          e.row.member_id===row.member_id&&e.row.entity_id===row.entity_id):null;
        return {key:JSON.stringify([zone_id,tag,anchor,row.entity_id,row.member_id,rows.find(r=>r.member_id===row.member_id)?.device_id??null]),
          thermostat:thermostat?.climateTarget&&{...thermostat.climateTarget,
            mode:thermostat.value.state,device_id:thermostat.row.device_id},
          selection:result.layout_ref&&{ref:result.layout_ref,zone_id,label_id:tag,member_id:row.member_id,entity_id:row.entity_id},
          // A direct intent consumes its read reference. Renew the model without
          // blanking the current zone, then rebind only this exact local member.
          refreshDevice:async origin=>{
            if(!current()||!origin?.isConnected)return null;
            const link=card?.querySelector('.ps-return-link button');
            const back=link&&{surface:link.dataset.cardOrigin,shape:link.dataset.returnShape,
              search:link.dataset.searchOrigin===row.member_id?doc.querySelector('#ps-jumps .ps-member-search input')?.value:null};
            const transition={origin,back,pins:profile.pinSelection(),technical:!!card?.querySelector('.ps-device-technical')?.open};
            const opened=sheet&&card.contains(origin);
            if(opened&&(issued!==intent||dismissSheet.get(card)!==sheet||!card.matches(':popover-open')))return null;
            if(!opened)return await read(false,null,transition)?transition.view:null;
            const position={issued,owner:result.draft_scope,key:result.view_keys?.[zone_id],top:card.scrollTop};
            const moved=()=>{if(card.isConnected)position.top=card.scrollTop;};
            card.addEventListener('scroll',moved,{passive:true});
            try{
              if(!await read(false,null,transition))return null;
            }finally{card.removeEventListener('scroll',moved);}
            transition.view.sheet=position;
            return transition.view;
          },
          resume:({brain,part,attach,view})=>{
            if(!current()||!view)return;
            const wantsSheet=()=>view.focus&&result.layout_ref&&view.sheet.issued===intent&&view.sheet.owner===result.draft_scope&&
              view.sheet.key===result.view_keys?.[zone_id]&&
              (!doc.activeElement||doc.activeElement===doc.body||doc.activeElement===doc.documentElement);
            if(view.sheet&&!wantsSheet())return;
            const zoneHost=doc.getElementById('ps-zones');
            restoreDisclosures(zoneHost,view.expansion);
            const local=byKey(zoneHost,'[data-direct-member]','data-direct-member',row.member_id);
            const land=(b,noticeTarget=b)=>{
              if(!current()||!b?.isConnected)return;
              attach(noticeTarget);
              if(!view.focus||doc.activeElement&&doc.activeElement!==doc.body&&doc.activeElement!==doc.documentElement&&doc.activeElement!==b)return;
              for(let el=b.parentElement;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
              if(!b.matches('button,input,select,summary,a[href],canvas[tabindex]'))b.tabIndex=-1;
              b.focus({preventScroll:true});
              if(doc.activeElement===b&&Number.isFinite(view.y)){
                const top=b.getBoundingClientRect().top;
                if(Number.isFinite(top))doc.defaultView.scrollBy({top:top-view.y,behavior:'instant'});
              }
            };
            const fallback=()=>{
              const device=local?.closest?.('.ps-zone-device');
              if(device)device.open=true;
              const b=(part&&local?.querySelector('[data-direct-part="'+part+'"]'))||
              local?.querySelector('.ps-z-name')||target;land(b);};
            const panel=root.querySelector('.ps-anatomical');
            const settle=()=>{
              if(!current()||view.sheet&&!wantsSheet())return;
              const saved=view.brain;
              const restored=panel&&saved&&restoreBrainView(panel,saved);
              if(restored&&view.docked)dockZone?.(true);
              if(part==='detail-brightness'||part==='detail-switch'||/^detail-volume(?:-previous|-next)?$/.test(part)){
                const control=card?.querySelector('[data-direct-part="'+part+'"]');
                // A fresh report can remove a toggle or slider. The
                // exact member still owns the return link and disclosure.
                if(card?.isConnected){
                  const technical=card.querySelector('.ps-device-technical');
                  if(technical&&view.technical)technical.open=true;
                  // The old button was retired with its snapshot. Link only to a
                  // current local control, never to a similar display name.
                  const back=view.back;
                  // The old sheet was in the top layer. Its viewport position
                  // must never be used to scroll to a row in the long inventory.
                  if(view.sheet){
                    const opener=typeof back?.search==='string'?restoreSearch(doc,back.search,row.member_id):
                      deviceSheetOrigin(back?.surface,row.member_id,local,zoneHost,panel,restored&&saved);
                    if(!opener||typeof back?.search==='string'&&opener.dataset.searchMember!==row.member_id)return;
                    linkMember(root,card,opener,restored?back.shape:null);
                    const available=control&&!control.disabled&&!control.closest('[hidden]');
                    attach(available?control:card.querySelector('.ps-tools button:not([hidden])')??card);
                    presentHere(card,opener,available?control:card,false);
                    if(dismissSheet.has(card)&&available)card.scrollTop=view.sheet.top;
                    return;
                  }
                  if(back){
                    let opener=null;
                    if(back.surface==='homekit'){
                      opener=zoneHost?.querySelector('[data-active="homekit"] .ps-service > button')??
                        zoneHost?.querySelector('button[data-module="homekit"]');
                    }else if(typeof back.search==='string'){
                      opener=restoreSearch(doc,back.search,row.member_id);
                    }else opener=deviceSheetOrigin(back.surface,row.member_id,local,zoneHost,panel,restored&&saved);
                    opener??=local?.querySelector(back.surface==='zone'?'[data-card-origin="zone"]':'.ps-z-name');
                    if(opener)linkMember(root,card,opener,restored?back.shape:null);
                  }
                  if(control&&!control.disabled&&!control.closest('[hidden]'))return land(control);
                  return land(card,card.querySelector('.ps-tools button:not([hidden])')??card);
                }
              }
              if(/^brain-(?:brightness|volume(?:-previous|-next)?)$/.test(part)&&restored&&saved.member_id===row.member_id){
                const control=panel.querySelector('[data-direct-part="'+part+'"]');
                if(control)return land(control);
              }
              if(/^segment(?:-brightness|-volume(?:-previous|-next)?)?$/.test(part)&&restored&&saved.segmentMember===row.member_id){
                const dock=zoneHost?.querySelector('.ps-zone-segment');
                const pick=dock?.querySelector('.ps-segment-select');
                if(pick?.value===row.member_id)return land(dock.querySelector('[data-direct-part="'+part+'"]')??pick);
              }
              if(brain&&!part&&restored&&saved.member_id===row.member_id){
                const b=panel.querySelector('[data-brain-quick]');
                if(b&&!b.hidden)return land(b);
              }
              if(!view.sheet)fallback();
            };
            afterAtlas(panel,view.brain,settle);
          },
          shape:card?.querySelector('.ps-return-link [data-return-shape]')?.dataset.returnShape,
          visit:shape=>{
            if(!current()||!target.isConnected)return;
            if(card&&shape&&brainLayout?.zones.some(z=>z.scope.zone_id===zone_id&&
              z.geometry.shape_id===shape&&z.placements?.some(p=>p.member_id===row.member_id))){
              root.querySelector('.ps-return-link')?.remove();
              restoreBrainLink(root,card,row.member_id,shape,current);
            }
            visit(target);
          }};
      });
      const localProfile=profile.bind(root,zone,current,(member,origin)=>revealMember(root,member,origin),actions,reportText,original);
      closeCameras=cameraView(root,zone,result,current);
      const note=bindStyx(doc,zone,out.result.appView,result.layout_ref,current,result.styx_route);
      const moodPanel=localProfile?.mood,pin=localProfile?.pin;
      moodPanel?.watch(mood=>{
        if(!current()||!note)return;
        const row=mood?.player;
        const valid=row?.domain==='media_player'&&row.snapshot_id===zone.scope.snapshot_id&&
          zone.input.deviceContent.entity_metadata.includes(row);
        const live=valid?zone.cardReadings?.get(row):null;
        note('mood',valid?'Atmosphäre für '+row.entity_id+' · Wunsch „'+mood.value+'“ · '+
          (live?'Gemeldet · '+live:'Keine Wiedergabe belegt')+' · Erfüllung offen':null);
      });
      if(roomPilot(zone))for(const id of ['ps-insights','ps-rules']){
        const prior=doc.getElementById?.(id);
        if(prior){prior.replaceChildren();prior.hidden=true;prior.open=false;prior.ontoggle=null;}
      }
      const insights=roomPilot(zone)?null:bindInsights(doc,result,zone,current,next=>{
        picker.focus({preventScroll:true});
        if(current()&&doc.activeElement===picker)choice(next);
      },(member,origin)=>revealMember(root,member,origin),note??(()=>{}),
        light=>lightAfterrun(zone,facts.get(zone),light));
      const editorLink=roomPilot(zone)?null:bindRules(doc,zone,result,current,actions,row=>{
        const own=byKey(root,'[data-zone-id]','data-zone-id',zone.scope.zone_id);
        if(own)visit(byKey(own,'[data-native-id]','data-native-id',row.entity_id));
      },load,undefined,labels);
      endStarts?.();endStarts=refreshStarts=refreshValues=refreshHealth=refreshRoomCoverage=null;
      if(root.querySelectorAll&&root.querySelector){
        const rules=new Map(zone.programs.filter(x=>x.row.domain==='automation').map(x=>[x.row.entity_id,x]));
        const presentations=new Map();
        const pilotRuleOriginal=(item,origin)=>{
          const row=item?.row,form=row&&cards.get(row.member_id)?.querySelector('form');
          if(!roomPilot(zone)||!current()||!origin?.isConnected||origin.ownerDocument!==doc||
             row?.domain!=='automation'||!zone.programs.includes(item)||row.snapshot_id!==zone.scope.snapshot_id||
             form?.getAttribute('action')!=='./original'||!form.isConnected)return false;
          original(row.member_id,origin);return true;
        };
        const open=(id,origin)=>{
          const item=rules.get(id);
          if(!item||!current())return;
          if(roomPilot(zone))return pilotRuleOriginal(item,origin);
          if(editorLink?.canEdit(item)){
            editorLink.open(item,origin);return;
          }
          const target=presentations.get(id)?.detail;
          if(target){
            const tools=controls(target);
            const path=target.querySelector('details.ps-rule-flow__path');
            if(path)target.insertBefore(tools,path);
            const caption=origin?.closest?.('[data-zone-label-targets]')?'Zurück zu den Labelzielen':
              origin?.closest?.('[data-fixed-timer-rule]')?'Zurück zum Festtimerpfad':
              origin?.closest?.('[data-fixed-return]')?'Zurück zu Verwalten':
              origin?.closest?.('.ps-z-rule')?'Zurück zur Regel':'Zurück zum Brain';
            const returnTo=button(tools,caption,()=>{if(current()&&visit(origin))tools.remove();});
            tools.classList.add('ps-rule-return');
            for(const old of target.querySelectorAll('.ps-rule-return'))if(old!==tools)old.remove();
            // Keep the rule name and revision above the focused return link.
            if(visit(returnTo)&&path&&returnTo.getBoundingClientRect().bottom-
                target.getBoundingClientRect().top<doc.defaultView.innerHeight)
              target.scrollIntoView({block:'start'});
          }
        };
        const chosen=brainLayout?.zones.find(z=>z.scope.zone_id===id);
        const devices=grouped.get(zone);
        const transfer=(brain,destination)=>{
          if(!current()||!brain?.isConnected||!chosen)return;
          const next=brainSurfaceView(captureBrainView(brain),zone,chosen,destination);
          if(next)restoreBrainView(brain,next);
        };
        const goBrain=(_origin,deviceId=null)=>{
          if(!current())return;
          if(!chosen){
            const box=doc.getElementById('brain-options');
            if(box&&!box.hidden){box.open=true;return visit(doc.getElementById('brain-suggest'));}
            return;
          }
          const fallback=root.querySelector('.ps-brain-3d[data-brain-held] .ps-brain-fallback button');
          if(fallback){
            if(!visit(fallback))return false;
            fallback.closest('.ps-brain-3d')?.scrollIntoView({block:'start'});
            return true;
          }
          const target=byKey(root,'[data-shape-id]','data-shape-id',chosen.geometry.shape_id);
          const brain=target?.closest('.ps-brain-3d');
          const fromSegment=!deviceId&&brain?.dataset.surface==='segment';
          if(!brain||!visit(brain))return;
          const zoom=()=>{
            if(!current()||!target.isConnected||doc.activeElement!==brain||target.disabled)return;
            target.click();
            if(fromSegment)transfer(brain,'brain');
            if(deviceId&&current()&&brain.isConnected){
              const group=byKey(brain,'[data-brain-device]','data-brain-device',deviceId);
              if(group&&!group.hidden)group.click();
            }
            brain.scrollIntoView({block:'start'});brain.querySelector('canvas')?.focus({preventScroll:true});
          };
          if(target.disabled)brain.addEventListener('ps-atlas-ready',zoom,{once:true});else zoom();
          return true;
        };
        // A camera point only reveals the same card. The user chooses a
        // still or the existing live view there, never by picking a point.
        const cameraFor=row=>{
          if(row?.domain!=='camera'||entries.get(row.member_id)?.row!==row||!current())return null;
          const card=cards.get(row.member_id),camera=card?.querySelector('.ps-camera');
          if(!camera?.isConnected)return null;
          return {title:'Standbild & Livebild',invoke:origin=>{
            if(!current()||!origin?.isConnected||!camera.isConnected||!card.contains(camera))return;
            revealMember(root,row.member_id,origin,origin.closest('.ps-brain-3d')?chosen?.geometry.shape_id:null);
          }};
        };
        const attention=reports?.querySelector?.('details[data-group="attention"]');
        const activity=showZoneControls({deviceSymbol,moodPanel,pin,presentHere,insights,attention,chooser,
          scopeChanged:home=>{
            homePick=offerOverview&&home;
            picker.value=homePick?'':id;
            updateStatus();
          },openOriginal:original,cameraFor,ref:result.layout_ref,
          draft,refresh:resume=>read(false,null,null,null,resume),devices,grouped,house:out.result.appView.houseState,health:result.health,host:doc.getElementById?.('ps-zones'),zones,zone,facts,
          goHousePresence:(owner,origin)=>{
            if(!current()||preferences.section!=='house'||owner!==byZone.get(owner.scope.zone_id)||
               !origin?.isConnected||origin.hidden||origin.dataset.housePresenceZone!==owner.scope.zone_id||
               origin.closest('.ps-z-house-card')?.dataset.houseZone!==owner.scope.zone_id)return;
            if(doc.querySelector('[data-dirty-helper="true"]')||editorLink?.canLeave?.()===false){
              status.textContent='Zonenwechsel zurückgestellt. Schließe zuerst den offenen Regel- oder Helferentwurf ab.';return;
            }
            const nextId=owner.scope.zone_id;
            picker.focus({preventScroll:true});if(!current()||doc.activeElement!==picker)return;
            choice(nextId);
            if(selected!==nextId||generationId!==active||doc.hidden||preferences.section!=='house')return;
            const board=doc.getElementById('ps-zones');
            const tile=board&&byKey(board,'.ps-z-house-card[data-house-zone]','data-house-zone',nextId);
            const matches=[...tile?.querySelectorAll('[data-house-presence-zone]')??[]].filter(b=>
              b.dataset.housePresenceZone===nextId&&!b.hidden);
            if(matches.length===1)launchHousePresence?.(matches[0]);
          },
          goHouseMember:(owner,row,role,origin,preview=false)=>{
            const memberKey=preview?'housePreviewMember':'houseMember',roleKey=preview?'housePreviewRole':'houseRole';
            if(!current()||preferences.section!=='house'||owner!==byZone.get(owner.scope.zone_id)||
               !owner.input.deviceContent.entity_metadata.includes(row)||!origin?.isConnected||
               origin.dataset[memberKey]!==row.member_id||origin.dataset[roleKey]!==role||
               origin.closest('.ps-z-house-card')?.dataset.houseZone!==owner.scope.zone_id||origin.disabled)return;
            if(owner===zone)return launchHouseOriginal?.(row,role,origin,preview);
            if(doc.querySelector('[data-dirty-helper="true"]')||editorLink?.canLeave?.()===false){
              status.textContent='Zonenwechsel zurückgestellt. Schließe zuerst den offenen Regel- oder Helferentwurf ab.';
              return;
            }
            // Rebind the existing session to the chosen zone without
            // leaving the house. Opening the native form follows that
            // selection and never triggers a service. Return to this
            // freshly mounted opener, not a detached previous button.
            origin.focus({preventScroll:true});
            const y=origin.getBoundingClientRect().top;
            const sourceBoard=doc.getElementById('ps-zones');
            const unfolded=new Set([...sourceBoard.querySelectorAll('.ps-z-house-card')].filter(card=>
              card.querySelector('details.ps-z-house-light')?.open).map(card=>card.dataset.houseZone));
            picker.focus({preventScroll:true});
            if(!current()||doc.activeElement!==picker)return;
            const nextId=owner.scope.zone_id;
            choice(nextId);
            if(selected!==nextId||generationId!==active||doc.hidden||preferences.section!=='house')return;
            const board=doc.getElementById('ps-zones');
            for(const card of board?.querySelectorAll('.ps-z-house-card')??[]){
              if(!unfolded.has(card.dataset.houseZone))continue;
              const fold=card.querySelector('details.ps-z-house-light');
              if(fold)fold.open=true;
            }
            const tile=board&&byKey(board,'.ps-z-house-card[data-house-zone]','data-house-zone',nextId);
            const matches=[...tile?.querySelectorAll(preview?'[data-house-preview-member]':'[data-house-member]')??[]].filter(b=>
              b.dataset[memberKey]===row.member_id&&b.dataset[roleKey]===role&&!b.disabled);
            if(matches.length!==1)return;
            const fresh=matches[0];
            for(let el=fresh.parentElement;el&&el!==tile;el=el.parentElement)
              if(el.tagName==='DETAILS')el.open=true;
            fresh.focus({preventScroll:true});
            if(doc.activeElement!==fresh)return;
            const top=fresh.getBoundingClientRect().top;
            if(Number.isFinite(top)&&Number.isFinite(y))doc.defaultView.scrollBy({top:top-y,behavior:'instant'});
            launchHouseOriginal?.(row,role,fresh,preview);
          },
          reviewLabels:()=>{if(current())void read(false,null,null,{...zone.scope,pins:profile.pinSelection()});},
          selected:!!chosen,current,labels,index:profile.index,preferences,goBrain,goRule:open,edit:editorLink,actions,format:reportText,visit,
          brain:root.querySelector('.ps-brain-3d'),
          browseMembers:[...cards.values()].some(Boolean)?()=>visit(restoreSearch(doc,'',null)):null,
          showMember:(member,b)=>revealMember(root,member,b),
          goZone:next=>{
            picker.focus({preventScroll:true});
            if(!current()||doc.activeElement!==picker)return;
            choice(next);visit(doc.getElementById('ps-zone-title'));
          }});
        draft=null;
        launchHousePresence=activity?.openHousePresence;
        dockZone=activity?.dock;
        refreshHealth=activity?.refreshHealth??null;
        refreshRoomCoverage=()=>{
          activity?.refreshRoomCoverage?.();
          refreshBrainRoomCoverage(root.querySelector('.ps-anatomical'));
        };
        if(offerOverview&&activity)choosePane=value=>{
          if(value!==''&&value!==id)return false;
          // Native change has already replaced the displayed value.
          picker.value=homePick?'':id;
          if(!current())return false;
          if(value==='')activity.overview();
          else activity.classic();
          return true;
        };
        const openRulePath=(scope,id,revision,origin,edgeId=null)=>{
          if(!current()||!origin?.isConnected||origin.ownerDocument!==doc)return false;
          const target=byZone.get(scope?.zone_id);
          const shape=brainLayout?.zones.find(z=>z.scope.zone_id===scope?.zone_id);
          if(!target||!shape||!brainLineRule(target,networks.get(scope.zone_id),scope,id,revision,edgeId))return false;
          if(zone===target)return roomPilot(zone)?pilotRuleOriginal(rules.get(id),origin):
            activity?.openRulePath?.(id,revision,origin,edgeId)??false;
          // Switching the selected zone rebuilds controls. Preserve unfinished
          // edits until the user explicitly finishes them in their own zone.
          if(doc.querySelector('[data-dirty-helper="true"]')||editorLink?.canLeave?.()===false){
            status.textContent='Zonenwechsel zurückgestellt. Schließe zuerst den offenen Regel- oder Helferentwurf ab.';
            return false;
          }
          return focusRegion(scope.zone_id,shape.geometry.shape_id,{scope,id,revision,edgeId});
        };
        showRulePath=openRulePath;
        const volumePoint=member=>!!(!roomPilot(zone)&&current()&&actions?.openQuick&&cards.get(member)?.isConnected&&playerControlsAvailable(entries.get(member)));
        const legend=connectBrainRules(root.querySelector('.ps-anatomical'),open,
          new Map([...rules].map(([id,item])=>[id,item.row.member_id])),
          new Map(rows.map(row=>{
            const entry=entries.get(row.member_id);
            const status=zone.cardReadings?.get(row)??(entry?reportText(entry.value):local.rules.find(x=>x.member===row.member_id)?.state);
            return [row.member_id,{...row,...brainMemberInfo(zone,row),status,state:entry?.value.state,
              quickTitle:!roomPilot(zone)&&entry&&cards.get(row.member_id)?.isConnected?
                (actions?.openQuick&&quickIntent(entry)?.title)||(actions?.openEntity&&climateIntent(entry)?.title)||cameraFor(row)?.title||null:null,
              volume:volumePoint(row.member_id)}];
          })),preview=>editorLink?.onSimulation(sample=>{
            if(!current())return;
            const item=sample?.item,recipe=item?.recipe;
            const destination=recipe&&rows.find(r=>r.entity_id===recipe.target);
            if(!destination||rules.get(item.row.entity_id)!==item||sample.data.target!==recipe.target){
              preview(null);return;
            }
            preview({rule:item.row.entity_id,revision:item.revision,anchor:item.row.member_id,
              target:destination.member_id,reached:sample.result==='would_run',
              message:simulationMessage(sample,item.row,destination,labels)});
          }),networks,member=>{
            if(!chosen||!current()||roomPilot(zone))return null;
            const rule=local.rules.find(x=>x.member===member);
            if(rule){
              const item=rules.get(rule.id);
              if(!item||!presentations.has(rule.id))return null;
              return {title:editorLink?.canEdit(item)?'Anpassen und simulieren':'Regel ansehen',
                invoke:origin=>open(rule.id,origin)};
            }
            const entry=entries.get(member),card=cards.get(member);
            if(entry?.row.domain==='camera')return cameraFor(entry.row);
            const climate=climateShortcut(card,entry,actions,current);
            if(climate)return climate;
            const intent=entry&&quickIntent(entry);
            if(!card?.isConnected||!intent||!actions?.openQuick)return null;
            return {title:intent.title,bindPress:b=>bindPlayerPress(b,intent),
              dim:(host,part,selected)=>attachDimmer(host,entry.row,entry.value,actions,
                ()=>current()&&card.isConnected&&selected()===member,labels.get(member)??entry.row.label,part),
              invoke:origin=>{
              if(!current()||!card.isConnected||!playerPressMatches(origin,intent)||
                 JSON.stringify(quickIntent(entry))!==JSON.stringify(intent))return;
              if(entry.row.domain==='scene')linkMember(root,card,origin,chosen.geometry.shape_id);
              actions.openQuick(entry.row,current,origin,intent.action,{},
                {name:labels.get(member),title:intent.title,state:entry.value.state,...(intent.group?{group:intent.group}:{})});
            }};
          },{host:doc.getElementById('ps-zones')?.querySelector('.ps-zone-segment'),devices,original,originalPoint,
             openRulePath,closeRulePath:()=>{if(current())activity?.closeRulePath?.();},
             ruleHints:scope=>{
               const owner=byZone.get(scope?.zone_id);
               return owner&&!roomPilot(owner)&&['zone_id','revision','snapshot_id'].every(k=>owner.scope[k]===scope[k])?owner.hints??[]:[];
             },
             ruleHintLabel:hint=>activity?.ruleHintLabel?.(hint),
             watchRuleHints:cb=>activity?.watchRuleHints?.(cb),
             openRuleHint:(scope,hint,origin)=>{
               if(roomPilot(zone)||!current()||!origin?.isConnected||origin.ownerDocument!==doc||
                  !['zone_id','revision','snapshot_id'].every(k=>zone.scope[k]===scope?.[k]))return false;
               return activity?.openExistingRuleHint?.(hint,origin)??false;
             },
             healthPanel:result.health?activity?.healthPanel:null,brainHealth:activity?.brainHealth,watchHealth:activity?.watchHealth,
             brainDisplay,brainValuePreferences,regionInventory,zonePresence,pointState,
             roomProjection:brainRooms,openRoomModule:typeof activity?.openRoomModule==='function'?(scope,module,origin)=>{
               if(!current()||!roomPilot(zone)||!origin?.isConnected||origin.ownerDocument!==doc)return false;
               const view=brainRooms(scope);
               const matched=view?.rooms.filter(r=>['zone_id','label_id','area_id','revision','snapshot_id'].every(k=>r.scope[k]===scope?.[k]));
               if(matched?.length!==1||matched[0].scope.zone_id!==zone.scope.zone_id)return false;
               return activity.openRoomModule(matched[0].scope,module,origin);
             }:null,
             pin,watchPins:localProfile?.watchPins,helpers:roomPilot(zone)?null:activity?.helpers,openHelper:roomPilot(zone)?null:activity?.openHelper,volumeAvailable:volumePoint,
             volume:(member,host,part,selected)=>volumePoint(member)?
               attachPlayerControls(host,entries.get(member),actions,
                 ()=>current()&&cards.get(member)?.isConnected&&selected()===member,
                 labels.get(member)??entries.get(member).row.label,part):null,
             // Reuse the card's HA action catalog for points without a
             // shortcut too. Opening the catalog never executes an action.
             more:member=>{
               const entry=entries.get(member),card=cards.get(member);
               if(roomPilot(zone)||!actions?.openEntity||!current()||!entry||!card?.isConnected||
                  entry.row.snapshot_id!==zone.scope.snapshot_id)return null;
               return origin=>{
                 if(current()&&card.isConnected&&origin?.isConnected)
                   actions.openEntity(entry.row,current,origin);
               };
             },
             targets:(id,revision,nodeId)=>{
               if(!current())return [];
               const rule=local.rules.find(x=>x.id===id&&x.revision===revision);
               return stepLinks(zone,rule,nodeId);
             },
             visit:(member,origin)=>{if(current())revealMember(root,member,origin??doc.activeElement,chosen?.geometry.shape_id);},
             undock:()=>activity?.dock(false),
             classic:()=>{
               if(!current())return;
               activity?.classic();
               const brain=root.querySelector('.ps-anatomical');
               if(brain?.dataset.surface==='segment')transfer(brain,'segment');
             }});
        for(const [id,item] of rules){
          const graph=ruleRows.get(id);
          const native=nativeRows.get(id);
          const card=cards.get(item.row.member_id);
          const detail=graph??native;
          if(!detail)continue;
          const status=doc.createElement('span');status.className='ps-next-run';status.hidden=true;
          detail.prepend(status);
          presentations.set(id,{detail,status});
          const editable=editorLink?.canEdit(item);
          if(item.managed&&item.recipe&&!editable){
            const hint=doc.createElement('p');
            hint.textContent=roomPilot(zone)?'Raumbereich-Pilot · bestehende Regel nur als Referenz. Keine Zonenbearbeitung.':
              'Bearbeiten pausiert. Prüfe Ziel und Helligkeitssensor in HA und aktualisiere die Zone. Die Regel bleibt unverändert.';
            detail.append(hint);
          }
          if(editable)for(const host of [graph,native,card].filter(Boolean)){
            button(controls(host),'Anpassen und simulieren',origin=>open(id,origin));
          }else if(card){
            button(controls(card),roomPilot(zone)?'Originalregel in HA':'Konfiguration ansehen',origin=>open(id,origin));
          }
        }
        if(editorLink){
          for(const row of zone.input.deviceContent.entity_metadata){
            if(!['light','scene','script'].includes(row.domain))continue;
            const host=cards.get(row.member_id);
            const tools=host?.querySelector('.ps-tools');
            if(!tools)continue;
            button(tools,'Regel für dieses Ziel entwerfen',b=>editorLink.open(null,b,row.entity_id));
            for(const item of rules.values()){
              if(!item.references.some(r=>r.member_id===row.member_id))continue;
              button(tools,'Regel · '+item.row.label,origin=>open(item.row.entity_id,origin));
            }
          }
        }
        let clearTimer;
        endStarts=()=>{if(clearTimer!==undefined)doc.defaultView.clearTimeout(clearTimer);};
        const refreshNow=(pulse=false)=>{
          endStarts();
          if(!current())return;
          const elapsed=performance.now()-observed,localPrograms=[...programs.values()];
          const valid=windowStarts(localPrograms,result.starts,elapsed);
          const runs=windowRuns(localPrograms,result.running,elapsed);
          for(const [key,row] of valid)row.linear=!!rules.get(key)?.recipe&&!rules.get(key).recipe.music_script;
          for(const [id,{detail,status}] of presentations){
            const start=valid.get(id),run=runs.get(id);
            status.hidden=!start&&!run;
            status.textContent=[start&&'HA-Start um '+new Date(start.started).toLocaleTimeString('de-DE'),
              run?.text,(start||run)&&'Gerätewirkung offen'].filter(Boolean).join(' · ');
            detail.dataset.started=String(!!start);detail.dataset.running=String(!!run);
          }
          syncEffectProofs();
          const proofChanged=effectDirty;
          legend?.(valid,runs,pulse,proofChanged);effectDirty=false;
          activity?.(valid,runs);
          // No poll or second event model. The same proof replacement that
          // changes Brain spokes also changes the passive Health explanation.
          if(proofChanged)activity?.refreshHealth?.();
          const expiry=[...valid.values(),...runs.values()].map(x=>x.remaining);
          if(expiry.length)clearTimer=doc.defaultView.setTimeout(()=>refreshNow(),Math.ceil(Math.min(...expiry)));
        };
        // A peer can invalidate a group without a new report from this player.
        // Invalidate its presentation only, never manufacture a fresh event.
        const playerLabels=new Map();
        for(const [id,{row}] of entries)if(row.domain==='media_player')
          playerLabels.set(id,zone.cardReadings?.get(row));
        refreshValues=changes=>{
          if(!current())return;
          // The new event's complete effect list and current readings must
          // be reconciled before any repaint of its target.
          syncEffectProofs();
          otherViews.clear();
          const localChanges=new Map();
          let updates=changes;
          for(const [id,prior] of playerLabels){
            const entry=entries.get(id),label=zone.cardReadings?.get(entry.row);
            if(label===prior)continue;
            playerLabels.set(id,label);
            if(!changes.has(id)){
              if(updates===changes)updates=new Map(changes);
              updates.set(id,entry.value);
            }
          }
          for(const [id,value] of updates){
            const entry=entries.get(id);
            if(!entry||!zone.liveReports.has(id))continue;
            const metric=entry.row.domain==='sensor';
            if(metric&&!liveMetric(zone,id))continue;
            const detail=entry.row.domain==='timer'?zone.cardReadings.get(entry.row):playerLabels.get(id);
            const text=detail??reportText(entry.value),card=cards.get(id);
            localChanges.set(id,{...value,text,metric,brainTime:brainMemberInfo(zone,entry.row).brainTime});
            refreshInventoryReport(card,id,entry.value.state,text);
            if(entry.row.domain==='script'){
              const state=nativeRows.get(entry.row.entity_id)?.querySelector('.ps-house-overview__native-state');
              if(state)state.textContent=text;
            }
            const tools=card?.querySelector('.ps-tools');
            if(tools&&['light','switch','input_boolean','fan','media_player'].includes(entry.row.domain)&&actions){
              syncDetailSwitch(tools,entry,actions,current,labels.get(id));
              detailVolumes?.get(id)?.();
              if(entry.row.domain==='light'&&!tools.querySelector('[data-live-dimmer]'))
                attachDimmer(tools,entry.row,entry.value,actions,current,labels.get(id)??entry.row.label,'detail-brightness');
            }
          }
          activity?.readings?.(updates);
          const anchorUpdated=zone.anchorReport&&changes.has(zone.anchorReport.member_id);
          if(!localChanges.size&&!anchorUpdated)return;
          editorLink?.readings?.(localChanges);
          const labelsByRule=new Map();
          for(const member of localChanges.keys()){
            for(const {rule,revision,node} of zone.liveReports.get(member).captions??[]){
              if(rules.get(rule)?.revision!==revision)continue;
              if(!labelsByRule.has(rule))labelsByRule.set(rule,{revision,nodes:new Map()});
              labelsByRule.get(rule).nodes.set(node.node_id,node.label);
            }
          }
          for(const [id,{nodes}] of labelsByRule){
            const article=ruleRows.get(id);
            if(article?.isConnected)refreshRuleLabels(article,nodes);
          }
          localProfile?.refresh?.(localChanges);
          refreshBrainReadings(root.querySelector('.ps-anatomical'),localChanges,labelsByRule);
          note?.refresh?.();
          const board=doc.getElementById('ps-zones');
          for(const el of doc.querySelectorAll?.('[data-live-dimmer],[data-live-helper],[data-live-reference]')??[]){
            if(!root.contains(el)&&!board?.contains(el))continue;
            const {liveDimmer,liveHelper,liveReference}=el.dataset;
            const id=liveDimmer??liveHelper??liveReference,detail=localChanges.get(id);
            if(!detail)continue;
            if(liveReference)el.textContent=(labels.get(id)??entries.get(id).row.label)+' · '+detail.text;
            else el.dispatchEvent(new CustomEvent('ps-reading',{detail}));
          }
        };
        refreshStarts=(rows,elapsed,running=[],pulse=false,effects,effectEvents)=>{
          observed=performance.now()-elapsed;result.starts=rows;result.running=running;
          result.active_effects=effects;result.effectEvents=effectEvents;refreshNow(pulse);
        };
        refreshNow();
      }
      updateStatus();
    }
    choice=id=>{
      try{choose(id);}
      catch{clear();inform('display');}
    };
    root.hidden=false;
    session=mountPilotSuitePresentation(root);
    session.bindPresentationInputs({view_id,plan,stockSnapshotText:reportText,formatZone,formatHouseMember,
      formatHouseEntity:id=>houseRows.get(id)?.entity_id??'',
      formatMember:id=>labels.get(id)??id,
      reducedMotion:doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true,
      requestBrainSelection(intent){
        if(generationId!==active||stopped||doc.hidden||!root.isConnected||!titles.has(intent.scope.zone_id))return;
        if(intent.kind==='member'&&intent.scope.zone_id===selected){
          const marker=byKey(root,'.ps-brain-3d__button[data-brain-member]','data-brain-member',intent.member_id);
          revealMember(root,intent.member_id,marker,intent.shape_id);
          return;
        }
        if(intent.kind!=='zone')return;
        if(intent.scope.zone_id===selected){dockZone?.(true);return;}
        focusRegion(intent.scope.zone_id,intent.shape_id);
      }});
    picker.disabled=false;if(disconnect)disconnect.hidden=false;
    if(editor&&result.layout_ref)editLayout(doc,editor,result,
      ()=>generationId===active&&!stopped&&!doc.hidden&&root.isConnected,
      body=>save(body,AbortSignal.any([generationId.signal,AbortSignal.timeout(15000)])),
      ()=>{brainLayout=designFor(result,markers?.checked);choice(selected);});
    choose(titles.has(selected)?selected:zones[0].scope.zone_id);
  }

  function afterAtlas(panel,saved,settle){
    if(!saved||!panel||panel.dataset.geometry||panel.dataset.brainHeld!==undefined)return settle();
    const signal=active.signal;
    let done=false;
    const finish=()=>{if(!done&&!signal.aborted){done=true;settle();}};
    panel.addEventListener('ps-atlas-ready',finish,{once:true,signal});
    doc.defaultView.setTimeout(finish,1500);
  }
  // A tab switch destroys every control. Keep only the reading position in
  // memory alongside the existing short-lived view, never a DOM node or draft.
  function tabPosition(){
    const board=doc.getElementById?.('ps-zones'),panel=root.querySelector?.('.ps-anatomical');
    const el=doc.activeElement,within=selector=>el?.closest?.(selector);
    const direct=within('[data-direct-member]')?.dataset.directMember;
    const inventoryRow=within('li.ps-device-inventory__member-row[data-member-id]');
    const card=inventoryRow?.dataset.memberId;
    const inBrain=within('.ps-cortex')||(panel?.contains(el)&&!board?.contains(el));
    const surface=within('dialog,.ps-camera,input,textarea')?null:
      direct?'device':card?'card':within('.ps-zone-segment')?'segment':
      within('[data-brain-original]')?'original':inBrain?'brain':null;
    const fromSearch=surface==='card'&&inventoryRow.querySelector?.('.ps-return-link [data-search-origin]')?.dataset.searchOrigin===card;
    const search=fromSearch?doc.querySelector?.('#ps-jumps .ps-member-search input[type="search"]')?.value:null;
    return {selected,surface,search,pos:readingPosition(doc,visibleView,selected,preferences),member:direct??card,original:!!within('[data-original-launch]'),brain:captureBrainView(panel),
      docked:!!(panel&&board&&panel.contains(board)),expansion:zoneDisclosures(board),
      zoneToolsOpen:!!board?.closest?.('.ps-brain-zone-tools')?.open,
      x:doc.defaultView?.scrollX,y:doc.defaultView?.scrollY};
  }
  // Re-read first, then locate an exact, visible control in the current
  // module. Honor a later gesture. No focus transfer to a new action target.
  function resumeReading(saved,data,current,initialInput){
    if(!saved?.pos||!validPosition(saved.pos)||!streamReady(data.events))return;
    const panel=doc.getElementById?.('ps-module-body'),atlas=root.querySelector?.('.ps-anatomical');
    if(!panel)return;
    const ready=()=>current()&&interaction===initialInput&&selected===saved.zone_id&&
      panel.isConnected&&preferences.section==='detail'&&panel.dataset.active===saved.module;
    const members=paneMembers(data,saved.zone_id);
    const [index,count,y]=saved.pos;
    if(members.length!==count)return;
    afterAtlas(atlas,true,()=>{
      if(!ready())return;
      showControlGroup(panel,members[index]);
      const hits=[...panel.querySelectorAll('article[data-direct-member]')].filter(el=>el.dataset.directMember===members[index]);
      if(hits.length!==1)return;
      const target=hits[0];
      for(let el=target.parentElement;el&&el!==panel;el=el.parentElement)
        if(el.tagName==='DETAILS')el.open=true;
      const rect=target.getBoundingClientRect();
      if(!ready()||!rect.width||!rect.height)return;
      const win=doc.defaultView;
      win.scrollTo({top:win.scrollY+Math.round(rect.top)-Math.min(y,win.innerHeight-48),behavior:'instant'});
    });
  }
  function resumeTab(position,old,data,current,initialInput){
    if(!position||selected!==position.selected||interaction!==initialInput||!streamReady(data.events)||
       data.events.structure!==old.events.structure)return;
    const previous=old.zones.find(z=>z.scope.zone_id===selected);
    const zone=data.zones.find(z=>z.scope.zone_id===selected);
    if(!previous||!zone||previous.scope.anchor!==zone.scope.anchor||previous.scope.tag!==zone.scope.tag)return;
    // When the snapshot changed, don't transfer focus or zoom
    // across a renamed entity, changed physical device or different membership.
    if(previous!==zone){
      const before=previous.input.deviceContent.entity_metadata;
      const after=new Map(zone.input.deviceContent.entity_metadata.map(row=>[row.member_id,row]));
      if(before.length!==after.size||before.some(row=>{
        const next=after.get(row.member_id);
        return !next||next.entity_id!==row.entity_id||next.device_id!==row.device_id;
      }))return;
    }
    const board=doc.getElementById?.('ps-zones'),panel=root.querySelector?.('.ps-anatomical');
    afterAtlas(panel,position.brain,()=>{
      if(!current()||selected!==position.selected||interaction!==initialInput||
         doc.activeElement&&doc.activeElement!==doc.body&&doc.activeElement!==doc.documentElement)return;
      const {brain,surface,member,x,y}=position;
      const restored=panel&&brain&&restoreBrainView(panel,brain);
      if(restored&&position.docked){
        dockZone?.(true);
        const dock=board?.closest?.('.ps-brain-zone-tools');
        if(dock)dock.open=position.zoneToolsOpen;
      }
      restoreDisclosures(board,position.expansion);
      let target;
      if(surface==='device'&&board){
        const entry=byKey(board,'[data-direct-member]','data-direct-member',member);
        target=(position.original&&entry?.querySelector('[data-original-launch]'))||entry?.querySelector('.ps-z-name');
      }
      if(surface==='card'){
        const card=mountedCards(root).get(member);
        target=card?.querySelector('form[action="./original"] button');
        if(target&&typeof position.search==='string'){
          const opener=restoreSearch(doc,position.search,member);
          if(opener)linkMember(root,card,opener);
        }
        // Reopen only the exact member's path, after the identity checks above.
        for(let el=target?.parentElement;el&&el!==root;el=el.parentElement)
          if(el.tagName==='DETAILS')el.open=true;
      }
      if(restored){
        if(surface==='segment')target=(position.original&&board?.querySelector('.ps-zone-segment [data-original-launch]'))||
          board?.querySelector('.ps-segment-select');
        if(surface==='original')target=panel.querySelector('[data-brain-original]');
        if(surface==='brain')target=panel.querySelector('.ps-brain-3d__canvas');
      }
      if(target?.isConnected&&!target.closest('[hidden]')&&target.checkVisibility?.()!==false)
        target.focus({preventScroll:true});
      if(current()&&Number.isFinite(y))doc.defaultView.scrollTo?.({left:x??0,top:y,behavior:'instant'});
    });
  }

  function failed(code,fallback){
    paused=true;clear();actions?.reset?.();inform(code,fallback);
    notify('Aktualisierung pausiert. Bitte „Zonen aktualisieren“ wählen.');
  }
  function quiet(){
    const focus=doc.activeElement,win=doc.defaultView;
    return !interacted&&(!focus||focus===doc.body||focus===doc.documentElement)&&
      !win?.scrollX&&!win?.scrollY&&!root.scrollTop&&!root.scrollLeft&&
      !doc.querySelector?.('details[open],dialog[open],[aria-busy="true"]')&&
      !editor?.box.open&&
      doc.getSelection?.()?.isCollapsed!==false;
  }
  const manual='Neue Daten verfügbar. Bitte „Zonen aktualisieren“ wählen.';
  const streamReady=e=>e?.connected===true&&typeof e.revision==='string'&&e.revision.trim()!=='';
  // A register event can expire the server's view while HA is still online.
  // One fresh, independent snapshot per minute at most. No operation, form
  // contents, old callback or expired reference crosses this boundary.
  let renewedAt=-Infinity,automaticAt=-Infinity,renewedOwner=null,pendingRenewal=null;
  const validCursor=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  // A second topology change can invalidate the replacement while HA is
  // still enumerating it. Retire every control now. Allow a single trailing
  // read in this document, at the original rate limit, with no action replay.
  function deferRenewal(resume){
    const win=doc.defaultView;
    if(!validCursor(resume.owner)||resume.owner!==renewedOwner||!win?.setTimeout){
      failed('selection_expired','Die Zuordnung ist erneut abgelaufen. Bitte die Zonen aktualisieren.');
      return;
    }
    renewedOwner=null;
    pendingRenewal=resume;
    clear();actions?.reset?.();
    const waiting=active=new AbortController();
    const delay=Math.max(0,Math.ceil(renewedAt+60000-performance.now()));
    status.textContent='Die Zuordnung ist erneut abgelaufen. Nächste Prüfung in etwa '+
      Math.max(1,Math.ceil(delay/1000))+' s. Mit „Zonen aktualisieren“ prüfst du sofort.';
    const timer=win.setTimeout(()=>{
      if(active!==waiting||stopped||disconnecting||doc.hidden||!root.isConnected)return;
      renewedAt=performance.now();
      return read(false,null,null,null,null,resume);
    },delay);
    waiting.signal.addEventListener('abort',()=>win.clearTimeout(timer),{once:true});
  }
  // A scoped return read (without 'after') supplies all changes relative
  // to this layout. A changed snapshot cursor means at least one piece
  // of information cannot be updated through the live channel.
  function resumeReadings(view,reply){
    const from=view.events,to=reply.events,rows=reply.readings;
    const same=from.revision===to.revision;
    if(same){
      if(from.signal!==to.signal||from.snapshot_revision!==to.snapshot_revision||to.gap!==false)return false;
      if(rows===undefined||Array.isArray(rows)&&!rows.length)return true;
    }
    if(!(view.hasRules||view.hasReadings)||from.gap!==false||to.gap!==false||
       !validCursor(from.snapshot_revision)||from.snapshot_revision!==to.snapshot_revision||
       !validCursor(from.signal)||!validCursor(to.signal)||!validCursor(to.revision)||
       !Array.isArray(reply.running))return false;
    if(!same&&from.signal===to.signal)return false;
    if(rows===undefined)return true;
    if(!view.hasReadings||!Array.isArray(rows)||!rows.length)return false;
    // A return poll includes the latest observation per member since the
    // snapshot. Repeats can account for a row but never count as new activity.
    // Repeated IDs in one batch, foreign or conflicting rows force a reread.
    const verified=new Set();
    const changed=acceptReadings(view.zones,rows,verified);
    if(same&&changed.size)return false;
    for(const id of changed.keys())verified.add(id);
    if(verified.size===rows.length)ageHealth(view.health,changed);
    return verified.size===rows.length;
  }
  function watch(view,local,current){
    const events=view.events;
    if(!events)return;
    if(!streamReady(events)){
      notify('Automatische Aktualisierung pausiert. Bitte „Zonen aktualisieren“ wählen.');
      return;
    }
    const win=doc.defaultView;
    if(!win?.setTimeout)return;
    const interrupted='Der Ereignisabgleich wurde unterbrochen.';
    const live=!!((view.hasRules||view.hasReadings)&&view.layout_ref&&validCursor(events.signal));
    // Only fully accounted live changes can certify the state on tab return.
    // A timeout at an already applied revision must not rebuild this view.
    let after=events.signal,applied=events.revision,pendingAt=null,timer;
    notify((live&&view.hasRules?'Automationsstarts werden live gemeldet.':'Zustandsabgleich aktiv.')+
      (events.gap?' Frühere Unterbrechung.':''));
    local.signal.addEventListener('abort',()=>win.clearTimeout(timer),{once:true});
    const schedule=()=>{if(current())timer=win.setTimeout(tick,live?0:12000);};
    async function tick(){
      if(!current())return;
      const ref=view.layout_ref;
      try{
        const t=performance.now();
        const reply=await exchange('events',live?{ref,after}:view.hasRules&&ref?{ref}:{},
          AbortSignal.any([local.signal,AbortSignal.timeout(live?35000:12000)]));
        if(!current())return;
        if(live&&ref!==view.layout_ref){schedule();return;}
        if(reply?.status!=='events'||!streamReady(reply.events))throw Error('ha_unavailable');
        if(reply.events.structure!==events.structure){
          const changed=validCursor(events.structure)&&validCursor(reply.events.structure);
          clear();inform('selection_expired',changed?'Die Struktur der Hausdaten hat sich geändert.':interrupted);
          notify(changed?manual:'Bitte „Zonen aktualisieren“ wählen.');return;
        }
        if(live&&(!validCursor(reply.events.signal)||!Number.isInteger(reply.waited_ms)||
           reply.waited_ms<0||reply.waited_ms>15000))throw Error('ha_unavailable');
        const signaled=live&&after!==reply.events.signal;
        const changes=live&&reply.readings&&acceptReadings(view.zones,reply.readings);
        const updated=changes?.size>0;
        // Health remains the original read-only snapshot. A non-streamed
        // change, a new gap or a later accepted affected member report
        // retires only its current claim, never creates a new incident.
        const unstreamed=reply.events.snapshot_revision!==events.snapshot_revision||
          reply.events.gap!==events.gap||!validCursor(reply.events.snapshot_revision);
        if(view.health&&ageHealth(view.health,changes,unstreamed))refreshHealth?.();
        const coverageRetired=ageRoomCoverage(view.zones,unstreamed);
        // The server provides the entire current evidence set, not a delta.
        // Missing/invalid evidence and a gap revoke any previous highlight.
        view.active_effects=reply.active_effects;view.effectEvents=reply.events;
        if(updated)refreshValues?.(changes);
        if(coverageRetired)refreshRoomCoverage?.();
        after=reply.events.signal;
        // Only time actually spent waiting for HA precedes the sample.
        refreshStarts?.(reply.starts,Math.max(0,performance.now()-t-(live?reply.waited_ms:0)),reply.running,signaled,reply.active_effects,reply.events);
        if(reply.events.revision!==applied){
          // Only a matching snapshot cursor certifies that a new run count
          // didn't also bring an unstreamed change. Revalidate tabs against
          // the full, original revision even after a successful live update.
          const tracked=live&&validCursor(events.snapshot_revision)&&validCursor(reply.events.snapshot_revision);
          const streamed=tracked&&events.snapshot_revision===reply.events.snapshot_revision;
          const counts=signaled&&reply.readings===undefined&&Array.isArray(reply.running);
          if(tracked?streamed&&(updated||counts):updated)applied=reply.events.revision;
          // A busy player may prevent an idle poll indefinitely. Measure
          // from the first pending snapshot change, never the latest wake.
          const at=performance.now();
          if(tracked&&!streamed)pendingAt??=at;
          const due=pendingAt!==null&&at-pendingAt>=60000;
          if(reply.events.revision!==applied&&((!signaled&&!updated)||due)&&quiet()){
            if(at-automaticAt>=60000){
              automaticAt=at;
              return read(true);
            }
            notify('Weitere Änderungen vorgemerkt. „Zonen aktualisieren“ liest sie sofort ein.');
            schedule();return;
          }
          if(!quiet())interacted=true;
          notify(live&&view.hasReadings?
            'Live · Gerätezustände und geeignete Temperatur-, Feuchte- und Luxwerte. Weitere Daten über „Zonen aktualisieren“.':
            live?'Automationsstarts live · '+manual:manual);
        }
        schedule();
      }catch(error){
        if(!current())return;
        if(live&&ref!==view.layout_ref){schedule();return;}
        if(error.message==='selection_expired'&&/^[A-Za-z0-9_-]{24}$/.test(ref)&&validCursor(events.structure)){
          const now=performance.now();
          const zone=view.zones.find(z=>z.scope.zone_id===selected)?.scope;
          const resume={zone,owner:view.draft_scope,
            hint:paneHint(view,selected,preferences,Date.now(),readingPosition(doc,view,selected,preferences))};
          if(now-renewedAt<60000)return deferRenewal(resume);
          renewedAt=now;renewedOwner=resume.owner;
          actions?.reset?.();
          return read(false,null,null,null,null,resume);
        }
        const reason=error?.name==='TimeoutError'?'Zeitgrenze beim Ereignisabgleich erreicht.':
          error?.name==='TypeError'?'Keine gültige Antwort beim Ereignisabgleich.':interrupted;
        // WebKit can cancel a pending events fetch just before pagehide.
        // Still retire every control immediately. Carry only the opaque
        // navigation hint, with the original expiry, never a failed HA reply.
        if(error instanceof TypeError&&visibleView===view)
          interruptedPane=paneHint(view,selected,preferences,Date.now(),readingPosition(doc,view,selected,preferences));
        failed(error.message,reason);
      }
    }
    if(live)void tick();else schedule();
  }
  function load(){
    renewedAt=-Infinity;renewedOwner=null;
    return read(false,null,null,null,null,pendingRenewal);
  }
  async function read(automatic,prior=null,transition=null,review=null,draft=null,renewal=null){
    if(stopped||disconnecting||doc.hidden||!root.isConnected)return;
    interruptedPane=null;pendingRenewal=null;
    if(transition){
      // Keep the old image, never its ability to issue another command.
      // No temporary loading screen, picker reset or navigation.
      paused=false;parked=null;interacted=true;
      if(visibleView?.active_effects?.length)refreshStarts?.([],0);
      visibleView=null;active?.abort();
    }else if(automatic){
      // A new server snapshot retires the old layout reference. Retire its
      // callbacks immediately, but do not replace the visible DOM mid-edit.
      refreshStarts?.([],0);
      visibleView=null;active?.abort();
      notify('Neue Zonendaten werden gelesen …');
    }else{
      paused=false;parked=null;clear();interacted=false;
      status.textContent=renewal?'Zuordnung wird neu eingelesen …':prior?'Ansicht wird geprüft …':
        review?'Home Assistant wird neu gelesen · Labelprüfung bis zu 25 Sekunden …':'Home Assistant wird gelesen …';
    }
    const local=active=new AbortController(),n=++seq,initialInput=interaction;
    const current=()=>active===local&&!stopped&&!doc.hidden&&root.isConnected;
    const timeout=setTimeout(()=>local.abort(),45000);
    try{
      let data,revalidated=false,received=performance.now();
      if(prior){
        // No retained DOM or callbacks. HA must still recognize this exact
        // short-lived reader in the same scope before we show anything.
        const old=prior.view;
        let reply;
        try{reply=await exchange('events',{ref:old.layout_ref},AbortSignal.any([local.signal,AbortSignal.timeout(12000)]));}
        catch(error){if(error.message!=='selection_expired')throw error;}
        if(!current()||local.signal.aborted)return;
        if(reply){
          if(reply.status!=='events'||!streamReady(reply.events))throw Error('ha_unavailable');
          revalidated=reply.events.structure===old.events.structure;
          if(revalidated&&resumeReadings(old,reply))
            // Ordinary scoped event revalidation can restore the view but
            // does not supply a new owner-only Health snapshot. Never carry
            // its old diagnostic details across a parked document return.
            data={...old,health:null,events:reply.events,starts:reply.starts,running:reply.running,
              active_effects:reply.active_effects,effectEvents:reply.events};
        }
        if(!data){
          status.textContent='Aktueller Hausstand wird eingelesen …';
          received=performance.now();
        }
      }
      if(!data)data=await collectHaZones(path=>review?request(path,local.signal,true):request(path,local.signal),current,new Date().toISOString()+' · '+n);
      if(!current())return;
      if(local.signal.aborted||((automatic||renewal)&&!streamReady(data.events)))throw Error('ha_unavailable');
      if(renewal){
        // InstalledApp omits both keys when the topology changed during
        // sampling. Never mount that already-retired replacement.
        if(validCursor(renewal.owner)&&data.draft_scope===undefined&&data.view_keys===undefined&&
           validCursor(data.events.structure)&&/^[A-Za-z0-9_-]{24}$/.test(data.layout_ref))
          return deferRenewal(renewal);
        const priorZone=renewal.zone;
        const next=data.zones.find(z=>z.scope.zone_id===priorZone?.zone_id)?.scope;
        if(!next||!renewal.owner||renewal.owner!==data.draft_scope||
           next.anchor!==priorZone.anchor||next.tag!==priorZone.tag){
          selected=null;preferences.section='house';preferences.module=null;preferences.defaults.clear();
        }
      }
      if(transition){
        const {origin}=transition;
        const board=doc.getElementById('ps-zones');
        const panel=root.querySelector('.ps-anatomical');
        const focus=origin.isConnected&&(doc.activeElement===origin||doc.activeElement===doc.body||origin.contains(doc.activeElement));
        const brain=captureBrainView(panel);
        transition.view={focus,y:origin.isConnected?origin.getBoundingClientRect().top:null,brain,back:transition.back,technical:transition.technical,
          docked:!!(panel&&board&&panel.contains(board)),expansion:zoneDisclosures(board)};
        clearView();
      }else if(automatic){
        if(!quiet()){
          actions?.releaseZone();
          notify('Ansicht pausiert. Bitte „Zonen aktualisieren“ wählen.');
          return;
        }
        clearView();
      }
      let cursor=null;
      if(n===1){
        const saved=takePane(doc,data);
        if(saved&&interaction===initialInput&&streamReady(data.events)){
          selected=saved.zone_id;
          preferences.module=saved.module;
          preferences.section=saved.section;
          cursor=saved;
        }
      }
      // A voluntary label review also rotates the snapshot. profileFor
      // rechecks owner, view, zone and native identity before rebinding stars.
      display(data,received,interaction===initialInput?draft:null,transition?.pins??review?.pins);
      if(current()&&data.zones.length){
        if(review&&selected===review.zone_id&&data.zones.some(({scope:s})=>
            s.zone_id===selected&&s.anchor===review.anchor&&s.tag===review.tag)){
          const report=doc.getElementById('ps-zones')?.querySelector('[data-label-report]');
          if(report&&doc.activeElement===doc.body)visit(report);
        }
        if(revalidated)resumeTab(prior.position,prior.view,data,current,initialInput);
        else{
          const hint=renewal?.hint??(prior&&paneHint(prior.view,prior.position.selected,preferences,prior.at,prior.position.pos));
          if(hint?.key&&hint.key===data.view_keys?.[selected]&&Date.now()-hint.at>=0&&Date.now()-hint.at<90000&&
             data.zones.filter(z=>data.view_keys?.[z.scope.zone_id]===hint.key).length===1)
            cursor={zone_id:selected,module:hint.tab,pos:hint.pos};
          resumeReading(cursor,data,current,initialInput);
        }
        visibleView=data;watch(data,local,current);return true;
      }
    }catch(error){
      if(current())failed(error.message);
    }finally{clearTimeout(timeout);}
  }
  async function forget(){
    if(disconnecting||stopped)return;
    clear();selected=null;parked=null;interruptedPane=null;pendingRenewal=null;disconnecting=true;
    status.textContent='Verbindung wird getrennt …';
    try{
      const result=await request('./disconnect',AbortSignal.timeout(15000));
      if(!stopped)inform(result.status);
    }catch{
      if(!stopped){
        status.textContent='Trennung nicht bestätigt. Bitte erneut versuchen oder in Home Assistant widerrufen.';
        disconnect.hidden=false;
      }
    }finally{disconnecting=false;}
  }
  const life=new AbortController(),opt={signal:life.signal};
  // Keep a draft protected even if focus leaves the field or a panel closes.
  const touch=event=>{
    interacted=true;
    // Scroll within a device sheet and WebKit's implicit focus are not
    // another command. A new interaction must win over a delayed reply.
    if(event.type!=='scroll'&&event.type!=='focusin')intent++;
    // Removing the hidden view may deliver a delayed scroll back to (0,0).
    // Only actual input or a new scroll position should cancel tab restoration.
    if(event.type!=='scroll'||doc.defaultView?.scrollX||doc.defaultView?.scrollY||
       root.scrollTop||root.scrollLeft)interaction++;
  };
  for(const name of ['pointerdown','click','keydown','input','change','scroll','focusin'])
    doc.addEventListener(name,touch,{...opt,capture:true,passive:true});
  picker.addEventListener('change',event=>{
    touch(event);
    // A native select can commit while focus still belongs to the old pane.
    // Move it to the persistent chooser before retiring that pane.
    if(doc.activeElement!==picker)picker.focus?.({preventScroll:true});
    if(picker.value!=='')actions?.releaseHouse?.();
    if(choosePane?.(picker.value)||picker.value==='')return;
    preferences.section='detail';choice?.(picker.value);
    const title=doc.getElementById?.('ps-zone-title');
    if(title?.isConnected)visit(title);
  },opt);
  refresh.addEventListener('click',load,opt);
  disconnect?.addEventListener('click',forget,opt);
  const hide=()=>{
    const v=visibleView;
    if(v&&streamReady(v.events)&&/^[A-Za-z0-9_-]{24}$/.test(v.layout_ref)&&
       /^[a-f0-9]{64}$/.test(v.events.structure)&&/^[a-f0-9]{64}$/.test(v.events.revision))
      parked={view:v,at:Date.now(),position:tabPosition()};
    clear();if(!paused)status.textContent='Anzeige pausiert.';
  };
  const resume=()=>{
    if(paused||active||doc.hidden)return;
    const age=parked?Date.now()-parked.at:Infinity;
    // A hidden timer must never read. On return or manual refresh carry
    // only the original navigation hint through the same fresh owner check.
    void read(false,age>=0&&age<90000?parked:null,null,null,null,pendingRenewal);
  };
  doc.addEventListener('visibilitychange',()=>doc.hidden?hide():resume(),opt);
  doc.defaultView?.addEventListener('pagehide',()=>{
    if(pendingRenewal?.hint)savePane(doc,pendingRenewal.hint);
    else if(interruptedPane&&!visibleView&&!parked)savePane(doc,interruptedPane);
    else if(parked)savePane(doc,paneHint(parked.view,selected,preferences,parked.at,parked.position.pos));
    else rememberPane(doc,visibleView,selected,preferences);
    interruptedPane=null;pendingRenewal=null;
    hide();parked=null;
  },opt);
  doc.defaultView?.addEventListener('pageshow',e=>{if(e.persisted)resume();},opt);
  return {ready:load(),refresh:load,stop(){stopped=true;parked=null;pendingRenewal=null;life.abort();clear();}};
}

// Preserve only disclosure state, never values, service intents or HA data.
// Match shared devices by their local membership, including anonymous sets.
function zoneDisclosures(board){
  const out=new Map();
  for(const el of board?.querySelectorAll('details.ps-zone-device,details.ps-entity-information,details.ps-control-set[data-control-set]')??[]){
    const key=disclosureKey(el);
    if(key)out.set(key,out.has(key)?null:el.open);
  }
  return out;
}
function disclosureKey(el){
  const groupKey=controlSetKey(el);
  if(groupKey)return groupKey;
  const member=el.closest('[data-direct-member]')?.dataset.directMember;
  if(member)return JSON.stringify(['entity',member]);
  const ids=[...el.querySelectorAll('[data-direct-member]')].map(e=>e.dataset.directMember).sort();
  if(ids.length)return JSON.stringify(['device',el.dataset.zoneDevice??null,...ids]);
}
function restoreDisclosures(board,open){
  if(!open?.size)return;
  // Restore a group synchronously before looking up its nested controls.
  for(const el of board?.querySelectorAll('details.ps-control-set[data-control-set]')??[]){
    const flag=open.get(controlSetKey(el));
    if(typeof flag==='boolean')restoreControlSet(el,flag);
  }
  for(const el of board?.querySelectorAll('details.ps-zone-device,details.ps-entity-information')??[]){
    const key=disclosureKey(el),flag=key&&open?.get(key);
    if(typeof flag==='boolean')el.open=flag;
  }
}
function byKey(root,selector,key,value){
  return Array.from(root.querySelectorAll?.(selector)??[]).find(e=>e.getAttribute(key)===value);
}
const dismissSheet=new WeakMap();
function visit(target){
  if(!target?.isConnected)return;
  // Restore the inline layout before measuring the destination. A delayed
  // popover toggle may otherwise push the focused Brain control off screen.
  const opened=target.ownerDocument.querySelector?.('[data-in-place]');
  if(opened&&!opened.contains(target))dismissSheet.get(opened)?.();
  const path=target.closest?.('article[data-rule-id]')?.querySelector('details.ps-rule-flow__path');
  if(path)path.open=true;
  // Open the owning tab before focusing its still-mounted return target.
  const detail=target.closest?.('#ps-zones .ps-zone-detail');
  if(detail&&(detail.hidden||target.closest('#ps-zones[hidden],.ps-zone-segment[hidden]')))
    detail.dispatchEvent(new target.ownerDocument.defaultView.Event('ps-reveal-detail'));
  const brain=target.closest?.('.ps-brain-3d[hidden]');
  if(brain)brain.dispatchEvent(new target.ownerDocument.defaultView.Event('ps-reveal-brain'));
  for(let parent=target.parentElement;parent;parent=parent.parentElement)
    if(parent.tagName==='DETAILS')parent.open=true;
  if(!target.matches('button,input,select,summary,a[href],canvas[tabindex]'))target.tabIndex=-1;
  target.focus();
  if(target.ownerDocument.activeElement!==target)return false;
  target.scrollIntoView({block:'start'});return true;
}
function controls(parent){
  const box=parent.ownerDocument.createElement('div');box.className='ps-tools';parent.append(box);return box;
}
function button(box,text,action){
  const b=box.ownerDocument.createElement('button');b.type='button';
  b.textContent=text;b.onclick=()=>action(b);box.append(b);return b;
}
// Resolve a restored return only within the same snapshot, zone and member.
function restoreBrainLink(root,opener,id,shape,current){
  const card=opener.closest('.ps-device-inventory__member-row');
  const panel=root.querySelector('.ps-anatomical');
  const region=panel&&byKey(panel,'[data-shape-id]','data-shape-id',shape);
  if(!card||card.dataset.memberId!==id||!region)return;
  const link=button(controls(card),'Zurück zur Auswahl',b=>{
    if(!current()||!b.isConnected||!region.isConnected)return;
    const show=()=>{
      if(!current()||!b.isConnected||!region.isConnected||region.disabled||b.ownerDocument.activeElement!==b)return;
      region.click();
      const marker=byKey(panel,'[data-brain-member]','data-brain-member',id);
      if(!current()||!marker?.isConnected||marker.disabled)return;
      marker.click();if(visit(marker))b.parentElement.remove();
    };
    if(panel.hasAttribute('data-brain-held')){
      if(visit(panel.querySelector('.ps-brain-fallback button')))b.parentElement.remove();
      return;
    }
    b.focus({preventScroll:true});
    if(region.disabled)panel.addEventListener('ps-atlas-ready',show,{once:true});
    else show();
  });
  link.dataset.returnShape=shape;
  link.parentElement.classList.add('ps-return-link');
}
// Use the actual card in the top layer. The live fields, form and draft
// stay attached to their original owners. Older engines keep the inline path.
function presentHere(card,origin,focus=card,inline=true){
  if(!card?.isConnected||!origin?.isConnected||typeof card.showPopover!=='function')return inline&&visit(focus);
  if(card.matches(':popover-open'))return focus.focus({preventScroll:true});
  const doc=card.ownerDocument;
  const ancestors=[];
  for(let p=card.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS'&&!p.open)ancestors.push(p);
  const leave=e=>{
    if(!card.isConnected){reset();return;}
    if(!card.contains(e.target)&&card.matches(':popover-open'))card.hidePopover();
  };
  const reset=()=>{
    doc.removeEventListener('focusin',leave,true);
    card.removeEventListener('toggle',closed);
    dismissSheet.delete(card);
    card.removeAttribute('popover');
    delete card.dataset.inPlace;
  };
  const closed=e=>{
    if(e.target!==card||e.newState!=='closed'||card.matches(':popover-open'))return;
    dismiss();
    if(origin.isConnected&&doc.activeElement===doc.body)origin.focus({preventScroll:true});
  };
  function dismiss(){
    if(card.matches(':popover-open'))card.hidePopover();
    reset();
    for(const p of ancestors)if(p.isConnected&&!p.contains(doc.activeElement))p.open=false;
  }
  dismissSheet.set(card,dismiss);
  for(const p of ancestors)p.open=true;
  card.dataset.inPlace='';
  card.setAttribute('popover','auto');
  card.addEventListener('toggle',closed);
  try{
    origin.focus({preventScroll:true});
    card.showPopover();
    if(focus===card)focus.tabIndex=-1;
    focus.focus({preventScroll:true});
    if(doc.activeElement===focus&&card.getBoundingClientRect().height>0){
      doc.addEventListener('focusin',leave,true);
      return;
    }
    card.hidePopover();
  }catch{/* use the normal inline return path */}
  reset();
  if(inline)visit(focus);
}
export function deviceSheetOrigin(surface,id,local,zoneHost,panel,restored){
  let opener;
  if((surface==='zone'||surface==='name')&&local?.dataset.directMember===id)
    opener=local.querySelector(surface==='zone'?'[data-card-origin="zone"]':'.ps-z-name');
  // A verified snapshot retires the HomeKit candidate list. Keep the
  // exact device sheet, but return to the current module's explicit opener.
  // Re-reading the list is a separate user decision.
  else if(surface==='homekit')
    opener=zoneHost?.querySelector('[data-active="homekit"] .ps-service > button[data-card-origin="homekit"]');
  else if(surface==='segment-point'&&restored?.segmentMember===id)
    opener=zoneHost?.querySelector('.ps-segment-view');
  else if(surface==='brain-point'&&restored?.member_id===id)
    opener=panel?.querySelector('.ps-brain-3d__canvas');
  else if(surface==='segment'&&restored?.segmentMember===id)
    opener=zoneHost?.querySelector('[data-card-origin="segment"]');
  else if(surface==='brain'&&restored?.member_id===id)
    opener=panel?.querySelector('[data-card-origin="brain"]');
  else if(surface==='brain-marker'&&restored?.member_id===id&&panel)
    opener=byKey(panel,'.ps-brain-3d__button[data-brain-member]','data-brain-member',id);
  return opener?.isConnected&&!opener.disabled&&!opener.closest('[hidden]')&&opener.checkVisibility?.()!==false?opener:null;
}
function revealMember(root,id,origin,shape=null){
  const card=byKey(root,'li.ps-device-inventory__member-row[data-member-id]','data-member-id',id);
  if(!card)return;
  linkMember(root,card,origin,shape);
  presentHere(card,origin);
}
function linkMember(root,card,origin,shape=null){
  root.querySelector('.ps-return-link')?.remove();
  if(origin){
    const search=origin.dataset?.searchMember===card.dataset.memberId?origin.closest('.ps-member-search'):null;
    const homeKit=origin.closest?.('.ps-homekit-pool')?.closest('.ps-service');
    const link=button(controls(card),'Zurück zur Auswahl',b=>{
      if(!b.isConnected||!root.contains(card))return;
      let target=origin;
      if(search&&!origin.isConnected){
        if(!search.isConnected)return;
        target=byKey(search,'button[data-search-member]','data-search-member',card.dataset.memberId)||
          search.querySelector('input[type="search"]');
      }
      if(homeKit?.isConnected&&(!origin.isConnected||origin.closest('li[hidden]'))){
        target=homeKit.querySelector('.ps-homekit-filter input')||homeKit.querySelector('button:not(:disabled)');
      }
      if(dismissSheet.has(card)&&target?.isConnected&&!target.disabled&&!target.closest('[hidden]')){
        dismissSheet.get(card)();
        target.focus({preventScroll:true});
        if(target.ownerDocument.activeElement===target){
          b.parentElement.remove();
          const rect=target.getBoundingClientRect();
          if(rect.top<0||rect.bottom>target.ownerDocument.defaultView.innerHeight)
            target.scrollIntoView({block:'nearest'});
          return;
        }
      }
      if(visit(target))b.parentElement.remove();
    });
    if(shape)link.dataset.returnShape=shape;
    if(homeKit)link.dataset.cardOrigin='homekit';
    else if(origin.dataset?.cardOrigin)link.dataset.cardOrigin=origin.dataset.cardOrigin;
    else if(origin.matches?.('.ps-z-name')&&origin.closest('[data-direct-member]')?.dataset.directMember===card.dataset.memberId)
      link.dataset.cardOrigin='name';
    else if(origin.dataset?.brainMember===card.dataset.memberId)link.dataset.cardOrigin='brain-marker';
    if(origin.dataset?.searchMember)link.dataset.searchOrigin=origin.dataset.searchMember;
    // The member's .ps-tools owns the live controls, separately from the return link.
    link.parentElement.className='ps-return-link';
    card.prepend?.(link.parentElement);
  }
}
// Only move existing metadata rows. The entity ID, camera notes, live reading,
// original, controls, history and return target stay with the same visible card.
const technicalFields=new Set(['stable-member','basis','native-unknown','category','device-class',
  'device-id','device-label','aliases','original-target'].map(key=>'ps-device-inventory__'+key));
function compactMemberMetadata(card){
  const metadata=card.querySelector('.ps-device-inventory__member-metadata');
  if(!metadata)return;
  const fields=Array.from(metadata.children).filter(row=>technicalFields.has(row.className));
  if(!fields.length)return;
  const doc=card.ownerDocument,details=doc.createElement('details'),summary=doc.createElement('summary');
  details.className='ps-device-technical';
  summary.textContent='Technische Details';
  const entity=card.querySelector('.ps-device-inventory__entity-id');
  if(entity)summary.setAttribute('aria-label','Technische Details · '+entity.textContent);
  details.append(summary);
  for(const field of fields)details.append(metadata.removeChild(field));
  metadata.append(details);
}
// Carry only the chosen member/device across the two views of this zone.
// The destination keeps its own heading. A zoomed-out point can still belong
// to a device, so resolve its family from the same native membership.
export function brainSurfaceView(saved,zone,region,destination){
  const {scope}=zone;
  if(!saved?.segment||!saved.orbit||saved.zone_id!==scope.zone_id||saved.shape_id!==region?.geometry.shape_id||
     !['zone_id','snapshot_id','revision'].every(k=>region?.scope[k]===scope[k])||
     !['brain','segment'].includes(destination))return null;
  const toBrain=destination==='brain';
  const member=toBrain?saved.segmentMember:saved.member_id;
  let device=toBrain?saved.segmentDevice:saved.device_id;
  if(!member&&!device)return null;
  const rows=zone.input.deviceContent.entity_metadata;
  if(member){
    const found=rows.filter(r=>r.member_id===member);
    if(found.length!==1||found[0].snapshot_id!==scope.snapshot_id)return null;
    const owner=found[0].device_id??null;
    if(device!==null&&device!==owner)return null;
    device=owner;
  }else if(!rows.some(r=>r.device_id===device&&r.snapshot_id===scope.snapshot_id))return null;
  // restoreBrainView validates both surfaces against the mounted renderer.
  const shared={...saved,member_id:member,device_id:device,segmentMember:member,segmentDevice:device};
  return toBrain?{...shared,orbit:{...saved.orbit,zoom:1},level:member?'member':'device',
    zoneFrame:false,frameFamily:!!(member&&device)}:
    {...shared,segment:{...saved.segment,zoom:1},segmentZoneFrame:false};
}

// Both shortcuts only prefill the existing HA editor for a confirmed
// single target. The HA catalog remains responsible for the actual action.
export function climateShortcut(card,entry,actions,current){
  const plan=climateIntent(entry);
  if(!plan||!actions?.openEntity||!card?.isConnected||card.getAttribute('data-member-id')!==entry.row.member_id)return null;
  const {row}=entry,unit=entry.climateTarget.unit;
  return {title:plan.title,invoke:origin=>{
    if(!current()||!origin?.isConnected||!card.isConnected||entry.row!==row||
       card.getAttribute('data-member-id')!==row.member_id)return;
    const next=climateIntent(entry);
    if(next?.action===plan.action&&entry.climateTarget.unit===unit&&
       next.parameters.temperature===plan.parameters.temperature)
      actions.openEntity(row,current,origin,next.action,next.parameters);
  }};
}

// Both projections share the mounted zone form. A canvas stays mounted when
// its selected point changes, so keep the exact click binding through HA's
// asynchronous verification and focus return. No point is stored on the canvas.
export function originalControls(doc,zone,cards,current,serial){
  let pending=null;
  const original=(member,opener)=>{
    const form=cards.get(member)?.querySelector('form');
    if(!current()||!form?.isConnected||form.getAttribute('action')!=='./original')return;
    if(opener?.isConnected)opener.focus({preventScroll:true});
    if(current()&&form.isConnected)form.requestSubmit();
  };
  const originalPoint=(member,canvas,stillSelected)=>{
    if(!current()||typeof stillSelected!=='function'||canvas?.localName!=='canvas'||canvas.ownerDocument!==doc||
       !['brain-point','segment-point'].includes(canvas.dataset.cardOrigin))return;
    const rows=zone.input.deviceContent.entity_metadata,issued=serial();
    const row=rows.find(r=>r.member_id===member);
    if(!row||row.snapshot_id!==zone.scope.snapshot_id)return;
    const entity=row.entity_id;
    const valid=(origin,id,target)=>origin===canvas&&id===member&&target===entity&&
      current()&&issued===serial()&&stillSelected()&&canvas.isConnected&&!canvas.closest?.('[hidden],[inert]')&&
      row.snapshot_id===zone.scope.snapshot_id&&row.member_id===id&&row.entity_id===target&&
      rows.includes(row)&&!rows.some(r=>r!==row&&(r.member_id===id||r.entity_id===target));
    if(!valid(canvas,member,entity))return;
    // requestSubmit dispatches synchronously. Ordinary original buttons
    // and later requests never inherit this point's selection guard.
    pending=valid;
    try{original(member,canvas);}finally{pending=null;}
  };
  return {original,originalPoint,pointCheck:()=>pending};
}

// Match only the cards mounted by the current zone. Names never select a service target.
function mountedCards(root){
  const cards=new Map();
  for(const node of root.querySelectorAll?.('li.ps-device-inventory__member-row[data-member-id]')??[]){
    const key=node.getAttribute('data-member-id');
    cards.set(key,cards.has(key)?null:node);
  }
  return cards;
}
function restoreSearch(doc,value,member){
  const search=doc.querySelector('#ps-jumps .ps-member-search');
  const field=search?.querySelector('input[type="search"]');
  if(!field)return null;
  // The fallback is a way into the same zone search, not a choice of
  // its first device. Recreate the unfiltered list on a verified return.
  search.open=true;field.value=value;
  if(!value)field.dataset.browse='true';
  field.oninput();
  if(!member)return field;
  return byKey(search,'[data-search-member]','data-search-member',member)??field;
}
function bindMemberSearch(doc,box,root,zone,current,cards){
  const fold=value=>value.normalize('NFKC').toLocaleLowerCase('de-DE').trim();
  const rows=zone.input.deviceContent.entity_metadata.filter(m=>cards.get(m.member_id))
    .map(m=>({m,keys:[m.entity_id,m.label,m.device_label,...m.aliases].filter(Boolean).map(fold)}));
  if(!rows.length)return;
  const panel=doc.createElement('details'),head=doc.createElement('summary');
  panel.className='ps-member-search';head.textContent='Gerät finden';
  const field=doc.createElement('input'),note=doc.createElement('div'),results=doc.createElement('div');
  field.type='search';field.autocomplete='off';field.maxLength=180;
  field.placeholder='Name, Alias oder Entität';
  field.setAttribute('aria-label','Gerät in dieser Zone finden');
  note.setAttribute('role','status');
  panel.append(head,field,note,results);box.append(panel);
  const draw=()=>{
    if(!current()||!field.isConnected)return;
    const q=fold(field.value);
    results.textContent='';note.textContent='';
    if(!q&&field.dataset.browse!=='true')return;
    const matches=q?rows.filter(({keys})=>keys.some(k=>k.includes(q))):rows;
    note.textContent=matches.length===0?'Kein Treffer in dieser Zone.':
      matches.length>12?'12 von '+matches.length+' Treffern · Bitte genauer suchen.':matches.length+' Treffer';
    for(const {m} of matches.slice(0,12)){
      const card=cards.get(m.member_id);
      const label=m.label===m.entity_id?m.label:m.label+' · '+m.entity_id;
      const item=button(results,label,b=>{
        if(!current()||!b.isConnected||!card.isConnected||!root.contains(card))return;
        revealMember(root,m.member_id,b);
      });
      item.dataset.searchMember=m.member_id;
    }
  };
  field.oninput=draw;
}
// Build only for this mount. Preserve byKey's first-match semantics and
// leave later live navigation and return targets resolved against current DOM.
function firstById(root,selector,key){
  const rows=new Map();
  for(const node of root?.querySelectorAll?.(selector)??[]){
    const id=node.getAttribute(key);
    if(!rows.has(id))rows.set(id,node);
  }
  return rows;
}
function bindZoneNavigation(doc,root,zone,current,actions,cards,own,nativeRows,ruleRows,setup,labels,entries){
  const jump=doc.getElementById?.('ps-jumps');
  if(!jump||!root.querySelectorAll)return;
  jump.textContent='';jump.hidden=false;
  const items=zone.programs;
  const reports=root.querySelector('[data-overview-layout="reports"] h2');
  if(reports)button(jump,'Hausmeldungen',()=>{if(current())visit(reports);});
  for(const [kind,title] of [['automation','Automationen'],['scene','Szenen'],['script','Skripte']]){
    const entries=items.filter(x=>x.row.domain===kind);
    const first=own?.querySelector('[data-native-kind="'+kind+'"]');
    if(first)button(jump,title+' · '+entries.length,()=>{if(current())visit(first);});
  }
  for(const [title,selector] of [['Geräte','li.ps-device-inventory__member-row'],['Regelpfade','.ps-rule-flow'],['Brain','.ps-brain-3d']]){
    const target=root.querySelector(selector);
    if(target){
      if(title==='Brain'&&setup)continue;
      const jumpButton=button(jump,title,()=>{
        if(!current())return;
        visit(target);
      });
      if(title==='Brain')jumpButton.setAttribute('data-brain-jump','');
    }
  }
  if(setup){
    const setupButton=button(jump,'Brain einrichten',()=>{
      if(!current())return;
      const panel=doc.getElementById('brain-options');
      const propose=doc.getElementById('brain-suggest');
      if(!panel||panel.hidden||!propose)return;
      panel.open=true;visit(propose);
    });
    setupButton.setAttribute('data-brain-setup','');
  }
  bindMemberSearch(doc,jump,root,zone,current,cards);
  const links=new Map(zone.input.scopeAliasInput.preparation.registry_member_links.map(x=>[x.entity_id,x]));
  for(const {row,references,partial,hasGraph,managed} of items){
    const target=nativeRows.get(row.entity_id);
    if(!target)continue;
    if(row.domain==='script'){
      const state=target.querySelector('.ps-house-overview__native-state');
      if(state)state.textContent=reportText(links.get(row.entity_id).stock_member);
    }
    const tools=controls(target);
    if(row.domain==='automation'){
      const label=doc.createElement('strong');
      label.textContent=managed?'Eigene PilotSuite-Regel':'HA-Bestand · nicht von PilotSuite verwaltet';
      tools.append(label);
    }
    if(partial){
      const note=doc.createElement('p');note.className='ps-relationship';
      note.textContent='Bezüge nur teilweise verfügbar. Dynamische und zonenfremde Ziele bleiben offen.';
      tools.append(note);
    }
    const graph=hasGraph&&ruleRows.get(row.entity_id);
    if(graph)button(tools,'Zum Regelpfad',()=>{if(current())visit(graph);});
    for(const ref of references){
      const member=links.get(ref.entity_id).stock_member;
      const title=(labels.get(ref.member_id)??ref.label)+' · '+reportText(member);
      const b=button(tools,title,origin=>{if(current())revealMember(root,ref.member_id,origin);});
      b.title=ref.entity_id;
      if(zone.liveReports?.has(ref.member_id))b.dataset.liveReference=ref.member_id;
    }
    if(actions)button(tools,'In Aktionen öffnen',b=>{if(current())actions.openEntity(row,current,b);});
  }
  const volumes=new Map();
  if(actions)for(const row of zone.input.deviceContent.entity_metadata){
    const card=cards.get(row.member_id);
    const tools=card?.querySelector('.ps-tools');
    if(!tools)continue;
    const link=(name,action)=>button(tools,name,b=>{if(current())actions.openEntity(row,current,b,action);});
    const entry=entries.get(row.member_id);
    if(entry?.row===row&&row.domain==='climate'&&row.snapshot_id===zone.scope.snapshot_id){
      const climate=climateShortcut(card,entry,actions,current);
      if(climate)button(tools,climate.title,climate.invoke);
    }
    if(entry?.row===row&&['light','switch','fan','input_boolean','media_player'].includes(row.domain)){
      const name=labels.get(row.member_id)??row.label;
      syncDetailSwitch(tools,entry,actions,current,name);
      if(row.domain==='light')attachDimmer(tools,row,entry.value,actions,current,name,'detail-brightness');
      if(row.domain==='media_player'){
        const volume=attachPlayerControls(tools,entry,actions,current,name,'detail-volume');
        if(volume)volumes.set(row.member_id,volume.refresh);
      }
    }
    link('Weitere HA-Aktionen',null);
  }
  return volumes;
}


function syncDetailSwitch(tools,entry,actions,current,label){
  if(!actions?.openQuick)return;
  const {row,value}=entry;
  let toggle=tools.querySelector('[data-live-switch]');
  const next=quickIntent(entry);
  const send=origin=>{
    const action=quickIntent(entry);
    if(!current()||!origin.isConnected||origin.hidden||!playerPressMatches(origin,action)||!action||action.title!==origin.textContent||
       origin.dataset.liveSwitch!==row.member_id)return;
    actions.openQuick(row,current,origin,action.action,{},
      {name:label??row.label??row.entity_id,title:action.title,state:value.state,...(action.group?{group:action.group}:{})});
  };
  if(!toggle&&next){
    toggle=button(tools,next.title,send);
    toggle.dataset.liveSwitch=row.member_id;
    toggle.dataset.directPart='detail-switch';
  }else if(toggle){
    toggle.onclick=()=>send(toggle);
    toggle.hidden=!next;
    if(next)toggle.textContent=next.title;
  }
  if(toggle&&next)bindPlayerPress(toggle,next);
}

const styxProviders=new Map([
  ['bundled','Mitgeliefertes lokales Modell'],['hermes','Hermes Agent'],
  ['ollama_local','Ollama (lokaler Dienst)'],['ollama_cloud','Ollama Cloud']
]);

const hermesPreflight=new Map([
  ['hermes_catalog_tls','TLS-Prüfung beim Laden der Modellliste fehlgeschlagen. Prüfe das Zertifikat.'],
  ['hermes_catalog_auth','Zugriff auf die Modellliste abgelehnt. Prüfe die Berechtigung in der App-Konfiguration.'],
  ['hermes_catalog_unavailable','Modellliste nicht erreichbar oder Abruf fehlgeschlagen.'],
  ['hermes_catalog_invalid','Modellliste nicht auswertbar.'],
  ['hermes_model_missing','Das konfigurierte Modell fehlt in der Modellliste.']
]);
function styxProblem(code,primary,fallback){
  if(code==='model_busy')return 'Styx bearbeitet gerade eine andere Frage. Keine Frage gesendet.';
  if(code==='model_input_limit')
    return 'Die Auswahl und die Frage sind zusammen zu lang für Hermes. Kürze die Frage oder wähle weniger Belege. Es wurde nichts an den Anbieter gesendet.';
  if(primary==='hermes'){
    const suffix=fallback==='none'?'':' Auch vom Ausweichziel liegt keine bestätigte Antwort vor.';
    if(hermesPreflight.has(code))return 'Hermes · '+hermesPreflight.get(code)+' Keine Frage an Hermes gesendet.'+suffix;
    if(code==='hermes_chat_auth')return 'Hermes-Chat · Zugriff abgelehnt. Prüfe die Chatberechtigung.'+suffix;
    if(code==='hermes_chat_tls')return 'Hermes-Chat · TLS-Prüfung fehlgeschlagen. Prüfe das Zertifikat.'+suffix;
  }
  if(code==='model_unconfirmed'||primary==='hermes')
    return 'Keine bestätigte Agentenantwort. Eine Verarbeitung durch Hermes ist möglich. Prüfe den Verlauf vor einer weiteren Frage.';
  return 'Styx ist gerade nicht verfügbar. Prüfe die App-Konfiguration oder aktualisiere die Zone.';
}

export function bindStyx(doc,zone,view,ref,current,route){
  const area=doc.getElementById?.('ps-styx');
  if(!area)return;
  area.ontoggle=null;area.textContent='';area.open=false;area.hidden=false;
  const add=(tag,text)=>{
    const node=doc.createElement(tag);node.textContent=text;area.append(node);return node;
  };
  add('summary','Styx · '+zone.title+' verstehen');
  const selected=new Map();
  let base=zoneEvidence(zone,view),facts=base;
  const preview=add('pre',facts);
  let changed=()=>{};
  const update=(key,text)=>{
    if(!current()||!preview.isConnected)return;
    if(text)selected.set(key,text);else if(!selected.delete(key))return;
    facts=evidenceText([base.split('\n')[0],...selected.values(),...base.split('\n').slice(1)]);
    preview.textContent=facts;
    changed();
  };
  update.refresh=()=>{
    if(!current()||!preview.isConnected)return;
    const now=zoneEvidence(zone,view);
    if(now===base)return;
    base=now;
    const next=evidenceText([base.split('\n')[0],...selected.values(),...base.split('\n').slice(1)]);
    if(next!==facts){facts=next;preview.textContent=facts;changed();}
  };
  update.history=styxContext=>{
    if(!current()||!preview.isConnected)return;
    // Keep the mounted zone, selected evidence, local question and providers.
    // Reuse the ordinary refresh to expire any consent on changed evidence.
    view={...view,styxContext};
    update.refresh();
  };
  // Only an absent route retains the former bundled-only contract.
  const {primary,fallback,ready}=route===undefined?{primary:'bundled',fallback:'none',ready:true}:route??{};
  if(ready!==true||!styxProviders.has(primary)||primary===fallback||
     (fallback!=='none'&&(!styxProviders.has(fallback)||fallback==='hermes'))){
    add('p','Styx ist nicht eingerichtet. Prüfe den Anbieter in der App-Konfiguration von PilotSuite. Die angezeigte Auswahl bleibt verfügbar.');
    return update;
  }
  const external=primary!=='bundled'||fallback!=='none';
  if(external){
    add('p','Empfänger · '+styxProviders.get(primary)+(fallback==='none'?' · Kein Ausweichziel':
      ' · Mögliches Ausweichziel · '+styxProviders.get(fallback)));
    add('p','Die genannten Anbieter können deine Frage und die oben angezeigten Daten verarbeiten. PilotSuite zeigt die Antwort als Text. Sie kann Fehler enthalten.');
    if(primary==='hermes')add('p','Hermes ist ein eigenständiger Agent. Er kann seine eigenen Werkzeuge gemäß seiner Konfiguration einsetzen.');
  }else add('p','Nur diese Auswahl und deine Frage gehen an das lokale Modell. Die Antwort kann irren. Styx kann hier nichts ausführen.');
  const q=add('textarea','');q.rows=2;q.maxLength=600;q.placeholder='Was meldet diese Zone?';
  q.setAttribute('aria-label','Frage zu dieser Zone');
  const consent=external?doc.createElement('input'):null;
  if(consent){
    const label=add('label','');
    consent.type='checkbox';consent.checked=false;consent.autocomplete='off';
    const text=doc.createElement('span');
    text.textContent='Ich bestätige den Versand dieser Frage und Auswahl an den Empfänger'+
      (fallback==='none'?'.':' und bei Bedarf an das Ausweichziel.');
    label.append(consent,text);
  }
  const ask=add('button','Styx fragen');ask.type='button';ask.disabled=external;
  const notice=add('p','');notice.setAttribute('role','status');
  const {zone_id,tag,revision,snapshot_id}=zone.scope;
  const visible=()=>current()&&area.open&&!area.hidden&&q.isConnected&&ask.isConnected&&
    preview.isConnected&&preview.textContent===facts&&zone.scope.zone_id===zone_id&&
    zone.scope.tag===tag&&zone.scope.snapshot_id===snapshot_id&&view.snapshot_id===snapshot_id&&zone.scope.revision===revision&&
    (route===undefined||(route.ready===true&&route.primary===primary&&route.fallback===fallback));
  let generation=0,approved=null;
  const reset=()=>{
    approved=null;
    if(consent){consent.checked=false;ask.disabled=true;}
  };
  changed=()=>{
    generation++;
    reset();
    notice.textContent='';
  };
  q.oninput=changed;
  area.ontoggle=()=>{if(!area.open&&(external||q.disabled))changed();};
  if(consent)consent.onchange=()=>{
    if(!visible()||!consent.checked||q.disabled){reset();return;}
    approved=q.value;ask.disabled=false;
  };
  ask.onclick=async()=>{
    if(!visible()||ask.disabled||q.disabled)return;
    if(consent&&(!consent.checked||approved!==q.value)){reset();return;}
    const input=q.value,question=input.trim(),version=generation;
    if(!question){reset();notice.textContent='Gib eine Frage zur angezeigten Auswahl ein.';return;}
    const valid=()=>visible()&&version===generation&&q.value===input;
    reset();
    ask.disabled=q.disabled=true;
    if(consent)consent.disabled=true;
    notice.textContent=external?'Styx wartet auf die Antwort …':'Das lokale Modell antwortet …';
    try{
      const answer=await exchange('styx',{ref,zone_id,label_id:tag,question,facts,
        ...(external?{route:{primary,fallback},confirmed:true}:{})},AbortSignal.timeout(110000));
      if(!valid())return;
      if(answer?.status!=='explained'||typeof answer.answer!=='string'||!answer.answer.trim())throw Error('invalid_reply');
      if(external){
        const {provider,fallback_used}=answer;
        if(typeof fallback_used!=='boolean'||!styxProviders.has(provider)||
           provider!==(fallback_used?fallback:primary))throw Error('invalid_route');
        notice.textContent=(fallback_used?'Antwort vom Ausweichziel ':'Antwort von ')+styxProviders.get(provider)+' · '+answer.answer;
      }else notice.textContent=answer.answer;
    }catch(error){
      if(valid())notice.textContent=styxProblem(error?.message,primary,fallback);
    }finally{
      if(q.isConnected){
        if(!valid())notice.textContent='';
        q.disabled=false;ask.disabled=external;
        if(consent)consent.disabled=false;
      }
    }
  };
  return update;
}

// The model and the preview get the same complete lines, including
// the units, time window and any qualification at the end of each line.
export function evidenceText(lines,more=false){
  const suffix='Auswahl gekürzt.';
  if(!more&&lines.join('\n').length<=3000)return lines.join('\n');
  const kept=[];
  let left=3000-suffix.length;
  for(const line of lines){
    if(line===suffix||line.length+1>left)break;
    kept.push(line);left-=line.length+1;
  }
  return [...kept,suffix].join('\n');
}

export function zoneEvidence(zone,view){
  const scope=zone.scope,ctx=view.styxContext?.result;
  const same=s=>s&&['zone_id','revision','snapshot_id'].every(k=>s[k]===scope[k]);
  if(scope.snapshot_id!==view.snapshot_id||!view.zoneViews.some(v=>same(v.projection)))
    throw Error('selection_expired');
  const facts=['Zone · '+zone.title+' · '+scope.snapshot_id.split(' · ')[0]];
  // A zone has a native anchor even without a rule or selected sensor history.
  const rows=view.houseState?.snapshot_id===scope.snapshot_id?
    view.houseState.zones.filter(row=>row.zone_id===scope.zone_id):[];
  const occupancy=rows.length===1&&same(rows[0])?rows[0].native_zone_occupancy:null;
  const report=occupancy?.report;
  const member=zone.input.scopeAliasInput.presenceAnchor?.alias.member_id;
  const supplied=occupancy?.status==='reported'&&report?.id===member&&
    report.snapshot_id===scope.snapshot_id&&report.state===occupancy.display_state;
  const open=['unknown','unavailable'].includes(occupancy?.status)&&report===null&&occupancy.display_state===null;
  const projection=view.zoneViews.find(v=>same(v.projection))?.projection;
  const state=member&&occupancy?.source==='native_anchor'&&(supplied||open)&&
    projection?.presence_anchor_report?.id===member?anchorReading(zone,member,report?.state):null;
  facts.push('Zonenpräsenz · '+(state==='on'?'Ein gemeldet':state==='off'?'Aus gemeldet':'unbekannt'));
  if(same(ctx?.scope)){
    const h=ctx.history_knowledge;
    if(h?.status==='provided'){
      const m=zone.input.deviceContent.entity_metadata.find(row=>row.member_id===h.member_id);
      const n=h.recorded.last_recorded;
      const at=t=>new Date(t/1000).toLocaleString('de-DE');
      const live=liveMetric(zone,h.member_id);
      const report=Date.parse(live?live.report.record.reported_at:h.current.reported_at);
      const text=live?reportText(live.link.stock_member):(h.current.value??'unbekannt')+' '+(h.current.unit??'');
      if(m)facts.push(m.label+' · aktuell '+text+
        ' · '+(Number.isFinite(report)?'gemeldet '+new Date(report).toLocaleString('de-DE'):'Meldezeit unbekannt'),
        'Recorder · 2 Stunden · '+at(h.window.start_us)+' – '+at(h.window.end_us)+' · '+
        (n?'letzter Messpunkt '+n.value+' '+n.unit+' um '+at(n.timestamp_us):'kein gesicherter Messpunkt')+
        ' · '+h.recorded.gap_record_count+(h.recorded.gap_record_count===1?' Lückenmeldung':' Lückenmeldungen')+
        '. Abdeckung ungewiss.');
    }
  }
  const lines=zone.input.scopeAliasInput.preparation.registry_member_links;
  const members=new Map(zone.input.deviceContent.entity_metadata.map(row=>[row.member_id,row]));
  const programs=zone.programs.filter(x=>x.row.domain==='automation');
  if(programs.length)facts.push('Automationen · '+programs.length+' · Ausführung und Wirkung offen');
  const rules=zone.input.companions.ruleInputs?.find(group=>same(group.scope))?.rules;
  for(const item of programs.slice(0,5)){
    // Only the editor's complete, linear rules have a known step order.
    const rule=item.managed&&!item.partial&&rules?.find(r=>same(r.scope)&&r.rule_id===item.row.entity_id);
    if(rule)facts.push(rule.label+' · Konfiguration '+rule.nodes.map(node=>node.label).join(' → '));
    else facts.push(item.row.label+' · Konfiguration '+
      (item.hasGraph?item.references.map(m=>m.label).join(', ')||'ohne belegte lokale Ziele':'unbekannt')+
      (item.partial?' (Ausschnitt)':''));
  }
  for(const {stock_member,member_id} of lines.slice(0,15)){
    const row=members.get(member_id);
    if(row&&!['scene','script','automation'].includes(row.domain))
      facts.push(row.label+' · '+reportText(stock_member));
  }
  return evidenceText(facts,lines.length>15||programs.length>5);
}
