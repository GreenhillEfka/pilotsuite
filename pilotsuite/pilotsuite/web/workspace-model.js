/* Presentation-only helpers: no configuration storage, inference or execution authority. */
(function(root) {
  'use strict';
  const PS_NATIVE_BUILD=Object.freeze({"version":"0.1.17","protocol":3,"backend":"ea927c2aacd8561640e5df0f8865853c18fd37809c4dd1cc52289c89794d58be","frontend":"23316072e04ea0beddd16a0c86569ae92d9b799276156e7b02bcc717ad2687c0"});
  const PS_APP_PANEL_BUILD=Object.freeze({"version":"0.1.0-alpha.145","generation":"f79dc8a5acb61806c4749eb85244fb2ae6d04edd1f5541a31f44130462b99285"});
  const nativeBuildDiagnosis=status=>{
    if(!status||typeof status.backendBuild!=='string'||!/^[a-f0-9]{64}$/.test(status.backendBuild))return 'unknown';
    return status.version===PS_NATIVE_BUILD.version&&status.protocol===PS_NATIVE_BUILD.protocol&&status.backendBuild===PS_NATIVE_BUILD.backend?'expected':'different';
  };
  const releaseVersionNewer=(installed,latest)=>{
   const parts=value=>{
    const m=typeof value==='string'&&/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-(alpha|beta|rc)\.(0|[1-9]\d{0,8}))?$/.exec(value);
    return m?[+m[1],+m[2],+m[3],['alpha','beta','rc',undefined].indexOf(m[4]),Number(m[5]??0)]:null;
   };
   const a=parts(installed),b=parts(latest);if(!a||!b)return false;
   const i=a.findIndex((value,i)=>value!==b[i]);return i>=0&&b[i]>a[i];
  };
  const views = Object.freeze(['cockpit','config','documentation']);
  const primaryView = view => views.includes(view)?view:'cockpit';
  const roles = Object.freeze({presence:'Präsenz & Bewegung',temperature:'Temperatur',humidity:'Feuchte',
    illuminance:'Helligkeit (Lux)',daylight_binary:'Helligkeitsindikator',light:'Leuchten',
    climate:'Klimaregler',media:'Medienplayer',atmosphere:'Atmosphärenwunsch',reference_temperature:'Vergleichstemperatur'});
  const modules = Object.freeze([
    {id:'presence',title:'Anwesenheit',icon:'presence',roles:['presence'],description:'Quellen, Raumstatus und Nachlauf getrennt prüfen.'},
    {id:'lighting',title:'Beleuchtung',icon:'light',roles:['illuminance','daylight_binary','light'],description:'Tageslicht und Leuchtenzustand klar unterscheiden.'},
    {id:'climate',title:'Raumklima',icon:'climate',roles:['temperature','humidity','climate','reference_temperature'],description:'Messwerte und Regler in einer gemeinsamen Ansicht.'},
    {id:'media',title:'Musik & Atmosphäre',icon:'media',roles:['media','atmosphere'],description:'Player und bewusste Wünsche zuordnen.'}
  ]);
  const number = v => typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('de-DE',{maximumFractionDigits:1}) : '—';
  const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
  function preferences(value) {
    const p = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return {view:views.includes(p.view)?p.view:'cockpit',theme:['auto','light','dark'].includes(p.theme)?p.theme:'auto',
      density:p.density==='compact'?'compact':'comfortable',ids:p.ids===true};
  }
  function current(context, inventory, zone) {
    return !!context && !!inventory && !!zone && inventory.zone_id===zone &&
      Number.isSafeInteger(inventory.revision) && inventory.revision>=0 && context.revision===inventory.revision &&
      context.foundation?.zone_id===zone && context.foundation?.revision===inventory.revision;
  }
  function metric(summary, kind) {
    const s=summary?.[kind];
    if(!s || !['available','partial'].includes(s.status)) return '—';
    if(typeof s.value==='number' && Number.isFinite(s.value)) return `${number(s.value)}${s.unit?' '+s.unit:''}`;
    if((kind==='presence'||kind==='light') && count(s.on)!==null && count(s.total)!==null)
      return `${s.on} / ${s.total} aktiv`;
    return '—';
  }
  function diff(before, after) {
    const b=before||{}, a=after||{}, rows=[];
    for(const k of Object.keys(roles)) {
      const old=[...new Set(Array.isArray(b.roles?.[k])?b.roles[k]:[])].sort();
      const next=[...new Set(Array.isArray(a.roles?.[k])?a.roles[k]:[])].sort();
      if(JSON.stringify(old)!==JSON.stringify(next)) rows.push({key:k,label:roles[k],before:old,after:next,kind:'sources'});
    }
    for(const [key,label] of [['learning','Aktivitätslernen'],['context_learning','Lichtkontext lernen']]) {
      if((b[key]===true)!==(a[key]===true)) rows.push({key,label,before:b[key]===true?'An':'Aus',after:a[key]===true?'An':'Aus',kind:'consent'});
    }
    const defaults={min_events:5,min_days:3,timezone:'UTC',day_mode:'all'};
    for(const [key,label] of [['min_events','Mindestaktivierungen'],['min_days','Beobachtungstage'],['timezone','Zeitzone'],['day_mode','Tagesgruppen']]) {
      const old=b.detector?.[key]??defaults[key], next=a.detector?.[key]??defaults[key];
      if(old!==next) rows.push({key,label,before:old,after:next,kind:'detector'});
    }
    return rows;
  }
  function effectiveRoles(context) {
    const saved=context?.config?.roles||{}, effective=context?.effective_roles||{}, result={};
    for(const key of Object.keys(roles)) {
      const values=Object.hasOwn(saved,key)?saved[key]:effective[key];
      if(Array.isArray(values)) result[key]=[...new Set(values.filter(v=>typeof v==='string'))];
    }
    return result;
  }
  function roleOrigin(context,key) {
    return Object.hasOwn(context?.config?.roles||{},key)?'manual':'derived';
  }
  function rolesForSave(context, selected, touched=[]) {
    const saved=context?.config?.roles||{}, touchedSet=new Set(Array.isArray(touched)?touched:[]), result={};
    for(const key of Object.keys(roles)) {
      if(!Object.hasOwn(saved,key)&&!touchedSet.has(key)) continue;
      const values=Array.isArray(selected?.[key])?selected[key]:[];
      result[key]=[...new Set(values.filter(v=>typeof v==='string'))].sort();
    }
    return result;
  }
  function temperatureComparison(summary, source) {
    const refs=Array.isArray(summary?.reference_temperature)?summary.reference_temperature:[];
    const ref=refs.find(r=>r?.source===source), zone=summary?.temperature;
    const finite=v=>typeof v==='number'&&Number.isFinite(v);
    if(!ref||ref.quality!=='good'||!finite(ref.value)) return {value:null,unit:null,delta:null};
    const comparable=zone?.status==='available'&&finite(zone.value)&&ref.unit&&zone.unit===ref.unit&&
      Array.isArray(zone.sources)&&!zone.sources.includes(source);
    return {value:ref.value,unit:ref.unit||null,delta:comparable?zone.value-ref.value:null};
  }
  function retainedIntegrity(value) {
    const keys=['activity_evidence','history_provenance','history_imports',
      'pattern_feedback','coverage_checks','activity_context'];
    let affected=0;
    for(const group of ['excluded_rows','normalized_rows']) {
      const rows=value && typeof value[group]==='object' && !Array.isArray(value[group])?value[group]:{};
      for(const key of keys) {
        const amount=count(rows[key]);
        if(amount!==null) affected=Math.min(Number.MAX_SAFE_INTEGER,affected+amount);
      }
    }
    return {degraded:value?.status==='degraded'&&affected>0,affected};
  }
  const utc=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'UTC'});
  function connectionSummary(status){
    const ha=status?.home_assistant, stamp=ha?.last_refresh_at;
    const dated=typeof stamp==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(stamp)?Date.parse(stamp):NaN;
    const last=Number.isFinite(dated)?utc.format(new Date(dated))+' UTC':null;
    if(status?.ready===true&&ha?.connected===true&&ha.event_stream_connected===true&&ha.snapshot_fresh===true&&last){
      return `Mit Home Assistant verbunden · geprüfter Bestand: ${last}`;
    }
    const cause=ha?.connected!==true?'HA-Verbindung derzeit nicht bestätigt':ha.event_stream_connected!==true?
      'HA-Ereignisstrom derzeit nicht bestätigt':ha.snapshot_fresh!==true?'HA-Bestandsdaten nicht aktuell':'HA-Bereitschaft nicht bestätigt';
    return last?`${cause} · letzter gemeldeter Bestand: ${last} (nicht aktuell)`:`${cause} · noch kein bestätigter Bestand verfügbar`;
  }
  // A browser session and the service's reported inventory readiness are
  // separate observations. Neither is evidence for an authenticated coupling.
  function appConnectionSummary(connected,status){
    return {session:'Diese PilotSuite-Ansicht (HA-Sitzung): '+(connected===true?'verbunden':'nicht verbunden'),
      background:'PilotSuite-Hintergrunddienst (zuletzt gemeldet): '+connectionSummary(status)};
  }
  // These two independent read probes are the only authority for choosing
  // a backend. Denial, timeout or malformed data is not absence.
  async function panelCapability(call){
    const read=type=>Promise.resolve().then(()=>call({type:'pilotsuite_single_action/'+type}));
    const [diagnostics,workspace]=await Promise.allSettled([read('workspace_diagnostics'),read('workspace')]);
    const absent=row=>row.status==='rejected'&&row.reason?.code==='unknown_command';
    if(absent(diagnostics)&&absent(workspace))return {mode:'stock',rows:null,legacy:false};
    const overview=workspace.status==='fulfilled'?workspace.value:null;
    const valid=Array.isArray(overview?.zones)&&overview.zones.length<=128&&
      overview.zones.every(zone=>typeof zone?.anchor==='string'&&/^binary_sensor[.][a-z0-9_]{1,128}$/.test(zone.anchor)&&
       typeof zone.name==='string'&&!!zone.name.trim());
    if(!valid)return {mode:'unavailable',rows:null,legacy:false};
    if(absent(diagnostics))return {mode:'native',rows:overview.zones,legacy:true};
    const data=diagnostics.status==='fulfilled'?diagnostics.value:null;
    if(typeof data?.core_version!=='string'||!data.core_version.trim()||
       !(data.integration_version===null||typeof data.integration_version==='string')||
       typeof data.native_entry!=='boolean')return {mode:'unavailable',rows:null,legacy:false};
    const attested=data.runtime_attested===true&&typeof data.integration_version==='string'&&
      /^[0-9A-Za-z.+_-]{1,80}$/.test(data.integration_version)&&Number.isSafeInteger(data.native_protocol)&&
      data.native_protocol>=1&&data.native_protocol<=999;
    return {mode:'native',rows:overview.zones,legacy:false,nativeEntry:data.native_entry===true,
      ...(data.native_entry===true&&data.native_retirement_guard===true?{nativeRetirementGuard:true}:{}),
      nativeLightSwagger:data.swagger===true&&data.light_http===true,
      ...(attested?{nativeStatus:{version:data.integration_version,protocol:data.native_protocol,
        ...(typeof data.native_backend_build==='string'&&/^[a-f0-9]{64}$/.test(data.native_backend_build)?{backendBuild:data.native_backend_build}:{})}}:{})};
  }
  function zoneNavigationName(name){
    return typeof name==='string'?name.replace(/^[\p{White_Space}\uFEFF\u200B\u2060]+/u,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+$/u,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+Zonenpräsenz$/iu,'').replace(/[\p{White_Space}\uFEFF\u200B\u2060.·•∙⋅‧․．。]+$/u,''):name;
  }
  // Current, admitted zones only. Reserve real names before adding an anchor.
  function zoneNavigationLabels(zones){
    const labels=new Map(),taken=new Set(),duplicates=new Set();
    const key=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
    for(const {id,name} of zones){
      const label=zoneNavigationName(name)||id,k=key(label);
      if(taken.has(k))duplicates.add(k);
      labels.set(id,label);taken.add(k);
    }
    for(const [id,name] of labels)if(duplicates.has(key(name))&&name!==id){
      const base=name+' ('+id+')';let label=base;
      for(let n=2;taken.has(key(label));n++)label=base+' #'+n;
      taken.add(key(label));labels.set(id,label);
    }
    return labels;
  }
  // Dispatch hint only: never resolve a room, value, permission or operation
  // here. All current/ambiguous/unsupported answers remain native dialog.
  function localStyxMeasurementIntent(text){
    if(typeof text!=='string'||!text.trim()||text.length>2500)return false;
    const phrase=text.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu,' ');
    if(/^präsenzsignal (?:erklären|definition|bedeutung|interpretieren|verstehen)\??$/u.test(phrase))return false;
    // Signal prompt or short named request only. The chooser owns zone selection.
    if(/^ist (?:die präsenz|das präsenzsignal)(?: (?:in|im) .+)? aktiv\??$/u.test(phrase)||
       /^präsenzsignal (?:(?:in|im) )?(?:[\p{L}\p{N}_.-]+|„[^“]+“)\??$/u.test(phrase))return true;
    const words=phrase.match(/[\p{L}\p{N}]+/gu)??[];
    const measurement=word=>/^(?:(?:raum)?temperatur(?:en|wert)?|luftfeucht(?:e|igkeit)|feuchte|feuchtigkeit|lux|beleuchtungsstärke|lichtstärke|helligkeit|helligkeits(?:mess)?wert|raumausleuchtung|(?:raum)?beleuchtungsgrad)$/.test(word);
    const location=words.some(word=>/^(?:im|am|in|auf|für|vom|von|aus|beim|unter|unser\w*|mein\w*|hier|daheim|zuhause)$/.test(word));
    // "Arbeitsbereich Temperatur" is also a local candidate. Only purely
    // educational wording without any location stays on the general text path.
    const education=/^(?:was bedeutet|was ist|definiere|erkläre den begriff|was ist der unterschied)(?: |$)/.test(words.join(' '));
    if(words.some(measurement))return location||!education;
    // Do not leak an implicit household warmth/moisture question to a model.
    // The existing measurement-only native branch may ask for an explicit term.
    return location&&words[0]==='wie'&&['warm','kalt','heiß','feucht','hell'].includes(words[1]);
  }
  const api=Object.freeze({nativeBuild:PS_NATIVE_BUILD,appPanelBuild:PS_APP_PANEL_BUILD,nativeBuildDiagnosis,releaseVersionNewer,zoneNavigationName,zoneNavigationLabels,localStyxMeasurementIntent,views,primaryView,roles,modules,number,count,preferences,current,metric,diff,
    effectiveRoles,roleOrigin,rolesForSave,temperatureComparison,retainedIntegrity,connectionSummary,appConnectionSummary,panelCapability});
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  if(root) root.PilotSuiteWorkspaceModel=api;
})(typeof window!=='undefined'?window:null);
