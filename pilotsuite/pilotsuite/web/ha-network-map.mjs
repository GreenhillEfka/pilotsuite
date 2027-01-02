// H02: passive Matter inventory and deliberately opened original HA page.
// Static allowlist proven against HA Core 2026.12.3 / frontend 20261125.7.
// Never use any wire URL, iframe, fetch, WS command, refresh or map preview.
const ROOT_ROUTE='/config/matter/visualization';
const ROUTE_KIND='matter_network_map';
const MAX=20000;
const COUNT_KEYS=['total','reported','unavailable','unknown','conflict'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const number=v=>Number.isSafeInteger(v)&&v>=0&&v<=MAX;
const count=v=>exact(v,COUNT_KEYS)&&COUNT_KEYS.every(k=>number(v[k]))&&
  v.total===v.reported+v.unavailable+v.unknown+v.conflict;
const inventory=v=>exact(v,['counts','device_count'])&&count(v.counts)&&
  number(v.device_count)&&v.device_count<=v.counts.total;
const instant=s=>{
  if(typeof s!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(s))return false;
  const t=Date.parse(s);return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===s.slice(0,19);
};
const zoneId=s=>typeof s==='string'&&/^ha-zone-[a-f0-9]{32}$/.test(s);

// The wire is restricted even though it comes from an existing owner
// reader. It is never a route or topology URL source.
export function validMatterMap(value){
  if(!exact(value,['schema','source','scope_valid','stream_valid','as_of','inventory','zones','map'])||
     value.schema!==1||value.source!=='admitted_native_matter_registry'||value.scope_valid!==true||
     typeof value.stream_valid!=='boolean'||!instant(value.as_of)||!inventory(value.inventory)||
     !Array.isArray(value.zones)||value.zones.length>128)return false;
  const seen=new Set(), totals={total:0,reported:0,unavailable:0,unknown:0,conflict:0};
  let deviceTotal=0;
  for(const z of value.zones){
    if(!exact(z,['zone_id','counts','device_count'])||!zoneId(z.zone_id)||seen.has(z.zone_id)||
       !inventory({counts:z.counts,device_count:z.device_count})||
       z.device_count>value.inventory.device_count||COUNT_KEYS.some(k=>z.counts[k]>value.inventory.counts[k]))return false;
    seen.add(z.zone_id);
    deviceTotal+=z.device_count;
    for(const k of COUNT_KEYS)totals[k]+=z.counts[k];
  }
  if(COUNT_KEYS.some(k=>totals[k]<value.inventory.counts[k])||totals.total>MAX||deviceTotal<value.inventory.device_count)return false;
  if(!value.stream_valid&&
     (value.inventory.counts.unknown!==value.inventory.counts.total||value.zones.some(z=>z.counts.unknown!==z.counts.total)))return false;
  const m=value.map;
  if(!exact(m,['route_kind','reason','topology_status','collected_at','server_support'])||
     m.topology_status!=='not_loaded'||m.collected_at!==null||m.server_support!=='unknown')return false;
  if(!value.stream_valid)return m.route_kind===null&&m.reason==='stream_unverified';
  if(value.inventory.device_count===0)return m.route_kind===null&&m.reason==='no_admitted_device';
  return m.route_kind===null&&m.reason==='version_unverified'||
    m.route_kind===ROUTE_KIND&&m.reason==='verified_core_route';
}

// Same host family as the existing inline HA Original-card bridge. No
// direct native route from standalone fixtures, unknown frames or hosts.
function nativeFrame(doc){
  try{
    const view=doc.defaultView,frame=view?.frameElement;
    const origin=view?.location?.origin,parent=frame?.ownerDocument?.defaultView?.location?.origin;
    return frame?.localName==='iframe'&&frame.isConnected&&frame.contentWindow===view&&
      frame.getRootNode()?.host?.localName==='ha-panel-app'&&
      typeof origin==='string'&&/^https?:\/\//.test(origin)&&origin===parent?frame:null;
  }catch{return null;}
}

export function mountMatterMap(host,value,{current}={}){
  const doc=host?.ownerDocument;
  if(!doc||typeof current!=='function'||!validMatterMap(value))return false;
  const stillCurrent=()=>{
    try{return host.isConnected&&!doc.hidden&&current()===true;}
    catch{return false;}
  };
  if(!stillCurrent())return false;
  const add=(parent,tag,text)=>{
    const el=doc.createElement(tag);el.textContent=text;parent.append(el);return el;
  };
  const panel=add(host,'section','');
  panel.className='ps-health-matter';
  panel.setAttribute('aria-label','Passive Matter-Inventur und HA-Originalkarte');
  add(panel,'h3','Matter · zugelassene Inventur');
  const {counts,device_count}=value.inventory;
  add(panel,'p','HA-Meldungen: '+counts.reported+' gemeldet · '+counts.unavailable+' nicht verfügbar · '+counts.unknown+' unbekannt · '+counts.conflict+' widersprüchlich.');
  add(panel,'p',device_count+' zugeordnete Geräte im geprüften Ausschnitt. Keine Aussage über Erreichbarkeit, Mesh-Verbindungen oder Funkqualität.');
  add(panel,'p','Inventurstand: '+value.as_of+'. Letzte Topologiekarte in PilotSuite: nicht geladen.');
  add(panel,'p','Matter-Server-Unterstützung nicht geprüft. Die native HA-Seite lädt ihre Karte selbst und kann dabei eigene Datenerfassung starten. PilotSuite sendet keinen Scan oder Refresh. Die aktive Topologie-Aktualisierung ist eine separate HA-Funktion.');
  add(panel,'p','Eine leere oder ältere native Karte oder eine fehlende Verbindungslinie (z. B. bei Ethernet-Matter) bedeutet nicht automatisch einen Gerätefehler.');
  const manual='In Home Assistant: Einstellungen → Konnektivität → Matter → Karte anzeigen (falls verfügbar).';
  const notice=add(panel,'p','');notice.setAttribute('role','status');
  if(value.map.route_kind!==ROUTE_KIND||!nativeFrame(doc)){
    notice.textContent=manual+' Ein direkter Originalweg ist für diesen Abruf nicht belegt.';
    return true;
  }
  const action=add(panel,'button','Matter-Karte in Home Assistant öffnen');
  action.type='button';
  action.setAttribute('aria-label','Matter-Karte in Home Assistant öffnen (neuer Tab)');
  add(panel,'p','PilotSuite bleibt offen. Zurück durch Schließen des nativen Tabs oder Wechsel zu PilotSuite.');
  action.addEventListener('click',event=>{
    event.preventDefault();
    // Programmatic event replay must not open even a same-origin page.
    if(event.isTrusted!==true||!stillCurrent()||!nativeFrame(doc)||!action.isConnected||
       !validMatterMap(value)||value.map.route_kind!==ROUTE_KIND){
      if(event.isTrusted===true){notice.textContent=manual+' Der gültige Originalweg ist nicht mehr belegt.';action.disabled=true;}
      return;
    }
    const a=doc.createElement('a');
    a.href=ROOT_ROUTE;a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';
    // Create the href only within the deliberate, synchronous user gesture.
    // No persistent link or prefetch; native HA checks its own authorization.
    panel.append(a);
    try{a.click();notice.textContent='Falls kein neuer Tab erscheint, '+manual;}
    finally{a.remove();}
  });
  return true;
}
