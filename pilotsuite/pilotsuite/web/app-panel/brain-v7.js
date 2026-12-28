import {BrainScene,brainZoneColors} from './brain-scene-v5.js';
/* Native-panel adapter. Read-only workspace projection; no HA/service object. */
// BEGIN SHARED ENTITY GLYPHS
// Canonical presentation-only glyph contract, embedded into Zone and Brain.
// A caller has already selected the exact entity from its own admitted scope.
// No discovery, authorization, state interpretation or control is performed.
const PS_ENTITY_GLYPHS=Object.freeze({
  device:'◇',sensor:'◉',temperature:'🌡︎',humidity:'💧︎',illuminance:'☀',coverage:'◐',
  power:'⚡︎',energy:'▤',carbon_dioxide:'CO₂',presence:'◎',opening:'▯',
  light:'💡︎',switch:'⏻',outlet:'🔌︎',media:'🔊︎',camera:'📷︎',fan:'🌀︎',climate:'🌡︎',vacuum:'🧹︎',cover:'▥',
});
function psEntityGlyph(entity,sample,expectedUnit=null,expectedKind=null){
  if(typeof entity!=='string'||!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(entity))return 'device';
  const domain=entity.split('.')[0],a=sample?.attributes;
  const sensor=domain==='sensor'||domain==='binary_sensor';
  if(sample?.entity_id!==undefined&&sample.entity_id!==entity)return sensor?'sensor':'device';
  if(sensor){
    if(!a||a.restored||a.assumed_state)return 'sensor';
    if(domain==='binary_sensor')return ['motion','occupancy','presence'].includes(a.device_class)?'presence':
      ['door','garage_door','window','opening'].includes(a.device_class)?'opening':'sensor';
    const kind=a.device_class,unit=a.unit_of_measurement;
    if(typeof expectedUnit==='string'&&expectedUnit!==unit)return 'sensor';
    if(expectedKind==='coverage'&&!kind&&unit==='%')return 'coverage';
    if(expectedKind&&kind!==expectedKind)return 'sensor';
    const units={temperature:['°C','°F'],humidity:['%'],illuminance:['lx','lux'],power:['W','kW'],
      energy:['Wh','kWh'],carbon_dioxide:['ppm']};
    return Object.hasOwn(units,kind)&&units[kind].includes(unit)?kind:'sensor';
  }
  if(domain==='switch')return sample?.entity_id===entity&&['on','off'].includes(sample.state)&&
    !a?.restored&&!a?.assumed_state&&a?.device_class==='outlet'?'outlet':'switch';
  return ({light:'light',media_player:'media',camera:'camera',fan:'fan',climate:'climate',vacuum:'vacuum',cover:'cover'})[domain]??'device';
}
function psSetEntityGlyph(node,kind){
  const key=Object.hasOwn(PS_ENTITY_GLYPHS,kind)?kind:'device',symbol=PS_ENTITY_GLYPHS[key];
  if(node.dataset.psEntityGlyph!==key)node.dataset.psEntityGlyph=key;
  if(node.dataset.psGlyphSymbol!==symbol)node.dataset.psGlyphSymbol=symbol;
}
// Observed values only; no inferred position or capability from state/class.
function psCoverReport(row,sample){
  const a=sample?.attributes;
  if(!row||sample?.entity_id!==row.entity||a?.device_class!==row.kind||
    !['blind','curtain','shade','shutter'].includes(row.kind)||a.restored||a.assumed_state||
    !['open','closed','opening','closing'].includes(sample.state))return '';
  const text={open:'Offen',closed:'Geschlossen',opening:'Öffnet',closing:'Schließt'}[sample.state];
  return text+(Number.isInteger(a.current_position)&&a.current_position>=0&&a.current_position<=100?' · '+a.current_position+' %':'');
}
function psCoverRows(rows){
  if(!Array.isArray(rows)||rows.length>32)return [];
  return rows.filter(row=>row&&/^cover\.[a-z0-9_]{1,128}$/.test(row.entity??'')&&typeof row.name==='string'&&
    ['blind','curtain','shade','shutter'].includes(row.kind)&&typeof row.revision==='string'&&/^[a-f0-9]{64}$/.test(row.revision)&&
    rows.filter(other=>other?.entity===row.entity).length===1);
}

// A timeline is admissible only for a currently readable exact unitless
// binary report of the reviewed classes. Labels never infer a person.
function psBinaryHistoryKind(entity,sample,unit){
  const a=sample?.attributes;
  if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(entity??'')||unit!==null||
    sample?.entity_id!==entity||!['on','off'].includes(sample.state)||
    !a||a.restored||a.assumed_state||a.unit_of_measurement!=null||
    !['motion','occupancy','presence'].includes(a.device_class))return null;
  return a.device_class;
}
// Strict bounded projection of the existing manually labelled helper; this
// only identifies the scope and optional current binding, never a grant.
function psManualLighting(raw){
  if(!raw||!/^input_boolean\.[a-z0-9_]{1,128}$/.test(raw.helper??'')||!Array.isArray(raw.targets)||!raw.targets.length||raw.targets.length>128||
    raw.targets.some(id=>typeof id!=='string'||!/^light\.[a-z0-9_]{1,128}$/.test(id))||new Set(raw.targets).size!==raw.targets.length)return null;
  const c=raw.control;
  const control=c&&/^[a-f0-9]{64}$/.test(c.revision??'')&&['on','off'].includes(c.value)&&typeof c.reported==='string'&&c.reported.length<=64&&
    Number.isFinite(Date.parse(c.reported))?{revision:c.revision,value:c.value,reported:c.reported}:null;
  return {helper:raw.helper,targets:[...raw.targets].sort(),control};
}
function psManualValue(mapping,sample){
  return sample?.entity_id===mapping?.helper&&['on','off'].includes(sample.state)&&!sample.attributes?.restored&&!sample.attributes?.assumed_state?sample.state:null;
}
// END SHARED ENTITY GLYPHS

// App-direct cover grouping reuses exact owned stock member IDs. This is
// presentation only: no native revision, class, position or service proof.
function psStockCoverMembers(members,enabled){
  const counts=new Map();
  if(enabled!==true||!Array.isArray(members)||members.length>2048)return new Set();
  for(const row of members){
    const id=Object.getOwnPropertyDescriptor(row??{},'entity')?.value;
    if(typeof id==='string'&&/^cover\.[a-z0-9_]{1,192}$/.test(id))counts.set(id,(counts.get(id)??0)+1);
  }
  return new Set([...counts].filter(([,n])=>n===1).map(([id])=>id));
}
function psStockCoverDetails(id,mode,embedded,scopedConcrete,canEntityDetails){
  return mode==='stock-direct'&&!embedded&&typeof id==='string'&&/^cover\.[a-z0-9_]{1,192}$/.test(id)&&
    scopedConcrete.has(id)&&canEntityDetails?.(id)===true;
}

// Same German normalization as the workspace and the existing zone index.
export function brainSearchKey(value){
  return String(value??'').toLocaleLowerCase('de-DE').normalize('NFD')
    .replace(/\p{M}/gu,'').replaceAll('ß','ss');
}
// The conventional German keyboard transliteration is an additional spelling,
// not an identity rewrite. Keep the existing accent-folded ranking authoritative.
function brainSearchRomanized(value){
  return String(value??'').toLocaleLowerCase('de-DE').normalize('NFC')
    .replaceAll('ä','ae').replaceAll('ö','oe').replaceAll('ü','ue')
    .normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ß','ss');
}
function brainSearchTerms(value){
  return String(value??'').slice(0,96).trim().split(/\s+/).filter(Boolean)
    .map(term=>[...new Set([brainSearchKey(term),brainSearchRomanized(term)])].filter(Boolean))
    .filter(forms=>forms.length);
}
function brainSearchMatches(terms,values){
  const combined=values.flatMap(value=>[brainSearchKey(value),brainSearchRomanized(value)]).join(' ');
  return terms.every(forms=>forms.some(term=>combined.includes(term)));
}
// Pure search over the current confirmed overview and explicitly loaded
// scoped projections. Never scans global HA states, inferred rule targets,
// previous sessions, or requests a new scope.
export function brainSearchCandidates(zones,scopes=[]){
  const validAnchor=value=>typeof value==='string'&&/^binary_sensor\.[a-z0-9_]{1,160}$/.test(value);
  const validEntity=value=>typeof value==='string'&&/^[a-z0-9_]{1,64}\.[a-z0-9_]{1,160}$/.test(value);
  const validDevice=value=>typeof value==='string'&&/^[a-zA-Z0-9_.:-]{1,225}$/.test(value);
  const label=(value,limit=160)=>typeof value==='string'&&value.trim()&&!/[\x00-\x1f\x7f]/.test(value)?value.trim().slice(0,limit):null;
  const bounded=(value,max)=>Array.isArray(value)?value.slice(0,max):[];
  const byZone=new Map(),conflicts=new Set(),entries=new Map(),ambiguous=new Set();
  for(const item of bounded(zones,128)){
    if(!validAnchor(item?.anchor)||!label(item.name))continue;
    const name=label(item.name,320);
    if(byZone.has(item.anchor)&&byZone.get(item.anchor)!==name)conflicts.add(item.anchor);
    else byZone.set(item.anchor,name);
  }
  for(const key of conflicts)byZone.delete(key);
  const add=(zone,kind,id,name)=>{
    const text=label(name,kind==='zone'?320:160),zoneName=byZone.get(zone);
    if(!zoneName||!text)return;
    const key=JSON.stringify([zone,kind,id]),existing=entries.get(key);
    // A conflicting projection must not silently pick a friendly name.
    if(existing&&existing.label!==text)ambiguous.add(key);
    else entries.set(key,{zone,zoneName,kind,id,label:text});
  };
  for(const [zone,name] of byZone)add(zone,'zone',zone,name);
  for(const scope of bounded(scopes,128)){
    const zone=scope?.anchor;if(!byZone.has(zone))continue;
    const ruleIds=new Set();
    for(const row of bounded(scope.rules,256)){
      if(!validEntity(row?.entity)||!row.entity.startsWith('automation.')||!label(row.name))continue;
      ruleIds.add(row.entity);add(zone,'rule',row.entity,row.name);
    }
    const entities=new Map(),conflictingIds=new Set();
    const entity=(id,name)=>{
      if(!validEntity(id)||id===zone||ruleIds.has(id))return;
      const text=label(name)||id;
      if(entities.has(id)&&entities.get(id)!==text)conflictingIds.add(id);
      else entities.set(id,text);
    };
    for(const row of bounded(scope.members,2048))entity(row?.entity,row?.name);
    for(const row of bounded(scope.sensors,512))entity(row?.entity,row?.name);
    for(const row of bounded(scope.devices,128)){
      if(!validDevice(row?.id)||!label(row.name)||!bounded(row.entities,128).some(validEntity))continue;
      add(zone,'device',row.id,row.name);
      for(const id of bounded(row.entities,128)){
        if(!entities.has(id))entity(id,id);
      }
    }
    for(const [ids,domain] of [[scope.players,'media_player.'],[scope.cameras,'camera.']]){
      for(const id of bounded(ids,16))if(validEntity(id)&&id.startsWith(domain)&&!entities.has(id))entity(id,id);
    }
    for(const row of bounded(scope.entityNames,512)){
      // Names may enrich only an exact already scoped ID. They cannot
      // introduce even a camera/player from a wider state snapshot.
      if(row&&entities.has(row.entity)&&entities.get(row.entity)===row.entity)
        entities.set(row.entity,label(row.name)||row.entity);
    }
    for(const [id,name] of entities)if(!conflictingIds.has(id))add(zone,'entity',id,name);
  }
  return [...entries].filter(([key])=>!ambiguous.has(key)).map(([,row])=>row);
}
// Adapt only identity cards already present in the ordinary authorized
// overview. No registry/state scan, no history values, no new query.
// These are search hints; the selected zone must re-confirm membership.
export function brainOverviewSearchCandidates(rows,nameFor=id=>id){
  const limited=Array.isArray(rows)?rows.slice(0,100):[];
  const validAnchor=value=>typeof value==='string'&&/^binary_sensor\.[a-z0-9_]{1,160}$/.test(value);
  const fields={search_lights:'light.',search_outlets:'switch.',search_scenes:'scene.',
    search_thermostats:'climate.',search_vacuums:'vacuum.',search_history:'sensor.'};
  const scopes=[];
  for(const row of limited){
    if(!validAnchor(row?.anchor))continue;
    const members=[];
    for(const [field,domain,limit] of [['players','media_player.',16],['windows','binary_sensor.',32]]){
      if(!Array.isArray(row[field]))continue;
      for(const id of row[field].slice(0,limit)){
        if(typeof id==='string'&&id.startsWith(domain)&&/^[a-z0-9_]+\.[a-z0-9_]{1,160}$/.test(id))
          members.push({entity:id,name:nameFor(id)||id});
      }
    }
    for(const [field,domain] of Object.entries(fields)){
      if(!Array.isArray(row[field]))continue;
      for(const card of row[field].slice(0,64)){
        if(typeof card?.entity==='string'&&card.entity.startsWith(domain)&&
          /^[a-z0-9_]+\.[a-z0-9_]{1,160}$/.test(card.entity)&&typeof card.name==='string'&&card.name.trim())
          members.push({entity:card.entity,name:card.name});
      }
    }
    scopes.push({anchor:row.anchor,members});
  }
  return brainSearchCandidates(limited,scopes);
}
// Stock mode already loaded and validated direct-label inventory. This
// pure adapter may be used there without a second registry read. It never
// interprets an unconfirmed/denied/stale inventory as search evidence.
export function brainStockSearchCandidates(inventory){
  if(inventory?.status!=='current'||!Array.isArray(inventory.zones)||inventory.zones.length>128||
    inventory.zones.some(row=>!Array.isArray(row?.members))||
    inventory.zones.reduce((total,row)=>total+row.members.length,0)>2048)return [];
  const zones=inventory.zones.map(row=>({anchor:row?.id,name:row?.name}));
  const scopes=inventory.zones.map(row=>({anchor:row?.id,members:Array.isArray(row?.members)?
    row.members.map(member=>({entity:member?.id,name:member?.name})):[]}));
  return brainSearchCandidates(zones,scopes);
}
export function resolveBrainSearch(candidates,query){
  const text=typeof query==='string'?brainSearchKey(query.slice(0,96)).trim():'';
  const terms=text.split(/\s+/).filter(Boolean),forms=brainSearchTerms(query);
  if(!terms.length)return {total:0,items:[]};
  const collator=new Intl.Collator('de-DE',{sensitivity:'base',numeric:true});
  const byByte=(a,b)=>a<b?-1:a>b?1:0;
  const matches=[];
  for(const row of Array.isArray(candidates)?candidates:[]){
    if(!row||!['zone','device','entity','rule'].includes(row.kind)||
      ![row.zone,row.zoneName,row.id,row.label].every(value=>typeof value==='string'))continue;
    const name=brainSearchKey(row.label),zone=brainSearchKey(row.zoneName),id=brainSearchKey(row.id);
    const words=id.replace(/[_.:-]/g,' '),combined=[name,id,words,zone].join(' ');
    const primary=terms.every(term=>combined.includes(term));
    if(!primary&&!brainSearchMatches(forms,[row.label,row.id,row.id.replace(/[_.:-]/g,' '),row.zoneName]))continue;
    // Exact IDs and labels win; no arbitrary winner for equally named
    // entities or shared-device memberships. Return zone context explicitly.
    const rank=primary?(id===text?0:name===text?1:name.startsWith(text)?2:id.startsWith(text)?3:
      terms.every(term=>name.includes(term)||words.includes(term))?4:5):6;
    matches.push({row,rank});
  }
  matches.sort((a,b)=>a.rank-b.rank||collator.compare(a.row.label,b.row.label)||
    collator.compare(a.row.zoneName,b.row.zoneName)||byByte(a.row.zone,b.row.zone)||
    byByte(a.row.kind,b.row.kind)||byByte(a.row.id,b.row.id));
  return {total:matches.length,items:matches.slice(0,32).map(({row})=>({...row}))};
}
// Scenes in the overview/index are provisional hints. The current authorized
// workspace must supply exactly one usable original scene identity; neither
// a device group nor a duplicate dashboard view is evidence for its card.
export function brainScopedSceneRows(rows){
  if(!Array.isArray(rows)||rows.length>128)return [];
  const counts=new Map();
  for(const row of rows)counts.set(row?.entity,(counts.get(row?.entity)??0)+1);
  return rows.filter(row=>/^scene\.[a-z0-9_]{1,128}$/.test(row?.entity??'')&&counts.get(row.entity)===1&&
    typeof row.name==='string'&&row.name.trim()&&row.name.length<=160&&
    typeof row.revision==='string'&&row.revision.length>0&&row.revision.length<=256&&
    (row.from_dashboard!==true||typeof row.view==='string'&&/^[a-z0-9][a-z0-9_-]{0,95}$/.test(row.view)));
}
// An already admitted typed row without device grouping remains a passive
// inventory entry. This projection never supplies original/control scope.
export function brainStandaloneInventory({scenes,thermostats,vacuums}={},grouping){
  // Same bounded grouping contract as the existing device-identity
  // restriction. The display never widens the protected grouping roster.
  const limit=768;
  if(!Array.isArray(grouping?.standalone)||grouping.standalone.length>limit||
    grouping.standalone.some(id=>typeof id!=='string')||
    !Array.isArray(grouping?.devices)||grouping.devices.length>limit||
    grouping.devices.some(row=>typeof row?.id!=='string'||!Array.isArray(row?.entities)||
      row.entities.length>limit||row.entities.some(id=>typeof id!=='string'))||
    grouping.devices.reduce((total,row)=>total+row.entities.length,grouping.standalone.length)>limit)return new Map();
  const occurrences=new Map();
  for(const id of grouping.standalone)occurrences.set(id,(occurrences.get(id)??0)+1);
  for(const row of grouping.devices)for(const id of row.entities)
    occurrences.set(id,(occurrences.get(id)??0)+1);
  const standalone=new Set(grouping.standalone);
  const eligible=id=>standalone.has(id)&&occurrences.get(id)===1;
  const displayed=new Map(brainScopedSceneRows(scenes).filter(row=>
    ['entity','name','revision','targets'].every(key=>Object.hasOwn(row,key))&&
    (Object.keys(row).length===4||Object.keys(row).length===5&&Object.hasOwn(row,'aftercheck_watch_supported')&&row.aftercheck_watch_supported===true)&&
    typeof row.entity==='string'&&/^[a-f0-9]{64}$/.test(row.revision)&&
    Number.isSafeInteger(row.targets)&&row.targets>=1&&row.targets<=32&&eligible(row.entity))
    .map(row=>[row.entity,row.name]));
  const typed=(rows,pattern,keys,valid)=>{
    // The existing workspace returns at most 32 entries in either slice.
    if(!Array.isArray(rows)||rows.length>32)return;
    const counts=new Map();
    for(const row of rows)counts.set(row?.entity,(counts.get(row?.entity)??0)+1);
    for(const row of rows){
      if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==keys.length||
        !keys.every(key=>Object.hasOwn(row,key))||typeof row.entity!=='string'||!pattern.test(row.entity)||
        counts.get(row.entity)!==1||!eligible(row.entity)||typeof row.name!=='string'||!row.name.trim()||row.name.length>160||
        typeof row.revision!=='string'||!/^[a-f0-9]{64}$/.test(row.revision)||!valid(row))continue;
      displayed.set(row.entity,row.name);
    }
  };
  typed(thermostats,/^climate\.[a-z0-9_]{1,128}$/,['entity','name','revision'],()=>true);
  // State and action descriptors confirm the existing typed vacuum row;
  // neither is retained or used as an action grant by this projection.
  typed(vacuums,/^vacuum\.[a-z0-9_]{1,128}$/,['entity','name','state','revision','actions'],row=>
    ['docked','idle','cleaning','paused','returning','error'].includes(row.state)&&
    Array.isArray(row.actions)&&row.actions.length<=3&&new Set(row.actions).size===row.actions.length&&
    row.actions.every(action=>['start','pause','return_to_base'].includes(action)));
  return displayed;
}
export function brainStandaloneSceneInventory(rows,grouping){
  return brainStandaloneInventory({scenes:rows},grouping);
}
export function brainDeviceControlRows(device, members){
  const ids=new Set(device?.entities??[]);
  // Same compact-device order as the Zone for the admitted light/switch
  // subset: lights first, then exact entity IDs (not translated names).
  // The ordinary zone browsing order and selected-device cap stay separate.
  return members.filter(row=>ids.has(row.entity)&&/^(?:light|switch)\.[a-z0-9_]+$/.test(row.entity))
    .sort((a,b)=>Number(b.entity.startsWith('light.'))-Number(a.entity.startsWith('light.'))||
      (a.entity<b.entity?-1:a.entity>b.entity?1:0));
}
function brainLightReport(row,dimmable){
  const attributes=row?.attributes,brightness=attributes?.brightness;
  const state=!attributes?.restored&&!attributes?.assumed_state&&['on','off'].includes(row?.state)?row.state:null;
  const dim=dimmable&&state==='on'&&Number.isFinite(brightness)&&brightness>=0&&brightness<=255?
    ' · '+Math.round(brightness*100/255)+' %':'';
  return {state,text:state?(state==='on'?'Ein':'Aus')+dim:''};
}
// Associations are configured only; scoped IDs come from the current device projection.
export function brainDeviceRuleRelations(rules, entities){
  const owned=new Set(entities),result=[];
  const conditions=(rows,depth=0)=>{
    if(!Array.isArray(rows)||depth>6)return [];
    return rows.slice(0,32).flatMap(row=>{
      if(!row||row.kind==='disabled')return [];
      const direct=['state','numeric_state'].includes(row.kind)&&Array.isArray(row.entities)
        ?row.entities.slice(0,128).filter(id=>owned.has(id)).map(id=>({id,role:'condition'})):[];
      // The backend only projects literal readable entity IDs in numeric bounds.
      const bounds=row.kind==='numeric_state'?[row.above,row.below].filter(id=>typeof id==='string'&&
        /^(?:binary_sensor|sensor|input_boolean|input_number|input_select|timer)\.[a-z0-9_]{1,128}$/.test(id)&&owned.has(id))
        .map(id=>({id,role:'threshold'})):[];
      return [...direct,...bounds,...conditions(row.children,depth+1)];
    });
  };
  for(const rule of rules){
    const sources=(Array.isArray(rule?.sources)?rule.sources:[]).filter(row=>owned.has(row?.entity)).map(row=>row.entity),
      targets=(Array.isArray(rule?.targets)?rule.targets:[]).filter(id=>owned.has(id)),
      guards=(Array.isArray(rule?.conditions)?rule.conditions:[]).slice(0,16).flatMap(group=>conditions(group?.items));
    if(sources.length||targets.length||guards.length)result.push({rule,sources:[...new Set(sources)],targets:[...new Set(targets)],
      conditions:[...new Set(guards.filter(row=>row.role==='condition').map(row=>row.id))],
      thresholds:[...new Set(guards.filter(row=>row.role==='threshold').map(row=>row.id))]});
  }
  return result;
}
// Pure, read-only coverage over the selected zone's already admitted IDs
// and currently loaded topology. No membership hints, global lookup, state,
// device-group aliases, or action authority enter this projection.
const BRAIN_COVERAGE_GROUPS=[
  ['sensors','Sensoren'],['lights','Leuchten und Schalter'],['helpers','Helfer'],
  ['automations','Automationen'],['media','Medien'],['climate','Klima'],
  ['ventilation','Lüftung'],['cleaning','Reinigung'],['cameras','Kameras'],
  ['covers','Beschattung'],['scenes','Szenen'],['services','Dienste und Skripte'],
  ['other','Weitere Entitäten'],
];
const BRAIN_COVERAGE_SCHEMA='pilotsuite/dense-brain-coverage/1';
const BRAIN_COVERAGE_PRIMARY=24,BRAIN_COVERAGE_CONTEXT=16,BRAIN_COVERAGE_LINK_PAGE=128;
const BRAIN_COVERAGE_ENTITIES=1024,BRAIN_COVERAGE_RULES=64;
const BRAIN_COVERAGE_MAX_LINKS=2*BRAIN_COVERAGE_ENTITIES*BRAIN_COVERAGE_RULES;
const coverageEntity=id=>typeof id==='string'&&/^[a-z0-9_]{1,64}\.[a-z0-9_]{1,248}$/.test(id);
const coverageRule=id=>typeof id==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(id);
// Keep the existing sensor and target vocabularies; a literal state
// participant may additionally be a supported device in a configured graph.
// Mere admission never makes a device a source/target.
const coverageSourceId=id=>typeof id==='string'&&/^(?:binary_sensor|sensor|input_boolean|input_number|input_select|timer)\.[a-z0-9_]{1,128}$/.test(id);
const coverageTargetId=id=>typeof id==='string'&&/^(?:light|switch|climate|media_player|fan|vacuum|scene|cover|humidifier|lock|script)\.[a-z0-9_]{1,128}$/.test(id);
const coverageTriggerSourceId=(kind,id)=>kind==='state'?(coverageSourceId(id)||coverageTargetId(id)):kind==='numeric_state'&&coverageSourceId(id);
const coverageTimerId=id=>typeof id==='string'&&/^timer\.[a-z0-9_]{1,128}$/.test(id);
const coverageVirtual=new Set(['time','time_pattern','sun','event','device','template','webhook','calendar','tag','zone','homeassistant']);
// Weak identity only: the page consumer accepts an immutable projection this
// module just issued, not a shallow clone or a fabricated valid-looking edge.
// No retained data, cross-scope cache, or authorization grant.
const issuedDenseCoverage=new WeakSet();
const coverageGroup=id=>/^(sensor|binary_sensor)\./.test(id)?'sensors':
  /^(light|switch)\./.test(id)?'lights':/^input_|^timer\.|^counter\.|^schedule\./.test(id)?'helpers':
  /^automation\./.test(id)?'automations':/^(media_player|remote)\./.test(id)?'media':
  /^(climate|humidifier)\./.test(id)?'climate':/^fan\./.test(id)?'ventilation':
  /^vacuum\./.test(id)?'cleaning':/^camera\./.test(id)?'cameras':
  /^cover\./.test(id)?'covers':/^scene\./.test(id)?'scenes':/^script\./.test(id)?'services':'other';
const coverageCompare=(a,b)=>a<b?-1:a>b?1:0;
// Validate the backend's bounded relation shape before calling its existing
// recursive relation helper. This is a size/type guard, not a second topology
// interpreter; unknown or malformed topology stays explicitly incomplete.
function boundedCoverageRelations(rule){
  const list=(value,max)=>Array.isArray(value)&&value.length<=max;
  const has=(row,key)=>Object.hasOwn(row,key);
  if(typeof rule.incomplete!=='boolean'||has(rule,'conditions_incomplete')&&typeof rule.conditions_incomplete!=='boolean'||
    !list(rule.sources,64)||!list(rule.targets,64))return false;
  const timers=rule.timer_targets===undefined?[]:rule.timer_targets;
  if(!list(timers,64)||timers.some(id=>!coverageTimerId(id)||!rule.targets.includes(id))||new Set(timers).size!==timers.length||
    rule.targets.some(id=>!coverageTargetId(id)&&!(coverageTimerId(id)&&timers.includes(id))))return false;
  for(const row of rule.sources){
    if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.kind!=='string')return false;
    if(['state','numeric_state'].includes(row.kind)){if(!coverageTriggerSourceId(row.kind,row.entity))return false;}
    else if(!coverageVirtual.has(row.kind)||has(row,'entity'))return false;
  }
  return boundedCoverageConditions(rule);
}
// Both compact complete-map and grouped dense-map reuse this exact recursive
// shape guard before projecting condition subjects and literal thresholds.
function boundedCoverageConditions(rule){
  const list=(value,max)=>Array.isArray(value)&&value.length<=max;
  const has=(row,key)=>Object.hasOwn(row,key);
  if(has(rule,'conditions_incomplete')&&typeof rule.conditions_incomplete!=='boolean')return false;
  if(rule.conditions===undefined)return true;
  if(!list(rule.conditions,16)||!rule.conditions.length)return false;
  // Conditions are server JSON records; inherited/hidden/accessor fields
  // are not literal projected evidence and never reach the relation helper.
  const plain=row=>!!row&&typeof row==='object'&&!Array.isArray(row)&&
    (Object.getPrototypeOf(row)===Object.prototype||Object.getPrototypeOf(row)===null);
  const ownData=(row,key)=>{const entry=Object.getOwnPropertyDescriptor(row,key);return !!entry&&entry.enumerable===true&&has(entry,'value');};
  const keys=(row,allowed)=>Reflect.ownKeys(row).every(key=>typeof key==='string'&&allowed.includes(key)&&ownData(row,key));
  const stack=[],scopes=new Set();let budget=64;
  for(const group of rule.conditions){
    if(!plain(group)||!keys(group,['scope','items'])||
      !has(group,'scope')||!has(group,'items')||typeof group.scope!=='string'||
      group.scope.length>256||!(group.scope==='global'||/^action\/\d{1,3}(?:\/[a-z_0-9]+)*$/.test(group.scope))||
      scopes.has(group.scope)||!list(group.items,32)||!group.items.length)return false;
    scopes.add(group.scope);
    for(const row of group.items)stack.push([row,0]);
  }
  const bound=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e12||coverageSourceId(value);
  const knownStates=new Set(['on','off','home','not_home','active','idle','paused']);
  while(stack.length){
    const [row,depth]=stack.pop();
    if(--budget<0||depth>6||!plain(row)||!ownData(row,'kind')||typeof row.kind!=='string')return false;
    // Disabled conditions are not evaluated. Ignore even an unexpected
    // disabled subtree rather than turning a child into a live/config edge.
    if(row.kind==='disabled')continue;
    if(['entities','above','below','children','state'].some(key=>key in row&&!has(row,key)))return false;
    if(['and','or','not'].includes(row.kind)){
      if(!keys(row,['kind','children'])||!has(row,'children')||!list(row.children,32))return false;
      for(const child of row.children)stack.push([child,depth+1]);
      continue;
    }
    if(['state','numeric_state'].includes(row.kind)){
      // The backend deliberately returns ONLY {kind} when any comparison
      // subject is missing/private. A threshold without its admitted subject
      // list is not a relation, even with conditions_incomplete:true.
      const allowed=row.kind==='numeric_state'?['kind','entities','above','below']:['kind','entities','state'];
      if(!keys(row,allowed))return false;
      if(!has(row,'entities')){
        if(rule.conditions_incomplete!==true||!keys(row,['kind']))return false;
        continue;
      }
      if(!list(row.entities,32)||!row.entities.length||new Set(row.entities).size!==row.entities.length)return false;
      for(const id of row.entities)if(!coverageSourceId(id))return false;
      if(row.kind==='numeric_state'){
        if(has(row,'above')&&!bound(row.above)||has(row,'below')&&!bound(row.below)||
          !has(row,'above')&&!has(row,'below')&&rule.conditions_incomplete!==true)return false;
      }else if((has(row,'state')?!knownStates.has(row.state):rule.conditions_incomplete!==true))return false;
    }else if(!['time','sun','zone','device','template','trigger','other'].includes(row.kind)||
      !keys(row,['kind'])||rule.conditions_incomplete!==true)return false;
  }
  return true;
}
export function brainDenseCoverageProjection({anchor,entities,rules,coverage={}}={}){
  if(typeof anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(anchor)||
    !(entities instanceof Set||Array.isArray(entities))||
    (entities instanceof Set?entities.size:entities.length)>BRAIN_COVERAGE_ENTITIES*2)return null;
  const admitted=new Set();
  for(const id of entities){if(!coverageEntity(id))return null;admitted.add(id);}
  if(admitted.size>BRAIN_COVERAGE_ENTITIES)return null;
  const available=coverage?.topologyUnavailable===false&&Array.isArray(rules)&&rules.length<=BRAIN_COVERAGE_RULES;
  const knownRules=new Map(),counts=new Map();let rulePartial=false,linkPartial=false;
  if(available){
    for(const row of rules){
      if(!row||typeof row!=='object'||Array.isArray(row)||!coverageRule(row.entity)){rulePartial=true;continue;}
      counts.set(row.entity,(counts.get(row.entity)??0)+1);
    }
    for(const row of rules){
      if(!row||typeof row!=='object'||Array.isArray(row)||counts.get(row.entity)!==1){rulePartial=true;continue;}
      knownRules.set(row.entity,row);
    }
  }
  const exact=new Set([...admitted,...knownRules.keys()]);
  const groups=BRAIN_COVERAGE_GROUPS.map(([key,label])=>({key,label,ids:[]}));
  const byGroup=new Map(groups.map(group=>[group.key,group]));
  for(const id of [...exact].sort(coverageCompare))byGroup.get(coverageGroup(id)).ids.push(id);
  for(const group of groups){group.count=group.ids.length;group.pages=Math.ceil(group.count/BRAIN_COVERAGE_PRIMARY);
    Object.freeze(group.ids);Object.freeze(group);}
  // Rules are exact loaded originals, not eligible endpoints solely because
  // a rule payload mentions them. Only the already admitted entity IDs may
  // be relation endpoints; automation IDs are represented separately.
  const endpointIds=new Set([...admitted].filter(id=>!id.startsWith('automation.')));
  const relationRules=[];
  for(const rule of knownRules.values()){
    if(!boundedCoverageRelations(rule)){linkPartial=true;continue;}
    if(rule.incomplete!==false||rule.conditions_incomplete===true)linkPartial=true;
    relationRules.push(rule);
  }
  const pairs=new Map(),roles=['trigger','condition','threshold','target'];
  const pair=(from,to,role)=>{
    if(from===to)return;
    const key=from+'\u0000'+to;
    let row=pairs.get(key);
    if(!row){row={from,to,roles:new Set()};pairs.set(key,row);}
    row.roles.add(role);
  };
  for(const row of brainDeviceRuleRelations(relationRules,endpointIds)){
    const id=row.rule.entity;
    for(const from of row.sources)pair(from,id,'trigger');
    for(const from of row.conditions)pair(from,id,'condition');
    for(const from of row.thresholds)pair(from,id,'threshold');
    for(const to of row.targets)pair(id,to,'target');
  }
  const links=[...pairs.values()].sort((a,b)=>coverageCompare(a.from,b.from)||coverageCompare(a.to,b.to))
    .map(row=>Object.freeze({from:row.from,to:row.to,roles:Object.freeze(roles.filter(role=>row.roles.has(role)))}));
  const projection=Object.freeze({schema:BRAIN_COVERAGE_SCHEMA,anchor,groups:Object.freeze(groups),links:Object.freeze(links),knownEntityCount:exact.size,
    loadedRuleIds:Object.freeze([...knownRules.keys()].sort(coverageCompare)),knownLoadedRuleCount:knownRules.size,knownLinkCount:links.length,
    coverage:Object.freeze({basis:'confirmed_loaded_zone_scope',entities:'loaded_known_subset',
      sensors:coverage?.sensorsIncomplete===false?'loaded':'partial_or_unknown',
      deviceScope:coverage?.deviceScopeIncomplete===false?'loaded':'partial_or_unknown',
      topology:!available?'unavailable':rulePartial||linkPartial?'partial':'loaded',
      links:!available?'unavailable':rulePartial||linkPartial?'partial_literal_local':'literal_local_only',
      unknownEntityCount:null,unknownLinkCount:null})});
  issuedDenseCoverage.add(projection);return projection;
}
// A primary group page contains each exact ID once in that group's primary
// roster. Incident edges are greedily packed in deterministic relation pages
// with at most 16 exact context endpoints and 128 real directed links. A
// context node may recur on relation pages, never counted as a new entity.
export function brainDenseCoveragePage(projection,groupKey,page=0,relationPage=0){
  if(!issuedDenseCoverage.has(projection)||projection?.schema!==BRAIN_COVERAGE_SCHEMA||!Array.isArray(projection.groups)||projection.groups.length!==BRAIN_COVERAGE_GROUPS.length||
    !Array.isArray(projection.links)||projection.links.length>BRAIN_COVERAGE_MAX_LINKS||projection.knownLinkCount!==projection.links.length||
    !Number.isSafeInteger(page)||page<0||
    !Number.isSafeInteger(relationPage)||relationPage<0)return null;
  const exact=new Set();let group=null;
  for(const [index,row] of projection.groups.entries()){
    if(row?.key!==BRAIN_COVERAGE_GROUPS[index][0]||!Array.isArray(row.ids)||row.ids.length!==row.count||
      row.pages!==Math.ceil(row.count/BRAIN_COVERAGE_PRIMARY)||row.ids.length>BRAIN_COVERAGE_ENTITIES+BRAIN_COVERAGE_RULES)return null;
    for(const id of row.ids){
      if(!coverageEntity(id)||coverageGroup(id)!==row.key||exact.has(id))return null;
      exact.add(id);
    }
    if(row.key===groupKey)group=row;
  }
  if(exact.size!==projection.knownEntityCount||exact.size>BRAIN_COVERAGE_ENTITIES+BRAIN_COVERAGE_RULES||!group||page>=group.pages)return null;
  const primaryIds=group.ids.slice(page*BRAIN_COVERAGE_PRIMARY,(page+1)*BRAIN_COVERAGE_PRIMARY);
  if(!primaryIds.length)return null;
  const primary=new Set(primaryIds),incident=[];
  for(const link of projection.links){
    if(!link||link.from===link.to||!exact.has(link.from)||!exact.has(link.to))return null;
    const from=primary.has(link.from),to=primary.has(link.to);
    if(from||to)incident.push({link,other:from&&to?null:from?link.to:link.from});
  }
  // Keep the same related endpoint together. Sorting only the incident
  // subset avoids needless repeated context pages in many-to-many graphs.
  incident.sort((a,b)=>coverageCompare(a.other??'',b.other??'')||
    coverageCompare(a.link.from,b.link.from)||coverageCompare(a.link.to,b.link.to));
  let pages=0,chosen=null,context=new Set(),edges=[];
  const flush=()=>{
    if(pages===relationPage)chosen={contextIds:[...context].sort(coverageCompare),links:edges};
    pages++;context=new Set();edges=[];
  };
  for(const {link,other} of incident){
    if(edges.length>=BRAIN_COVERAGE_LINK_PAGE||
      other!==null&&!context.has(other)&&context.size>=BRAIN_COVERAGE_CONTEXT)flush();
    if(other!==null)context.add(other);
    edges.push(link);
  }
  if(edges.length||!pages)flush();
  if(!chosen)return null;
  return {anchor:projection.anchor,groupKey,page,pageCount:group.pages,relationPage,relationPageCount:pages,
    primaryIds,contextIds:chosen.contextIds,links:chosen.links,
    knownIncidentLinkCount:incident.length,knownOffPageIncidentLinkCount:incident.length-chosen.links.length};
}
// The separate backend contract contains only a confirmed passive snapshot.
export function brainPassiveTimerSnapshot(value,anchor,concrete){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||
     value.schema!=='pilotsuite/passive-original-timers/1'||value.anchor!==anchor||
     !/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||
     typeof value.truncated!=='boolean'||!Array.isArray(value.items)||value.items.length>32||
     value.truncated&&value.items.length!==32)return null;
  const seen=new Set(),items=[];
  for(const row of value.items){
    if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==3||
       !/^timer\.[a-z0-9_]{1,128}$/.test(row.entity??'')||seen.has(row.entity)||concrete.has(row.entity)||
       typeof row.name!=='string'||!row.name.trim()||row.name.length>128||/[\x00-\x1f\x7f]/.test(row.name)||
       !['idle','active','paused'].includes(row.state))return null;
    seen.add(row.entity);items.push({entity:row.entity,name:row.name,state:row.state});
  }
  return {anchor,items,truncated:value.truncated};
}
const TIMER_IDENTITY_KEYS=['anchor','entity','registry_id','owner_registry_id','area_id','label_id'];
function passiveTimerIdentity(row,anchor){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).length!==TIMER_IDENTITY_KEYS.length||
     row.anchor!==anchor||!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||
     !/^timer\.[a-z0-9_]{1,128}$/.test(row.entity??'')||
     !/^[0-9a-f]{32}$/.test(row.registry_id??'')||
     !/^[0-9a-f]{32}$/.test(row.owner_registry_id??'')||row.registry_id===row.owner_registry_id||
     !/^[a-zA-Z0-9_-]{1,128}$/.test(row.area_id??'')||!/^[a-z0-9_]{1,128}$/.test(row.label_id??'')||
     TIMER_IDENTITY_KEYS.some(key=>!Object.hasOwn(row,key)||typeof row[key]!=='string'))return null;
  return Object.fromEntries(TIMER_IDENTITY_KEYS.map(key=>[key,row[key]]));
}
export function brainPassiveTimerIdentities(value,snapshot){
  if(!snapshot||!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==4||
     value.schema!=='pilotsuite/passive-timer-identities/1'||value.anchor!==snapshot.anchor||
     value.truncated!==snapshot.truncated||!Array.isArray(value.items)||value.items.length!==snapshot.items.length)return null;
  const rows=new Map(),registry=new Set(),allowed=new Set(snapshot.items.map(row=>row.entity));let owner=null;
  for(const raw of value.items){
    const row=passiveTimerIdentity(raw,snapshot.anchor);
    if(!row||!allowed.has(row.entity)||rows.has(row.entity)||registry.has(row.registry_id))return null;
    const common=JSON.stringify([row.owner_registry_id,row.area_id,row.label_id]);
    if(owner!==null&&owner!==common)return null;owner=common;
    rows.set(row.entity,row);registry.add(row.registry_id);
  }
  return rows;
}
function exactPassiveTimerIdentity(raw,anchor,entity,identities){
  const current=passiveTimerIdentity(raw,anchor),initial=identities?.get(entity);
  return current&&initial&&current.entity===entity&&TIMER_IDENTITY_KEYS.every(key=>current[key]===initial[key])?current:null;
}
function brainStrictPathState(sample,entity,state){
  const attrs=sample?.attributes;
  return sample?.entity_id===entity&&sample.state===state&&!!attrs&&typeof attrs==='object'&&!Array.isArray(attrs)&&
    !['restored','assumed_state'].some(key=>Object.hasOwn(attrs,key)&&attrs[key]!==false);
}
function brainPathInstant(value){
  const match=typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
  if(!match)return null;
  const at=Date.parse(value);
  if(!Number.isFinite(at)||new Date(at).toISOString().slice(0,19)!==match[1])return null;
  const fraction=match[2]??'',precision=value.endsWith('Z')&&fraction.length<=3?3:6;
  return {stamp:match[1]+'.'+fraction.padEnd(6,'0'),precision};
}
function brainActiveRuleInterval(sample,entity){
  if(!brainStrictPathState(sample,entity,'on'))return null;
  const at=brainPathInstant(sample.last_changed),attrs=sample.attributes;
  // The selected borrowed proof intentionally carries no native editor ID.
  // When the stock State supplies one, its change also withdraws the path.
  const id=Object.hasOwn(attrs,'id')?attrs.id:null;
  if(!at||Object.hasOwn(attrs,'id')&&(typeof id!=='string'||!id||id.length>128))return null;
  return {at,key:JSON.stringify([at.stamp,id])};
}
function sameBrainActiveRuleInterval(prior,sample,entity){
  const current=brainActiveRuleInterval(sample,entity);
  return !!prior&&!!current&&prior.key===current.key;
}
function brainRuleIntervalPredatesTimer(interval,reported){
  const timerAt=brainPathInstant(reported);
  if(!interval||!timerAt)return false;
  // Equal at the stream's available precision is not proof of ordering.
  // A held earlier receipt cannot reappear in a newly enabled interval.
  const precision=Math.min(interval.at.precision,timerAt.precision),size=20+precision;
  return interval.at.stamp.slice(0,size)<timerAt.stamp.slice(0,size);
}
function brainCurrentTimerWitness(sample,entity,state,reported,context){
  if(!brainStrictPathState(sample,entity,state)||typeof context!=='string'||!context||sample.context?.id!==context)return false;
  // Same stock HA precision contract as the selected-zone adapter: exact
  // context is mandatory before comparing the actual stream precision.
  const stamp=value=>typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
  const a=stamp(sample.last_updated),b=stamp(reported);
  if(!a||!b||a[1]!==b[1]||!Number.isFinite(Date.parse(sample.last_updated))||!Number.isFinite(Date.parse(reported)))return false;
  const precision=(a[2]?.length??0)>3?6:3;
  return (a[2]??'').padEnd(6,'0').slice(0,precision)===(b[2]??'').padEnd(6,'0').slice(0,precision);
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
function brainMetricValid(raw,unit){
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))return false;
  const n=Number(raw);
  return Number.isFinite(n)&&!(unit==='lx'&&n<0)&&!(n===0&&/[1-9]/.test(raw.split(/[eE]/,1)[0]));
}
export function brainDeviceReadingRows(device, states){
  const values=[];
  for(const id of device?.entities??[]){
    if(!/^sensor\.[a-z0-9_]+$/.test(id))continue;
    const row=states?.[id], a=row?.attributes, kind=a?.device_class, unit=a?.unit_of_measurement;
    if(!Object.hasOwn(deviceMetricKinds,kind)||a?.restored||a?.assumed_state||
       typeof row.state!=='string'||!brainMetricValid(row.state.trim(),unit)||
       typeof unit!=='string'||!unit.trim()||unit.length>12)continue;
    values.push({id,kind,label:deviceMetricKinds[kind],value:Number(row.state),unit});
  }
  return values.sort((a,b)=>Object.keys(deviceMetricKinds).indexOf(a.kind)-Object.keys(deviceMetricKinds).indexOf(b.kind)||a.id.localeCompare(b.id));
}
// Reads only the already projected exact native device group. No matching
// on names, unit-only inference, combining channels, or extra HA requests.
function brainEnergyMemberIds(members){return new Set(members.map(row=>row.entity));}
// The existing selected-zone sensor receipt may disclose a registry/State
// contradiction. It only vetoes an exact device member; it never supplies a
// value, class, device membership or positive reading authority.
function brainEnergySensorEvidence(sensors){
  const evidence=new Map();
  for(const row of Array.isArray(sensors)?sensors:[]){
    if(typeof row?.entity!=='string'||!/^sensor\.[a-z0-9_]+$/.test(row.entity))continue;
    evidence.set(row.entity,evidence.has(row.entity)?null:row);
  }
  return evidence;
}
export function brainDeviceEnergyRows(device, states, members, sensors=[]){
  return brainDeviceEnergyRowsFromMembers(device,states,brainEnergyMemberIds(members),brainEnergySensorEvidence(sensors));
}
function brainDeviceEnergyRowsFromMembers(device,states,memberIds,sensorEvidence){
  const entities=[...new Set(device?.entities??[])];
  const relevant=entities.some(id=>memberIds.has(id)&&
    (id.startsWith('light.')||(/^switch\.[a-z0-9_]+$/.test(id)&&
      states?.[id]?.entity_id===id&&states[id].attributes?.device_class==='outlet'&&
      !states[id].attributes?.restored&&!states[id].attributes?.assumed_state)));
  if(!relevant)return [];
  const readings=[];
  for(const id of entities){
    if(!/^sensor\.[a-z0-9_]+$/.test(id))continue;
    const row=states?.[id],a=row?.attributes,kind=a?.device_class,unit=a?.unit_of_measurement;
    if(row?.entity_id!==id||a?.restored||a?.assumed_state||typeof row.state!=='string'||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.state.trim())||!Number.isFinite(Number(row.state)))continue;
    const power=kind==='power'&&['W','kW'].includes(unit)&&
      (a.state_class===undefined||a.state_class===null||a.state_class==='measurement');
    const energy=kind==='energy'&&['Wh','kWh'].includes(unit)&&['total','total_increasing'].includes(a?.state_class);
    if(!power&&!energy||Number(row.state)<0&&!(power&&a.state_class==='measurement'))continue;
    if(sensorEvidence.has(id)){
      const receipt=sensorEvidence.get(id),dimensions=receipt?.energy_candidate_dimensions;
      if(!receipt||receipt.energy_candidate_conflict===true||
        (dimensions!=null&&(!Array.isArray(dimensions)||dimensions.length!==1||dimensions[0]!==kind))||
        (receipt.device_class!=null&&receipt.device_class!==''&&receipt.device_class!==kind)||
        (receipt.unit!=null&&receipt.unit!==''&&!(power?['W','kW']:['Wh','kWh']).includes(receipt.unit)))continue;
    }
    const label=power?(a.state_class==='measurement'?'Aktuelle Leistung':'Leistungswert gemeldet · Messsemantik nicht bestätigt'):'Energiezähler (kumuliert)';
    readings.push({id,kind,label,value:Number(row.state),unit});
  }
  return readings.sort((a,b)=>Number(b.kind==='power')-Number(a.kind==='power')||a.id.localeCompare(b.id));
}
// A read-only inline comparison is offered only for one unambiguous supported
// rule step and its original helper. Other configured bindings stay in the editor.
export function brainRuleDetailBinding(rule,parameters){
  if(!/^automation\.[a-z0-9_]{1,128}$/.test(rule?.entity??'')||!Array.isArray(rule?.steps)||!Array.isArray(parameters)||parameters.length>32)return null;
  const supported=['action/0/choose/0/sequence/0','action/1/then/0'];
  const options=[];
  for(const path of supported){
    const steps=rule.steps.filter(step=>step?.path===path);
    if(steps.length!==1)continue;
    const rows=parameters.filter(row=>row?.rule===rule.entity&&row.kind==='afterrun_minutes'&&
      Array.isArray(row.step_paths)&&row.step_paths.includes(path));
    if(rows.length!==1)continue;
    const row=rows[0];
    if(!/^input_number\.[a-z0-9_]{1,128}$/.test(row.entity??'')||!Number.isSafeInteger(row.minutes)||row.minutes<5||row.minutes>30)continue;
    options.push({rule:rule.entity,helper:row.entity,path,minutes:row.minutes,name:typeof row.name==='string'?row.name:row.entity});
  }
  return options.length===1?options[0]:null;
}
// A Lux condition is a distinct, exact source relation, not a timer branch.
// A threshold in a trigger is deliberately not projected by the current topology.
export function brainLuxConditionBindings(rule,parameters){
  if(!/^automation\.[a-z0-9_]{1,128}$/.test(rule?.entity??'')||!Array.isArray(parameters)||parameters.length>32)return [];
  const groups=(Array.isArray(rule.conditions)?rule.conditions:[]).filter(group=>group?.scope==='global'&&Array.isArray(group.items));
  if(groups.length!==1)return [];
  const rows=parameters.filter(row=>row?.rule===rule.entity&&row.kind==='lux_condition');
  return rows.flatMap(row=>{
    const {entity,condition_index:index,condition_sensor:sensor,condition_bound:bound,lx:value}=row;
    if(row.unit!=='lx'||row.condition_scope!=='global'||!/^input_number\.[a-z0-9_]{1,128}$/.test(entity??'')||
       !/^sensor\.[a-z0-9_]{1,128}$/.test(sensor??'')||!['above','below'].includes(bound)||
       !Number.isSafeInteger(index)||index<0||index>=128||!Number.isSafeInteger(value)||value<0||value>1e6||
       !/^[a-f0-9]{64}$/.test(row.config_revision??'')||!/^[a-f0-9]{64}$/.test(row.binding_revision??'')||
       rows.filter(other=>other.entity===entity||other.condition_index===index).length!==1)return [];
    const exact=item=>item?.kind==='numeric_state'&&Array.isArray(item.entities)&&item.entities.length===1&&
      item.entities[0]===sensor&&item[bound]===entity&&item[bound==='above'?'below':'above']===undefined;
    if(!exact(groups[0].items[index])||groups[0].items.filter(exact).length!==1)return [];
    return [{kind:'lux_condition',rule:rule.entity,helper:entity,path:'condition/global/'+index,
      lx:value,unit:'lx',sensor,bound,index,configRevision:row.config_revision,bindingRevision:row.binding_revision,
      name:typeof row.name==='string'?row.name:entity}];
  });
}
// A proven percentage helper is the real literal state-trigger input. Its
// binding does not establish a downstream device action or actual brightness.
export function brainPercentTriggerBindings(rule,parameters){
  if(!/^automation\.[a-z0-9_]{1,128}$/.test(rule?.entity??'')||!Array.isArray(parameters)||parameters.length>32||!Array.isArray(rule.sources))return [];
  const rows=parameters.filter(row=>row?.rule===rule.entity&&row.kind==='percent_trigger');
  return rows.flatMap(row=>{
    const {entity,percent}=row;
    if(row.unit!=='%'||!/^input_number\.[a-z0-9_]{1,128}$/.test(entity??'')||!Number.isSafeInteger(percent)||percent<0||percent>100||
       !/^[a-f0-9]{64}$/.test(row.config_revision??'')||!/^[a-f0-9]{64}$/.test(row.binding_revision??'')||
       rows.filter(other=>other.entity===entity).length!==1||rule.sources.filter(source=>source?.entity===entity).length!==1||
       !rule.sources.some(source=>source?.kind==='state'&&source.entity===entity))return [];
    return [{kind:'percent_trigger',rule:rule.entity,helper:entity,path:'source/state',percent,unit:'%',
      configRevision:row.config_revision,bindingRevision:row.binding_revision,name:typeof row.name==='string'?row.name:entity}];
  });
}
// Search only rule/step helpers that the existing renderer can prove and
// locate. A helper referenced by several rules remains ambiguous; it is not
// nominated as a particular rule merely because its entity name matches.
export function brainSearchRuleBindings(rules,parameters){
  if(!Array.isArray(rules)||rules.length>256||!Array.isArray(parameters)||parameters.length>32)return [];
  const counts=new Map();
  for(const rule of rules)counts.set(rule?.entity,(counts.get(rule?.entity)??0)+1);
  return rules.flatMap(rule=>{
    if(counts.get(rule?.entity)!==1)return [];
    const afterrun=brainRuleDetailBinding(rule,parameters);
    const bindings=[...(afterrun?[{...afterrun,kind:'afterrun_minutes'}]:[]),
      ...brainLuxConditionBindings(rule,parameters),...brainPercentTriggerBindings(rule,parameters)];
    return bindings.map(binding=>({...binding,ruleName:typeof rule.name==='string'?rule.name:rule.entity}));
  });
}
// Read-only annotations from the already projected exact rule. These
// are configuration associations, never an executed condition or causal edge.
export function brainRuleAssociations(rule,parameters,visiblePaths,nameFor=id=>id,configuredHelperScope=null){
  if(!/^automation\.[a-z0-9_]{1,128}$/.test(rule?.entity??''))return {nodes:[],links:[]};
  const nodes=[],links=[],groups=Array.isArray(rule.conditions)?rule.conditions.slice(0,16):[];
  const counts=new Map();
  const steps=Array.isArray(rule.steps)&&rule.steps.length<=64?rule.steps:[];
  const paths=Array.isArray(visiblePaths)&&visiblePaths.length<=64?[...new Set(visiblePaths)].filter(path=>brainConfiguredPathLabel(path)&&steps.filter(row=>row?.path===path).length===1):[];
  const branchTargets=scope=>{
    if(scope==='global')return [rule.entity];
    let matched=[];
    if(/\/choose\/\d{1,3}$/.test(scope))matched=paths.filter(path=>path.startsWith(scope+'/sequence/'));
    else if(scope.endsWith('/if')){const base=scope.slice(0,-3);matched=paths.filter(path=>path.startsWith(base+'/then/')||path.startsWith(base+'/else/'));}
    else if(/\/repeat\/(?:while|until)$/.test(scope)){const base=scope.slice(0,scope.lastIndexOf('/'));matched=paths.filter(path=>path.startsWith(base+'/sequence/'));}
    else if(brainConfiguredPathLabel(scope)){
      // A standalone condition gates only later siblings in its own literal
      // sequence (including descendants), never another parallel branch.
      const at=scope.lastIndexOf('/'),parent=scope.slice(0,at),ordinal=Number(scope.slice(at+1));
      if(!parent.endsWith('/parallel'))matched=paths.filter(path=>{
        if(!path.startsWith(parent+'/'))return false;
        const sibling=path.slice(parent.length+1).split('/')[0];
        return /^\d{1,3}$/.test(sibling)&&Number(sibling)>ordinal;
      });
    }
    return matched.map(path=>'branch:'+path);
  };
  for(const group of groups)if(typeof group?.scope==='string')counts.set(group.scope,(counts.get(group.scope)??0)+1);
  for(const group of groups){
    if(!group||typeof group.scope!=='string'||counts.get(group.scope)!==1||
      !(group.scope==='global'||/^action\/\d{1,3}(?:\/[a-z_0-9]+)*$/.test(group.scope))||
      !Array.isArray(group.items)||!group.items.length||group.items.length>32)continue;
    const subjects=[...new Set(group.items.flatMap(row=>Array.isArray(row?.entities)?
      row.entities.filter(id=>typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,128}$/.test(id)):[]))];
    const location=group.scope==='global'?'Gesamtregel':group.scope;
    const details=subjects.length?nameFor(subjects[0])+(subjects.length>1?' +'+(subjects.length-1):''):
      group.items.every(row=>row?.kind==='disabled')?'deaktiviert':group.items.length+' Prüfpunkte';
    const targets=branchTargets(group.scope);
    if(!targets.length)continue;
    const key='condition:'+group.scope;
    nodes.push({key,kind:'condition',label:'Bedingung · '+location+' · '+details});
    if(!group.items.every(row=>row?.kind==='disabled'))for(const target of targets)links.push([key,target]);
  }
  const binding=brainRuleDetailBinding(rule,parameters);
  if(binding&&visiblePaths?.includes(binding.path)){
    const key='helper:'+binding.helper;
    nodes.push({key,kind:'helper',label:'Original-Helfer · '+binding.name+' · '+binding.minutes+' Min.',binding});
    links.push([key,'branch:'+binding.path]);
  }
  // The direct configured projector can name this single existing basis
  // helper, but cannot provide the loaded native comparison/binding proof.
  // Use the ordinary configuration-edge layer, never a helper action.
  if(!binding&&Object.isFrozen(rule)&&rule.incomplete===true&&typeof configuredHelperScope==='function'){
    const expected=['action/0/choose/0/sequence/0','action/1/then/0'];
    const rows=steps.filter(step=>Object.hasOwn(step??{},'configured_afterrun_helper'));
    const own=(row,key)=>{const entry=row&&Object.getOwnPropertyDescriptor(row,key);return entry?.enumerable===true&&Object.hasOwn(entry,'value')?entry.value:undefined;};
    const helper=own(rows[0],'configured_afterrun_helper'),timer=own(own(rows[0],'targets'),'0');
    if(rows.length===2&&typeof helper==='string'&&/^input_number\.[a-z0-9_]{1,128}$/.test(helper)&&
       typeof timer==='string'&&/^timer\.[a-z0-9_]{1,128}$/.test(timer)&&
       expected.every(path=>rows.filter(row=>own(row,'path')===path).length===1)&&
       rows.every(row=>Object.isFrozen(row)&&own(row,'configured_afterrun_helper')===helper&&
         Array.isArray(own(row,'targets'))&&Object.isFrozen(row.targets)&&row.targets.length===1&&own(row.targets,'0')===timer&&
         !Object.hasOwn(row,'configured_operation'))){
      let admitted=false;try{admitted=configuredHelperScope(helper)===true&&configuredHelperScope(timer)===true;}catch{}
      const visible=expected.filter(path=>paths.includes(path));
      if(admitted&&visible.length){
        const key='helper:'+helper;
        nodes.push({key,kind:'helper',label:'Konfigurierter Basis-Helfer · '+nameFor(helper)+' · Dauer nicht berechnet',configuredReference:true});
        for(const path of visible)links.push([key,'branch:'+path]);
      }
    }
  }
  if(nodes.some(node=>node.key==='condition:global'))for(const lux of brainLuxConditionBindings(rule,parameters)){
    const key='helper:'+lux.helper;if(nodes.some(node=>node.key===key))continue;
    nodes.push({key,kind:'helper',label:'Original-Helfer · '+lux.name+' · '+lux.lx+' lx',binding:lux});
    links.push([key,'condition:global']);
  }
  return {nodes,links};
}
// Existing graph identities only. An at-read waiting receipt cannot add
// an edge, an output or a condition that is missing from this visible page.
// Read only the direct App's distinct normalized presentation fields.
// Never reinterpret native automation State.current or a configured edge.
function brainReportedAutomationCount(states,id,kind='rule'){
  const own=(o,k)=>{const d=o&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
  try{
    if(kind==='rule'?!/^automation[.][a-z0-9_]{1,192}$/.test(id):kind!=='zone'||!/^binary_sensor[.][a-z0-9_]{1,160}$/.test(id))return null;
    const row=own(states,id),attrs=own(row,'attributes'),state=own(row,'state');
    if(own(row,'entity_id')!==id||!attrs||typeof attrs!=='object'||Array.isArray(attrs)||
       ['restored','assumed_state'].some(key=>key in attrs&&own(attrs,key)!==false)||
       kind==='rule'&&!['on','off'].includes(state))return null;
    const count=own(attrs,kind==='rule'?'reported_automation_current':'reported_running_rules');
    return Number.isSafeInteger(count)&&count>=0&&count<=(kind==='rule'?1024:2048)?count:null;
  }catch{return null;}
}
function brainStockWaitingPairs(value,rule,executionEdges,configurationLinks,shownNodes){
  const own=(o,k)=>{const d=o&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;};
  const dense=a=>Array.isArray(a)&&Object.isFrozen(a)&&Reflect.ownKeys(a).length===a.length+1&&
    Array.from({length:a.length},(_,i)=>own(a,String(i))).every(v=>v!==undefined);
  try{
    if(!value||!Object.isFrozen(value)||Reflect.ownKeys(value).length!==2||!Array.isArray(rule?.conditions))return [];
    const edges=own(value,'edges'),conditions=own(value,'conditions'),ruleId=rule?.entity;
    if(!dense(edges)||edges.length!==2||!dense(conditions)||conditions.length>2||
       !edges.every(row=>dense(row)&&row.length===2&&row.every(id=>typeof id==='string')))return [];
    const [[input,owner],[from,branch]]=edges;
    if(owner!==ruleId||from!==ruleId||!/^binary_sensor[.][a-z0-9_]{1,128}$/.test(input)||
       !Array.isArray(rule.sources)||rule.sources.length!==1||rule.sources[0].entity!==input||rule.sources[0].kind!=='state'||
       typeof branch!=='string'||!branch.startsWith('branch:'))return [];
    const path=branch.slice(7),steps=rule.steps?.filter(step=>step.path===path);
    if(steps?.length!==1||!['delay','wait_template','wait_for_trigger'].includes(steps[0].configured_operation)||steps[0].targets?.length!==0)return [];
    const expected=new Map();
    const global=rule.conditions?.filter(group=>group.scope==='global');
    if(global?.length>1)return [];
    if(global?.length===1)expected.set('condition:global',[ruleId,true]);
    if(path==='action/0'){}
    else if(/^action\/0\/(?:then|else)\/0$/.test(path))expected.set('condition:action/0/if',[branch,path==='action/0/then/0']);
    else if(/^action\/0\/choose\/[0-7]\/sequence\/0$/.test(path))expected.set('condition:'+path.split('/').slice(0,4).join('/'),[branch,true]);
    else return [];
    if(conditions.length!==expected.size)return [];
    const matches=(a,b,rows)=>Array.isArray(rows)&&rows.filter(row=>row[0]===a&&row[1]===b).length===1;
    const node=(key,kind)=>Array.isArray(shownNodes)&&shownNodes.filter(row=>row.key===key&&row.kind===kind).length===1;
    if(!node(input,'input')||!node(ruleId,'rule')||!node(branch,'branch')||
       !edges.every(([a,b])=>matches(a,b,executionEdges)))return [];
    const seen=new Set(),rows=edges.map(([a,b])=>Object.freeze([a,b,'reached']));
    for(const row of conditions){
      if(!dense(row)||row.length!==3||typeof row[0]!=='string'||typeof row[1]!=='string'||typeof row[2]!=='boolean')return [];
      const [a,b,passed]=row,scope=a.startsWith('condition:')?a.slice(10):'';
      if(!node(a,'condition')||!matches(a,b,configurationLinks)||seen.has(a)||
         rule.conditions?.filter(group=>group.scope===scope).length!==1)return [];
      const required=expected.get(a);if(!required||required[0]!==b||required[1]!==passed)return [];
      seen.add(a);
      if(scope==='global'){if(b!==ruleId||!passed)return [];}
      else if(scope==='action/0/if'){
        if(b!==branch||path!=='action/0/'+(passed?'then':'else')+'/0')return [];
      }else if(!/^action\/0\/choose\/[0-7]$/.test(scope)||!passed||b!==branch||path!==scope+'/sequence/0')return [];
      rows.push(Object.freeze([a,b,passed?'passed':'false']));
    }
    return Object.freeze(rows);
  }catch{return [];}
}
// Literal configured path captions are presentation only, never execution order.
export function brainConfiguredPathLabel(path){
  if(typeof path!=='string'||path.length>256||!/^action\/\d{1,3}(?:\/(?:choose\/\d{1,3}\/sequence|then|else|sequence|parallel|default|repeat\/sequence)\/\d{1,3})*$/.test(path))return '';
  const parts=path.split('/'),labels=['Aktion '+(Number(parts[1])+1)];
  for(let i=2;i<parts.length;){
    const kind=parts[i++];
    if(kind==='choose'){labels.push('Auswahl '+(Number(parts[i++])+1));i++;labels.push('Schritt '+(Number(parts[i++])+1));}
    else if(kind==='repeat'){i++;labels.push('Wiederholung · Schritt '+(Number(parts[i++])+1));}
    else labels.push(({then:'Dann',else:'Sonst',sequence:'Sequenz',parallel:'Parallel',default:'Standard'})[kind]+' '+(Number(parts[i++])+1));
  }
  return labels.join(' · ');
}
// An explicit existing descriptor, never infer wait from an empty target list.
// This also permits conservative suppression of a historical target/edge on a
// malformed delay descriptor without treating malformed data as a valid wait.
function brainDelayDiscriminator(step){
  const entry=step&&typeof step==='object'&&Object.getOwnPropertyDescriptor(step,'configured_operation');
  return entry?.enumerable===true&&Object.hasOwn(entry,'value')&&entry.value==='delay';
}
// An explicit conditional wait is targetless even if malformed. Suppression
// may recognize an own known data discriminator; only a validated enumerable
// descriptor receives a caption. Never inspect a discriminator accessor.
function brainConditionalWaitKind(step){
  const entry=step&&typeof step==='object'&&Object.getOwnPropertyDescriptor(step,'configured_operation');
  return entry&&Object.hasOwn(entry,'value')&&['wait_template','wait_for_trigger'].includes(entry.value)?entry.value:null;
}
function brainWaitDiscriminator(step){return brainDelayDiscriminator(step)||!!brainConditionalWaitKind(step);}
// An explicit wait has no configured actuator, even if a malformed row
// carries contradictory targets. All existing step-target consumers agree.
function brainConfiguredStepTargets(step){
  if(brainWaitDiscriminator(step))return [];
  const entry=step&&typeof step==='object'&&Object.getOwnPropertyDescriptor(step,'targets');
  return entry?.enumerable===true&&Object.hasOwn(entry,'value')&&Array.isArray(entry.value)?entry.value:[];
}
function brainConfiguredDelay(step){
  if(!step||typeof step!=='object'||Array.isArray(step)||![Object.prototype,null].includes(Object.getPrototypeOf(step))||!brainDelayDiscriminator(step))return null;
  const own=key=>{const desc=Object.getOwnPropertyDescriptor(step,key);return desc?.enumerable===true&&Object.hasOwn(desc,'value')?desc.value:undefined;};
  // An optional malformed alias is independently ignored: it cannot
  // invalidate an otherwise exact configured wait or invoke a getter.
  if(!Reflect.ownKeys(step).every(key=>typeof key==='string'&&['path','targets','configured_operation','configured_delay_ms','configured_alias'].includes(key)&&
    (key==='configured_alias'||own(key)!==undefined))||!brainConfiguredPathLabel(own('path')))return null;
  const targets=own('targets');if(!Array.isArray(targets)||targets.length!==0||Reflect.ownKeys(targets).length!==1)return null;
  if(!Object.hasOwn(step,'configured_delay_ms'))return {milliseconds:null};
  const milliseconds=own('configured_delay_ms');
  return Number.isSafeInteger(milliseconds)&&milliseconds>=0&&milliseconds<=365*86400000?{milliseconds}:null;
}
function brainConfiguredDelayLabel(step){
  const delay=brainConfiguredDelay(step);if(!delay)return '';
  if(delay.milliseconds===null)return 'Konfiguriert: Warten';
  return 'Konfiguriert: Warten · '+brainConfiguredDurationLabel(delay.milliseconds);
}
function brainConfiguredDurationLabel(milliseconds){
  let value=milliseconds;const parts=[];
  for(const [unit,size] of [['d',86400000],['h',3600000],['min',60000]]){
    const count=Math.floor(value/size);if(count){parts.push(count+' '+unit);value%=size;}
  }
  if(value||!parts.length)parts.push(value>0&&value<1000&&!parts.length?value+' ms':String(value/1000).replace('.',',')+' s');
  return parts.join(' ');
}
function brainConfiguredWaitLabel(step){
  if(brainDelayDiscriminator(step))return brainConfiguredDelayLabel(step);
  const kind=brainConditionalWaitKind(step);
  if(!kind||!step||Array.isArray(step)||![Object.prototype,null].includes(Object.getPrototypeOf(step)))return '';
  const own=key=>{const desc=Object.getOwnPropertyDescriptor(step,key);return desc?.enumerable===true&&Object.hasOwn(desc,'value')?desc.value:undefined;};
  // Alias is intentionally ignored (opaque dependencies). Other fields must
  // be exact own data; malformed timing cannot claim a configured wait type.
  if(!Reflect.ownKeys(step).every(key=>typeof key==='string'&&['path','targets','configured_operation',
    'configured_timeout_ms','configured_timeout_unresolved','configured_timeout_policy','configured_alias'].includes(key)&&
    (key==='configured_alias'||own(key)!==undefined))||own('configured_operation')!==kind||
    !brainConfiguredPathLabel(own('path')))return '';
  const targets=own('targets');if(!Array.isArray(targets)||targets.length!==0||Reflect.ownKeys(targets).length!==1)return '';
  const label=kind==='wait_template'?'Konfiguriert: Warten bis Bedingung erfüllt':'Konfiguriert: Warten auf Auslöser';
  const literal=Object.hasOwn(step,'configured_timeout_ms'),unresolved=Object.hasOwn(step,'configured_timeout_unresolved');
  if(literal&&unresolved)return '';
  let policy='';
  if(Object.hasOwn(step,'configured_timeout_policy')){
    const value=own('configured_timeout_policy');
    // Keep old descriptors without this optional field readable without
    // assuming their policy; no policy label unless an explicit timeout
    // descriptor is present, and no dynamic or inherited policy coercion.
    if(!(literal||unresolved)||!['continue','abort','default_continue'].includes(value))return '';
    policy=' · Bei Zeitlimit: '+(value==='continue'?'Fortsetzen':value==='abort'?'Abbrechen':'Fortsetzen (Standard)');
  }
  if(literal){
    const ms=own('configured_timeout_ms');return Number.isSafeInteger(ms)&&ms>=0&&ms<=365*86400000?
      label+' · Zeitlimit: '+brainConfiguredDurationLabel(ms)+policy:'';
  }
  if(unresolved)return own('configured_timeout_unresolved')===true?
    label+' · Zeitlimit nicht aufgelöst'+policy:'';
  return label;
}
// Display exactly the existing authored static alias, not a path identity,
// trigger, operation, rule receipt or a source for any device command.
function brainConfiguredStepAlias(step){
  if(!step||typeof step!=='object'||Array.isArray(step)||![Object.prototype,null].includes(Object.getPrototypeOf(step))||brainConditionalWaitKind(step))return '';
  const own=key=>{const desc=Object.getOwnPropertyDescriptor(step,key);return desc?.enumerable===true&&Object.hasOwn(desc,'value')?desc.value:undefined;};
  if(!Reflect.ownKeys(step).every(key=>typeof key==='string'&&['path','targets','configured_operation','configured_delay_ms','configured_alias'].includes(key)&&own(key)!==undefined)
      ||!brainConfiguredPathLabel(own('path')))return '';
  const value=own('configured_alias');
  if(typeof value!=='string'||!value||value.length>192||[...value].length>96||value.trim()!==value||
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)||['{{','{%','{#','}}','%}','#}'].some(token=>value.includes(token)))return '';
  if(brainDelayDiscriminator(step))return brainConfiguredDelay(step)?value:'';
  // A non-wait has an already admitted direct target set, not an arbitrary
  // targetless/foreign/ambiguous row. No additional read or inferred action.
  const targets=own('targets');
  if(!Array.isArray(targets)||targets.length<1||targets.length>32||
    Reflect.ownKeys(targets).length!==targets.length+1||Object.hasOwn(step,'configured_delay_ms'))return '';
  const members=new Set();
  for(let i=0;i<targets.length;i++){
    const desc=Object.getOwnPropertyDescriptor(targets,String(i)),id=desc?.enumerable===true&&Object.hasOwn(desc,'value')?desc.value:null;
    if(typeof id!=='string'||!/^(?:light|switch|climate|media_player|fan|vacuum|scene|cover|humidifier|lock|script|timer)\.[a-z0-9_]{1,128}$/.test(id)||members.has(id))return '';
    members.add(id);
  }
  if(Object.hasOwn(step,'configured_operation')&&(!['turn_on','turn_off'].includes(own('configured_operation'))||
    members.size!==1||!/^(?:light|switch)\./.test(members.values().next().value)))return '';
  return value;
}
// Retained traces do not normally prove the current rule revision. Never
// attach an old resolved actuator to an explicitly configured targetless wait.
function brainConfiguredStepTraceTargets(step,run){
  return !!run&&!!step&&!brainWaitDiscriminator(step)&&typeof step.path==='string'&&step.path===run.action_path?run.resolved_targets??[]:[];
}
function brainRunMatchesConfiguredWait(rules,run){
  if(!run||!Array.isArray(rules)||rules.length>64)return false;
  // Suppression only: even ambiguous current rows with an explicit wait at
  // this path must not paint an old receipt as an execution of that wait.
  return rules.some(rule=>rule?.entity===run.rule&&Array.isArray(rule.steps)&&rule.steps.length<=64&&
    rule.steps.some(step=>step?.path===run.action_path&&brainWaitDiscriminator(step)));
}
// Closed configured service caption, never a current device or run claim.
export function brainConfiguredStepCaption(step){
  const pathEntry=step&&typeof step==='object'&&Object.getOwnPropertyDescriptor(step,'path');
  const path=brainConfiguredPathLabel(pathEntry?.enumerable===true&&Object.hasOwn(pathEntry,'value')?pathEntry.value:null);
  if(!path)return '';
  const alias=brainConfiguredStepAlias(step),caption=path+(alias?' · Bezeichnung: '+alias:'');
  if(brainWaitDiscriminator(step)){const label=brainConfiguredWaitLabel(step);return label?caption+' · '+label:caption;}
  const operation=Object.getOwnPropertyDescriptor(step,'configured_operation'),targetEntry=Object.getOwnPropertyDescriptor(step,'targets'),
    targets=targetEntry?.enumerable===true&&Object.hasOwn(targetEntry,'value')?targetEntry.value:null;
  const target=Array.isArray(targets)?Object.getOwnPropertyDescriptor(targets,'0'):null,
    targetId=target?.enumerable===true&&Object.hasOwn(target,'value')?target.value:null;
  if(!operation?.enumerable||!Object.hasOwn(operation,'value')||
    !['turn_on','turn_off'].includes(operation.value)||!Array.isArray(targets)||targets.length!==1||
    typeof targetId!=='string'||!/^(?:light|switch)\.[a-z0-9_]{1,128}$/.test(targetId))return caption;
  return caption+' · Konfiguriert: '+(operation.value==='turn_on'?'Einschalten':'Ausschalten');
}
// Configured literal numeric clauses only, preserving existing deduplicated
// source nodes. These captions neither evaluate State nor assert execution.
export function brainConfiguredTriggerComparisons(rule){
  const own=(row,key)=>{const entry=row&&Object.getOwnPropertyDescriptor(row,key);return entry?.enumerable===true&&Object.hasOwn(entry,'value')?entry.value:undefined;};
  const rows=own(rule,'trigger_comparisons'),sources=own(rule,'sources');
  if(!Array.isArray(rows)||rows.length>64||Reflect.ownKeys(rows).length!==rows.length+1||
    !Array.isArray(sources)||sources.length>64||Reflect.ownKeys(sources).length!==sources.length+1)return [];
  const sourceCounts=new Map(),seen=new Set(),result=[];
  for(let i=0;i<sources.length;i++){
    const source=own(sources,String(i));
    if(!source||typeof source!=='object'||Array.isArray(source))return [];
    const kind=own(source,'kind'),entity=own(source,'entity');
    if(kind==='numeric_state'&&typeof entity==='string')sourceCounts.set(entity,(sourceCounts.get(entity)??0)+1);
  }
  const literal=value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1e12;
  const format=value=>String(value).replace('.',',');
  for(let i=0;i<rows.length;i++){
    const row=own(rows,String(i));
    if(!row||typeof row!=='object'||Array.isArray(row))return [];
    const index=own(row,'index'),entity=own(row,'entity'),keys=Reflect.ownKeys(row);
    const hasAbove=Object.hasOwn(row,'above'),hasBelow=Object.hasOwn(row,'below'),
      above=own(row,'above'),below=own(row,'below');
    if(!Number.isSafeInteger(index)||index<0||index>=64||seen.has(index)||typeof entity!=='string'||
      !/^sensor\.[a-z0-9_]{1,128}$/.test(entity)||keys.length!==2+Number(hasAbove)+Number(hasBelow)||
      keys.some(key=>!['index','entity','above','below'].includes(key))||!hasAbove&&!hasBelow||
      hasAbove&&!literal(above)||hasBelow&&!literal(below)||hasAbove&&hasBelow&&above>=below||
      sourceCounts.get(entity)!==1)return [];
    seen.add(index);
    result.push({index,entity,caption:'Auslöser '+(index+1)+(hasAbove?' · über '+format(above):'')+(hasBelow?' · unter '+format(below):'')});
  }
  return result.sort((a,b)=>a.index-b.index);
}
export function brainSelectedAnatomyMatches(prior,presentation,anchor){
  const id=presentation?.selectedVisualId;
  if(!prior||typeof anchor!=='string'||typeof id!=='string'||!/^registry:[0-9a-f]{32}$/.test(id)||
     !Array.isArray(prior.visualIds)||prior.visualIds.filter(value=>value===id).length!==1||
     prior.source!==presentation.source||prior.revision!==presentation.revision||
     prior.record?.meshRevision!==presentation.record?.meshRevision||typeof prior.record?.meshRevision!=='string')return false;
  const p=Array.isArray(prior.palette)?prior.palette.filter(row=>Array.isArray(row)&&row[0]===anchor):[],
    s=Array.isArray(prior.presenceSlots)?prior.presenceSlots.filter(row=>Array.isArray(row)&&row[0]===anchor):[],
    l=Array.isArray(prior.record?.assignments)?prior.record.assignments.filter(row=>row[0]===id):[],
    r=Array.isArray(presentation.record?.assignments)?presentation.record.assignments.filter(row=>row[0]===id):[];
  return p.length===1&&s.length===1&&l.length===1&&r.length===1&&Number.isInteger(s[0][1])&&s[0][1]>=0&&s[0][1]<13&&
    l[0][1]===s[0][1]&&r[0][1]===s[0][1]&&typeof p[0][1]==='string'&&/^#[a-f0-9]{6}$/i.test(p[0][1])&&p[0][1]===presentation.selectedColor;
}
function brainCurrentPathPairs(paths,selected){
 const current=new Set(),add=(a,b)=>current.add(JSON.stringify([a,b]));
 for(const path of paths){
  add(path.input,path.rule);add(path.rule,path.timer);add(path.rule,path.output);
  const step=brainCurrentOutputStep(path,selected);
  if(!step)continue;
  const branch='branch:'+step.path;add(path.rule,branch);add(branch,path.output);
  const timerStep=brainCurrentTimerStep(path,selected,step);
  if(timerStep){const timerBranch='branch:'+timerStep.path;add(path.rule,timerBranch);add(timerBranch,path.timer);}
 }
 return current;
}
// One presentation-only, expiring arrival cue per visible overview marker.
// A motion preference change retires, never restarts, already seen arrivals.
function brainPresenceArrivalPulse(doc,current){
  const win=doc.defaultView,motion=win?.matchMedia?.('(prefers-reduced-motion: no-preference)'),pulses=new Map(),observations=new Map();
  let disposed=false;
  const retire=pin=>{const timer=pulses.get(pin);if(timer!==undefined)win.clearTimeout(timer);pulses.delete(pin);pin.toggleAttribute('data-presence-arrival',false);};
  const retireObserved=pin=>{
    const cue=observations.get(pin);if(!cue)return;observations.delete(pin);
    if(cue.timer!==null)win.clearTimeout(cue.timer);
    cue.marker.removeEventListener('animationend',cue.done);
    cue.marker.removeEventListener('animationcancel',cue.done);
    cue.marker.hidden=true;cue.notice.hidden=true;
  };
  const clearObserved=()=>{for(const pin of observations.keys())retireObserved(pin);};
  const clear=()=>{for(const pin of pulses.keys())retire(pin);clearObserved();};
  const supported=typeof motion?.addEventListener==='function'&&typeof motion?.removeEventListener==='function';
  if(supported)motion.addEventListener('change',clear);
  // Use only the already rendered marker/ancestor state. Prune visits at
  // most currently active arrivals, not the full roster or new HA data.
  const visible=pin=>!disposed&&supported&&motion.matches&&!doc.hidden&&doc.visibilityState!=='hidden'&&
    pin.isConnected===true&&!pin.hidden&&typeof pin.closest==='function'&&!pin.closest('[hidden]')&&current(pin)===true;
  const observedVisible=(pin,cue)=>{
    try{
      return !disposed&&supported&&!doc.hidden&&doc.visibilityState!=='hidden'&&
        pin.isConnected===true&&pin.ownerDocument===doc&&!pin.hidden&&typeof pin.closest==='function'&&!pin.closest('[hidden]')&&
        [...pin.getClientRects()].some(rect=>Number.isFinite(rect.width)&&Number.isFinite(rect.height)&&rect.width>0&&rect.height>0)&&current(pin)===true&&
        cue.marker.parentNode===pin&&cue.marker.isConnected&&cue.marker.ownerDocument===doc&&
        cue.notice.parentNode===cue.row&&cue.notice.isConnected&&cue.notice.ownerDocument===doc&&cue.row.isConnected&&
        cue.current()===true;
    }catch{return false;}
  };
  return {
    observed(pin,marker,notice,row,isCurrent){
      const old=observations.get(pin);
      if(old){if(observedVisible(pin,old))return;retireObserved(pin);}
      const cue={marker,notice,row,current:isCurrent,done:null,timer:null};
      if(!observedVisible(pin,cue))return;
      cue.done=event=>{
        if(event.currentTarget===marker&&event.target===marker&&
           ['ps-zone-observed-activity','ps-zone-observed-activity-static'].includes(event.animationName)&&observations.get(pin)===cue)retireObserved(pin);
      };
      observations.set(pin,cue);marker.addEventListener('animationend',cue.done);marker.addEventListener('animationcancel',cue.done);
      marker.hidden=false;notice.hidden=false;
      // Match the existing one-second CSS cue, even if the animation was
      // suppressed or no end/cancel event is delivered. Never renew a cue.
      cue.timer=win.setTimeout(()=>{if(observations.get(pin)===cue)retireObserved(pin);},1000);
    },
    clearObserved,
    update(pin,was,state){
      retire(pin);
      if(was!=='off'||state!=='on'||!visible(pin))return;
      pin.toggleAttribute('data-presence-arrival',true);
      const timer=win.setTimeout(()=>{if(pulses.get(pin)===timer)retire(pin);},1000);
      pulses.set(pin,timer);
    },
    prune(){for(const pin of pulses.keys())if(!visible(pin))retire(pin);for(const [pin,cue] of observations)if(!observedVisible(pin,cue))retireObserved(pin);},
    clear,
    dispose(){disposed=true;clear();if(supported)motion.removeEventListener('change',clear);},
  };
}
// The configured relationship roster is independent of camera projection.
function brainCoverageLinkSummary(known,other,drawn=null){
  const camera=Number.isInteger(drawn)&&drawn>=0&&drawn<=known?drawn+' in dieser Perspektive eingezeichnet':'Zeichnung nicht verfügbar';
  return known+' bekannte konfigurierte Verbindungen · '+camera+' · '+other+' weitere bekannte Verbindungen dieser Entitäten in anderen Ausschnitten.';
}
// Exact already-proved output step shared by running-edge presentation and
// path-list navigation. Never infer a branch from a timer or a similar target.
function brainCurrentOutputStep(path,rule){
 if(rule?.entity!==path.rule||!Array.isArray(rule.steps)||rule.steps.length>64||typeof path.outputStep!=='string'||!/^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(path.outputStep)||!Number.isInteger(path.stepNumber)||Number(path.outputStep.at(-1))+1!==path.stepNumber)return null;
 const matches=rule.steps.filter(row=>row?.path===path.outputStep);
 return matches.length===1&&brainConfiguredStepTargets(matches[0]).filter(id=>id===path.output).length===1?matches[0]:null;
}
// The timer branch is another exact step from the same proved execution.
// A legacy/coarse receipt cannot identify it, even with a configured timer.
function brainCurrentTimerStep(path,rule,outputStep){
 if(!outputStep||!/^timer\.[a-z0-9_]{1,128}$/.test(path.timer??'')||!Array.isArray(rule.timer_targets)||rule.timer_targets.filter(id=>id===path.timer).length!==1||
    typeof path.timerStep!=='string'||!/^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(path.timerStep)||
    !Number.isInteger(path.timerStepNumber)||Number(path.timerStep.at(-1))+1!==path.timerStepNumber||
    path.timerStep===outputStep.path||path.timerStep.slice(0,-1)!==outputStep.path.slice(0,-1))return null;
 const matches=rule.steps.filter(row=>row?.path===path.timerStep);
 if(matches.length!==1||!Object.hasOwn(matches[0],'path')||'configured_operation' in matches[0])return null;
 const targets=brainConfiguredStepTargets(matches[0]);
 return targets.length===1&&targets[0]===path.timer?matches[0]:null;
}
// One presentation channel for named marker hover, proven mesh hover and
// keyboard/list focus. Stale clears cannot erase a newer exact region.
function brainOverviewFocusDelivery(render){
  let focused=null,marker=null,surface=null,last;
  const paint=()=>{const row=marker??surface??focused;if(row!==last){last=row;render(row);}};
  return {
    focus(row,active){if(active)focused=row;else if(focused===row)focused=null;paint();},
    marker(row,active){if(active)marker=row;else if(marker===row)marker=null;paint();},
    surface(row,active){if(active)surface=row;else if(surface===row)surface=null;paint();},
  };
}

// An intentional, positively verified partial assignment is a colour key
// for the existing symbolic presentation only. A missing volume token is
// not itself evidence (a failed complete admission is tokenless too).
function brainSymbolicAssignmentEntries(presentation,rows,anchor=null){
  try{
    // Match the exact immutable packaged segment colour, not merely a
    // plausible hex value or another known slot's hue.
    const hues=Object.freeze(["#66b0f3","#24b6a6","#997feb","#ecc761","#879cbf","#dc895e","#e16f87","#a98ddd","#82d582","#6c93ef","#48c9ce","#e9a1d0","#e8a34d","#8291a8"]);
    if(presentation?.symbolicUnavailableOnly===true){
      if(!Object.hasOwn(presentation,'symbolicUnavailableOnly')||anchor!==null||presentation.symbolicAssignmentOnly===true||
        presentation.volumeAtlasRequired!==true||presentation.volumeRosterComplete===true||Object.hasOwn(presentation,'volumeAtlasToken')||Object.hasOwn(presentation,'volumeAtlasBind')||
        presentation.source!=='shared-unavailable'||presentation.record!==null||!Array.isArray(presentation.visualIds)||presentation.visualIds.length||
        !Array.isArray(rows)||!rows.length||rows.length>100||!Array.isArray(presentation.palette)||presentation.palette.length!==rows.length)return null;
      const keys=new Set(rows.map(row=>row?.anchor)),palette=new Map();
      if(keys.size!==rows.length||[...keys].some(key=>typeof key!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(key)))return null;
      for(const row of presentation.palette){if(!Array.isArray(row)||row.length!==2||!keys.has(row[0])||palette.has(row[0])||row[1]!==hues[13])return null;palette.set(...row);}
      return [...palette];
    }
    if(presentation?.symbolicAssignmentOnly!==true||!Object.hasOwn(presentation,'symbolicAssignmentOnly')||presentation.volumeAtlasRequired!==true||
       Object.hasOwn(presentation,'volumeAtlasToken')||Object.hasOwn(presentation,'volumeAtlasBind')||
       !['shared','browser','browser-session'].includes(presentation.source)||
       (presentation.source==='shared'?(typeof presentation.revision!=='string'||!/^[a-f0-9]{64}$/.test(presentation.revision)):presentation.revision!==null))return null;
    const validId=id=>typeof id==='string'&&/^registry:[a-f0-9]{32}$/.test(id),validAnchor=id=>typeof id==='string'&&/^binary_sensor\.[a-z0-9_]{1,160}$/.test(id);
    const durableId=id=>typeof id==='string'&&/^(?:area|registry|zone):[a-zA-Z0-9._-]{1,128}$/.test(id);
    const color=value=>typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value);
    const record=presentation.record,assignments=record?.assignments;
    if(record?.schema!==1||record.meshRevision!=='hra-exterior-v1.3-z13-quadric-v1'||!Array.isArray(assignments)||!assignments.length||assignments.length>13)return null;
    const slots=new Map(),used=new Set();
    for(const row of assignments){if(!Array.isArray(row)||row.length!==2||!durableId(row[0])||!Number.isInteger(row[1])||row[1]<0||row[1]>=13||slots.has(row[0])||used.has(row[1]))return null;slots.set(row[0],row[1]);used.add(row[1]);}
    if(anchor!==null)return presentation.volumeRosterComplete!==true&&!Object.hasOwn(presentation,'palette')&&validAnchor(anchor)&&validId(presentation.selectedVisualId)&&slots.has(presentation.selectedVisualId)&&presentation.selectedColor===hues[slots.get(presentation.selectedVisualId)]?[[anchor,presentation.selectedColor]]:null;
    if(presentation.volumeRosterComplete!==false||Object.hasOwn(presentation,'selectedVisualId')||!Array.isArray(rows)||!rows.length||rows.length>100||
       !Array.isArray(presentation.palette)||presentation.palette.length!==rows.length||!Array.isArray(presentation.visualIds)||presentation.visualIds.length>100||
       !Array.isArray(presentation.presenceSlots)||!presentation.presenceSlots.length||presentation.presenceSlots.length>13)return null;
    const byAnchor=new Map(),counts=new Map();
    for(const row of rows){if(!validAnchor(row?.anchor)||byAnchor.has(row.anchor))return null;byAnchor.set(row.anchor,row.visual_id);if(validId(row.visual_id))counts.set(row.visual_id,(counts.get(row.visual_id)??0)+1);}
    const ids=new Set(presentation.visualIds);
    if(ids.size!==presentation.visualIds.length||ids.size!==[...counts.values()].filter(n=>n===1).length||!presentation.visualIds.every(id=>validId(id)&&counts.get(id)===1))return null;
    const present=new Map(),assigned=new Set();
    for(const row of presentation.presenceSlots){if(!Array.isArray(row)||row.length!==2||!byAnchor.has(row[0])||present.has(row[0])||assigned.has(row[1])||
      !Number.isInteger(row[1])||!ids.has(byAnchor.get(row[0]))||!slots.has(byAnchor.get(row[0]))||slots.get(byAnchor.get(row[0]))!==row[1])return null;present.set(row[0],row[1]);assigned.add(row[1]);}
    if(present.size!==presentation.visualIds.filter(id=>slots.has(id)).length)return null;
    const palette=new Map();
    for(const row of presentation.palette){if(!Array.isArray(row)||row.length!==2||!byAnchor.has(row[0])||palette.has(row[0])||!color(row[1])||
      row[1]!==hues[present.get(row[0])??13])return null;palette.set(row[0],row[1]);}
    return [...palette];
  }catch{return null;}
}
function brainSymbolicAssignmentText(presentation,selected=false){
  if(presentation.symbolicUnavailableOnly===true)return 'Gemeinsame Zuordnung nicht bestätigt · neutrale symbolische Karte; keine räumliche Atlaszuordnung.';
  const source=presentation.source==='shared'?'aus bestätigter gemeinsamer PilotSuite-Zuordnung':presentation.source==='browser-session'?'aus aktueller Zonenliste (nur diese Sitzung, nicht gespeichert)':'aus bestätigter Browser-Zuordnung';
  return (selected?'Zonenfarbe ':'Zonenfarben ')+source+' · Symbolische Karte; keine räumliche Atlaszuordnung.';
}

// Local presentation continuity only: a loaded exact selected Atlas stays
// bound to its original admitted zone, never to a different owner or scope.
// This neither grants a device nor establishes its physical position.
function brainRetainSelectedAtlas({binding,scene,stage,anchor,level,scope,device,devices,concrete}={}){
  if(!binding||!scene||!stage||typeof anchor!=='string'||binding.anchor!==anchor||
    binding.presentation?.volumeAtlasRequired!==true||!binding.presentation.selectedVisualId||binding.result!=='ready'||
    !binding.renderer||binding.renderer!==scene.anatomyRenderer||binding.renderer.geometryMode!=='brain-volume-r48-v1'||
    scene.anatomyMini!==true||stage.dataset.anatomyMini!=='true'||scene.scope?.spatialOverview!==false||
    !['zone','device'].includes(level)||typeof scope!=='string'||
    (scope!=='zone:'+anchor&&!scope.startsWith('device:'+anchor+'|')))return false;
  if(level==='device'&&(!device||!Array.isArray(devices)||!devices.includes(device)||devices.filter(row=>row.id===device.id).length!==1||
    !Array.isArray(device.entities)||!device.entities.length||!concrete||!device.entities.every(id=>concrete.has(id))))return false;
  try{return binding.current()===true;}catch{return false;}
}

// Read-only entry into the already verified completed run's exact step.
// This is neither a running-path claim nor a new rule/target observation.
function brainCompletedRunCueTarget(anchor,receipt,recent,inventory,wallNow,monoNow){
  const run=receipt?.run;
  if(typeof anchor!=='string'||receipt?.anchor!==anchor||![true,false].includes(receipt.live)||!run||
    run.status!=='confirmed_run'||run.action_dispatch!=='unconfirmed'||run.effect!=='unconfirmed'||
    typeof run.input!=='string'||!/^(?:sensor|binary_sensor)\.[a-z0-9_]+$/.test(run.input)||
    typeof run.rule!=='string'||!/^automation\.[a-z0-9_]+$/.test(run.rule)||typeof run.action_path!=='string'||run.action_path.length>160||!/^action\/\d+(?:\/[a-z_0-9]+)*$/.test(run.action_path)||typeof run.started!=='string')return null;
  const started=Date.parse(run.started);
  if(!Number.isFinite(wallNow)||!Number.isFinite(started)||started>wallNow||wallNow-started>900000||
    !Array.isArray(inventory)||inventory.length>64)return null;
  const owners=inventory.filter(row=>row?.entity===run.rule);
  if(owners.length!==1)return null;
  const rule=owners[0],steps=rule.steps;
  if(typeof rule.name!=='string'||!rule.name.trim())return null;
  if(!Array.isArray(rule.sources)||!rule.sources.some(row=>['state','numeric_state'].includes(row?.kind)&&row.entity===run.input)||
    !Array.isArray(steps)||!steps.length||steps.length>64)return null;
  const matches=steps.map((step,index)=>({step,index})).filter(row=>row.step?.path===run.action_path);
  if(matches.length!==1)return null;
  if(recent!=null){
    if(recent.anchor!==anchor||!Array.isArray(recent.runs)||recent.runs.length>4||
      recent.runs.filter(row=>['started','input','rule','action_path'].every(key=>row?.[key]===run[key])).length!==1)return null;
  }
  const fresh=receipt.scopedObserved===true&&receipt.live===true&&Number.isFinite(receipt.until)&&
    Number.isFinite(monoNow)&&monoNow<receipt.until;
  // A prior trace at an ordinal does not establish a newly configured wait.
  // Use the same explicit literal/conditional discriminator as historical
  // target suppression, including malformed wait rows; do not infer from no target.
  const pathOnly=brainWaitDiscriminator(matches[0].step);
  return {receipt,run,rule,step:matches[0].step,index:matches[0].index,fresh,pathOnly};
}

// A peek belongs beside the actual visible marker, not to an inferred 3D
// point. Try at most four adjacent rectangles; narrow maps may use a side
// fit. No marker overlap or offscreen fallback.
function brainQuickPeekRegions(clip,marker){
  const valid=r=>r&&[r.left,r.top,r.right,r.bottom].every(Number.isFinite)&&r.right>r.left&&r.bottom>r.top;
  if(!valid(clip)||!valid(marker))return [];
  const left=clip.left+4,top=clip.top+4,right=clip.right-4,bottom=clip.bottom-4;
  const m={left:Math.max(marker.left,left),right:Math.min(marker.right,right),
    top:Math.max(marker.top,top),bottom:Math.min(marker.bottom,bottom)};
  if(!valid(m))return [];
  const centerX=(m.left+m.right)/2,centerY=(m.top+m.bottom)/2;
  const regions=[
    {side:'right',left:m.right+8,top,right,bottom,centerX,centerY},
    {side:'left',left,top,right:m.left-8,bottom,centerX,centerY},
    {side:'below',left,top:m.bottom+8,right,bottom,centerX,centerY},
    {side:'above',left,top,right,bottom:m.top-8,centerX,centerY}
  ];
  return regions.filter(r=>valid(r)&&r.right-r.left>=112).map(r=>({...r,width:Math.min(280,r.right-r.left)}))
    .sort((a,b)=>b.width-a.width);
}
function brainQuickPeekPosition(region,width,height){
  if(!region||![width,height,region.left,region.top,region.right,region.bottom,region.centerX,region.centerY].every(Number.isFinite)||
    width<=0||height<=0||width>region.right-region.left||height>region.bottom-region.top)return null;
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const x=region.side==='right'?region.left:region.side==='left'?region.right-width:
    clamp(region.centerX-width/2,region.left,region.right-width);
  const y=region.side==='below'?region.top:region.side==='above'?region.bottom-height:
    clamp(region.centerY-height/2,region.top,region.bottom-height);
  return {x,y};
}

export function mountNativeBrain(host, rows, {onSelect,onDrill,onSensorDetail,prepareSensorHistory=null,onOverview,memberName,embeddedZoneControlTarget=null,onOriginalEntity,onEntityDetails,canEntityDetails,canOpenOriginalEntity,canOpenOffMapOriginal,onOffMapOriginal,preparePassiveOriginal=null,createDeviceControl,onRuleParameter,onRuleHelper,onManualMode,mountRuleComparison,onMediaAction,canMediaAction,mediaSiblingScope,cameraAdapter,closeDirectCamera=null,prepareAnatomy,onOverviewAnatomySettled=null,stockOriginalOnly=false,observePaths=true,embedded=false,passiveConfiguredAssociations=false,cameraOriginalNotice=false,loadRegistrySearch=null,watchRegistrySearch=null,mountAssistant=null,inlineEntityDetailsMode=null,onInlineDetailClosed=null,mountSceneCard=null,defaultAnatomy=false,onLevelChange=null,onOpenMotionRoutes=null,passiveTimerScopeCurrent=null,selectionScopeCurrent=null,canFocusMiniCamera=null,ruleOperationText=null,configuredTimeSnapshotText=null,configuredTimeScopeCurrent=null,readCurrentStockEffect=null,readCurrentStockWaiting=null,readOverviewRulePair=null,renewSelectedDeviceAnatomy=null,reportedAutomationScopeCurrent=null}) {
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
  // HA sends state snapshots for the whole instance. Derived marks must not
  // mutate the DOM merely because an unrelated entity changed. Never cache
  // a state or authorization: evaluate it first, write only changed output.
  const setHidden=(node,value)=>{const next=!!value;if(node.hidden!==next)node.hidden=next;};
  const setData=(node,key,value)=>{if(value==null){if(Object.hasOwn(node.dataset,key))delete node.dataset[key];}
    else if(node.dataset[key]!==String(value))node.dataset[key]=String(value);};
  const clean=[];const seen=new Set();
  for(const row of Array.isArray(rows)?rows:[]){
    if(clean.length>=100)break;
    if(typeof row?.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(row.anchor)||
      typeof row.name!=='string'||!row.name.trim()||seen.has(row.anchor))continue;
    // Include the qualified anchor and collision suffix in the display budget.
    seen.add(row.anchor);clean.push({key:row.anchor,label:row.name.trim().slice(0,320)});
  }
  const overviewSearch=brainOverviewSearchCandidates(rows,id=>memberName?.(id)||id)
    .filter(row=>row.kind!=='zone'&&clean.some(zone=>zone.key===row.zone));
  const rejectedOverview=new Set(),overviewKey=row=>JSON.stringify([row.zone,row.kind,row.id]);
  let registrySearch=[],registryPartial=false,registryStatus='',registryLoading=false,registryGeneration=0,registryExpiry=null;
  const currentOverview=()=>[...new Map([...overviewSearch,...registrySearch].map(row=>[overviewKey(row),row])).values()]
    .filter(row=>!rejectedOverview.has(overviewKey(row)));
  const view=elem('section','brain-galaxy brain-panel'), title=elem('h2','','Karte aller Habituszonen');
  title.id='ps-brain-map-heading';view.setAttribute('aria-labelledby',title.id);
  view.dataset.brainLayout=embedded?'mini':'primary';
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
  const cameraGroup=(name,buttons)=>{
    const group=elem('div','brain-camera-group');group.setAttribute('role','group');group.setAttribute('aria-label',name);
    for(const [action,label,face] of buttons)cameraButton(group,action,label,face);
    camera.append(group);
  };
  cameraGroup('Drehen',[['ArrowLeft','Links drehen','↶'],['ArrowRight','Rechts drehen','↷']]);
  cameraGroup('Zoom',[['-','Herauszoomen','−'],['+','Heranzoomen','+']]);
  cameraButton(camera,'reset','Ansicht zurücksetzen','Reset');
  cameraGroup('Neigen',[['ArrowUp','Nach oben neigen','↑'],['ArrowDown','Nach unten neigen','↓']]);
  const tagToggle=elem('label','brain-tag-toggle'),tagCheckbox=elem('input','');
  tagCheckbox.type='checkbox';tagCheckbox.checked=false;
  tagToggle.append(tagCheckbox,elem('span','','Tags anzeigen'));tagToggle.hidden=true;camera.append(tagToggle);
  const anatomyToggle=elem('label','brain-tag-toggle brain-anatomy-toggle'),anatomyCheckbox=elem('input',''),
    anatomyStatus=elem('p','brain-anatomy-status');
  anatomyCheckbox.type='checkbox';anatomyCheckbox.checked=false;
  anatomyToggle.append(anatomyCheckbox,elem('span','','Anatomische Kontur (neutrale Vorschau)'));anatomyToggle.hidden=true;
  anatomyStatus.setAttribute('role','status');anatomyStatus.hidden=true;
  if(!embedded)camera.append(anatomyToggle,anatomyStatus);
  let anatomyPreparation=null,anatomyDisabledByUser=false,overviewAnatomy=null,overviewReadySurface=null,overviewSymbolic=null,symbolicPaint=null,miniAnatomy=null;
  const symbolicOwnerCurrent=owner=>{try{return typeof owner==='function'&&owner()===true&&view.isConnected&&!view.hidden&&!doc.hidden&&doc.visibilityState!=='hidden';}catch{return false;}};
  const clearSymbolicPaint=()=>{
    const old=symbolicPaint;if(!old)return;symbolicPaint=null;applyAnatomicalPalette(null);
    if(old.note===anatomyStatus)anatomyStatus.hidden=true;else old.note?.remove();
  };
  const retireSymbolicAssignment=()=>{
    // Retire the pending preparation before any late result can paint.
    cancelAnatomyPreparation();overviewSymbolic=null;if(miniAnatomy?.presentation?.symbolicAssignmentOnly===true)miniAnatomy=null;clearSymbolicPaint();
  };
  const syncSymbolicAssignment=()=>{
    if(overviewSymbolic&&!symbolicOwnerCurrent(overviewSymbolic.overviewCurrent)||
       miniAnatomy?.presentation?.symbolicAssignmentOnly===true&&!symbolicOwnerCurrent(miniAnatomy.current)){retireSymbolicAssignment();return;}
    if(symbolicPaint&&(view.dataset.brainLevel!==symbolicPaint.level||symbolicPaint.level==='zone'&&zone?.key!==symbolicPaint.anchor))clearSymbolicPaint();
  };
  const paintSymbolicAssignment=(entries,note,level,anchor=null)=>{
    clearSymbolicPaint();applyAnatomicalPalette(entries);symbolicPaint={note,level,anchor};
  };
  const cancelAnatomyPreparation=()=>{const old=anatomyPreparation;anatomyPreparation=null;if(old){old.abort();onOverviewAnatomySettled?.();}};
  anatomyCheckbox.addEventListener('change',async()=>{
    anatomyDisabledByUser=!anatomyCheckbox.checked;overviewAnatomy=null;overviewReadySurface=null;retireSymbolicAssignment();
    delete stage.dataset.anatomyFullyBound;
    if(!scene||embedded||view.dataset.brainLevel!=='overview')return;
    cancelAnatomyPreparation();
    if(!anatomyCheckbox.checked){
      scene.setAnatomicalSurface(false);applyAnatomicalPalette(null);anatomyStatus.hidden=true;return;
    }
    const controller=new AbortController();anatomyPreparation=controller;
    const current=()=>anatomyPreparation===controller&&!controller.signal.aborted&&view.isConnected&&
      anatomyCheckbox.checked&&view.dataset.brainLevel==='overview'&&!!scene;
    anatomyStatus.hidden=false;anatomyStatus.textContent='Anatomische Kontur wird geladen …';
    let presentation=null;
    try{if(typeof prepareAnatomy==='function')presentation=await prepareAnatomy({signal:controller.signal,isCurrent:current});}catch{/* Neutral fallback. */}
    if(!current())return;
    if(presentation?.symbolicAssignmentOnly===true||presentation?.symbolicUnavailableOnly===true){
      const entries=brainSymbolicAssignmentEntries(presentation,rows);
      scene.setAnatomicalSurface(false);anatomyCheckbox.checked=false;
      if(entries&&symbolicOwnerCurrent(presentation.overviewCurrent)){
        overviewSymbolic=presentation;paintSymbolicAssignment(entries,anatomyStatus,'overview');
        anatomyStatus.hidden=false;anatomyStatus.textContent=brainSymbolicAssignmentText(presentation);
      }else{applyAnatomicalPalette(null);anatomyStatus.textContent='Anatomische Kontur nicht verfügbar. Symbolische Karte bleibt aktiv.';}
      cancelAnatomyPreparation();return;
    }
    scene.setAnatomicalSurface(true,result=>{
      if(!current())return;
      if(result==='loading')anatomyStatus.textContent='Anatomische Kontur wird geladen …';
      if(result==='ready'){
        applyAnatomicalPalette(presentation?.palette??null);
        // Palette alone may contain neutral placeholder colors. Hide duplicate
        // symbolic fills only when every currently presented zone has its own
        // verified anatomical slot and the real underlay drew successfully.
        const bindings=Array.isArray(presentation?.presenceSlots)?presentation.presenceSlots:[];
        const slots=new Map(bindings);
        const fullyBound=clean.length>0&&slots.size===clean.length&&bindings.length===slots.size&&
          clean.every(row=>Number.isInteger(slots.get(row.key))&&slots.get(row.key)>=0&&slots.get(row.key)<13)&&
          new Set(slots.values()).size===clean.length;
        stage.toggleAttribute('data-anatomy-fully-bound',fullyBound);
        overviewAnatomy=fullyBound&&stage.hasAttribute('data-anatomy-anchored')&&presentation?.overviewCurrent?.()===true?presentation:null;
        const canvases=stage.querySelectorAll('.brain-anatomy-underlay');
        overviewReadySurface=overviewAnatomy&&canvases.length===1?
          {presentation:overviewAnatomy,renderer:scene.anatomyRenderer,scope:scene.scope,canvas:canvases[0],load:scene.anatomyLoad,controller}:null;
        onOverviewAnatomySettled?.();
        anatomyStatus.textContent=presentation?
        (presentation.source==='shared'?'Anatomische Zonenfarben aus bestätigter gemeinsamer PilotSuite-Zuordnung':
          presentation.source==='shared-unavailable'?'Gemeinsame Zuordnung nicht bestätigt · neutrale Anatomie':
          presentation.source==='browser-session'?'Anatomische Zonenfarben aus aktueller Zonenliste (nur diese Sitzung, nicht gespeichert)':'Anatomische Zonenfarben aus bestätigter Browser-Zuordnung')+
          (presentation.presenceSlots?.length?' · Kräftigere Farbe = Anwesenheit gemeldet.':'')+
          (stage.hasAttribute('data-anatomy-anchored')?' · Zonenmarker auf zugeordneten Modellsegmenten; Geräte und Regelstruktur schematisch.':' · Knotenpositionen weiterhin symbolisch.')+
          ' HRA, Kristen Browne/Heidi Schlehlein (2023), CC BY 4.0 · DOI 10.48539/HBM929.XKCL.339.':
        'Neutrale Anatomie · Zonenpositionen weiterhin symbolisch. HRA, Kristen Browne/Heidi Schlehlein (2023), CC BY 4.0 · DOI 10.48539/HBM929.XKCL.339.';
      }
      if(result==='fallback'){overviewAnatomy=null;overviewReadySurface=null;delete stage.dataset.anatomyFullyBound;applyAnatomicalPalette(null);anatomyCheckbox.checked=false;anatomyStatus.textContent='Anatomische Kontur nicht verfügbar. Symbolische Karte bleibt aktiv.';cancelAnatomyPreparation();}
    },presentation);
  });
  const tagDisplays=[];
  const renderTagVisibility=()=>{
    for(const {pin,chip,line,labels} of tagDisplays){
      chip.hidden=line.hidden=!tagCheckbox.checked;
      if(tagCheckbox.checked)pin.setAttribute('aria-description','Tags: '+labels.join(', '));
      else pin.removeAttribute('aria-description');
    }
  };
  tagCheckbox.addEventListener('change',renderTagVisibility);
  const stage=elem('div','brain-figure');stage.tabIndex=0;stage.dataset.cameraZoom='anchored';if(!embedded)stage.dataset.brainPrimaryViewport='';stage.setAttribute('aria-label','Räumliche Ansicht der Habituszonen');
  if(!embedded)stage.dataset.cameraSemanticWheel='true';
  else{
    stage.dataset.anatomyMini='true';
    stage.setAttribute('aria-label','Räumliche Ansicht der ausgewählten Habitus-Zone');
    stage.setAttribute('aria-describedby','ps-mini-brain-map-help');
  }
  const svg=doc.createElementNS(svgNS,'svg');svg.setAttribute('class','brain-drawing');svg.setAttribute('aria-hidden','true');
  const objects=doc.createElementNS(svgNS,'g');objects.setAttribute('class','brain-objects');svg.append(objects);
  const regions=elem('div','native-brain-markers'), list=elem('ul','native-brain-list');
  const index=elem('details','brain-index');
  const indexTitle=elem('summary','','Elemente der Karte');
  const zoneSearch=elem('div','brain-zone-search');
  const searchLabel=elem('label',''),searchCaption=elem('span','','Zonen im Brain suchen'),searchInput=elem('input',''),
    searchClear=elem('button','secondary','Suche leeren'),searchRegistry=elem('button','secondary','Alle zugeordneten Zonen durchsuchen'),searchRegistryStatus=elem('p','brain-search-scope'),searchStatus=elem('p',''),
    searchHelp=elem('p','brain-search-scope'),searchResults=elem('ul','brain-search-results'),
    searchSelection=elem('p','brain-search-selection');
  searchResults.setAttribute('aria-label','Suchergebnisse im Brain');
  searchSelection.setAttribute('role','status');searchSelection.hidden=true;
  Object.assign(searchInput,{type:'search',autocomplete:'off',maxLength:96,placeholder:'Zonenname'});
  searchClear.type='button';searchStatus.setAttribute('role','status');
  searchRegistry.type='button';searchRegistry.hidden=!loadRegistrySearch;searchRegistryStatus.setAttribute('role','status');
  searchLabel.append(searchCaption,searchInput);zoneSearch.append(searchLabel,searchClear,searchRegistry,searchRegistryStatus,searchHelp,searchStatus,searchResults,searchSelection);
  searchInput.setAttribute('aria-describedby','ps-brain-search-scope');searchHelp.id='ps-brain-search-scope';
  zoneSearch.hidden=true;index.append(indexTitle,list);
  // Search and assistant share the Brain view, but not a provider payload.
  const assistantMode=elem('button','secondary','Styx im Brain öffnen'),assistantSlot=elem('section','brain-assistant'),
    assistantTitle=elem('h3','','Styx · Auskunft im Brain'),assistantBody=elem('div',''),
    assistantDraft=elem('button','secondary','Suchtext als lokale Frage übernehmen'),assistantClose=elem('button','secondary','Styx schließen');
  assistantMode.type=assistantDraft.type=assistantClose.type='button';assistantMode.hidden=embedded||!mountAssistant;
  assistantMode.setAttribute('aria-expanded','false');assistantMode.setAttribute('aria-controls','ps-brain-styx-assistant');
  assistantSlot.id='ps-brain-styx-assistant';assistantSlot.setAttribute('aria-label','Styx im Brain');assistantSlot.hidden=true;
  assistantTitle.tabIndex=-1;assistantSlot.append(assistantTitle,assistantDraft,assistantClose,assistantBody);zoneSearch.append(assistantMode);
  let assistant=null;
  const closeAssistant=(focus=false)=>{
    assistant?.dispose();assistant=null;assistantBody.replaceChildren();assistantSlot.hidden=true;
    assistantMode.setAttribute('aria-expanded','false');assistantMode.textContent='Styx im Brain öffnen';
    if(focus&&assistantMode.isConnected)assistantMode.focus({preventScroll:true});
  };
  const refreshAssistantDraft=()=>{assistantDraft.disabled=!assistant||!searchInput.value.trim();};
  assistantMode.onclick=()=>{
    if(!mountAssistant||embedded||!view.isConnected)return;
    if(!assistantSlot.hidden){closeAssistant(true);return;}
    assistantSlot.hidden=false;assistantMode.setAttribute('aria-expanded','true');assistantMode.textContent='Styx im Brain schließen';
    assistant=mountAssistant(assistantBody,()=>view.isConnected&&!assistantSlot.hidden);
    if(!assistant){assistantBody.textContent='Styx derzeit nicht verfügbar.';}
    refreshAssistantDraft();assistantTitle.focus({preventScroll:true});assistantTitle.scrollIntoView({block:'nearest'});
  };
  assistantClose.onclick=()=>closeAssistant(true);
  assistantDraft.onclick=()=>{if(assistant&&view.isConnected&&!assistantSlot.hidden)assistant.setDraft(searchInput.value.trim());};
  const legend=elem('section','brain-legend');
  legend.setAttribute('aria-label','Legende der Karte');
  const legendList=elem('ul','brain-legend-list');
  const legendStatus=elem('p','brain-legend-status','Keine Verbindungen in diesem Kartenausschnitt eingezeichnet.');
  const legendRows=[];
  // Only explain what the existing renderer actually draws; opening the help
  // discloses all supported examples without asserting they are now active.
  for(const [kind,label,selector] of [
    ['configured','Nur konfiguriert','.brain-configured-edge'],
    ['association','Konfigurierter Bedingungs- oder Helferbezug · keine Ausführung bestätigt','.brain-rule-association'],
    ['pulse','Sensorwert geändert','.brain-live-input-pulse'],
    ['verified-history','Historisch belegter Regelweg','.brain-verified-history'],
    ['verified','Neu bestätigter Regelweg','.brain-verified-edge.brain-verified-live,.brain-verified-live .brain-verified-edge'],
    ['active-path','Pfad läuft','.brain-running-path'],
    ['stock-effect','Regel beendet · aktueller HA-Nachlauf und Ziel im selben Laufkontext','.brain-current-effect-path'],
    ['stock-wait','Wartepfad beim Lesen belegt · kurze Momentaufnahme','.brain-stock-wait-read-path'],
    ['stock-wait-false','Bedingung beim Lesen nicht erfüllt · Sonst-Zweig erreicht','.brain-stock-wait-condition-false'],
    ['overview-current','Umrandeter Zonenpunkt · belegter aktueller Pfad','[data-overview-current-path]'],
    ['timer','Nachlauf aktiv','.brain-timer-active'],
    ['target','Ziel aus Regelspur','.brain-resolved-target'],
    ['manual','Manueller Modus · Licht an','.brain-manual-path'],
  ]){
    const sample=elem('span','brain-legend-sample');sample.setAttribute('aria-hidden','true');
    const item=elem('li','brain-legend-'+kind);item.hidden=true;item.dataset.legendKind=kind;
    item.append(sample,elem('span','',label));legendList.append(item);
    legendRows.push({selector,item});
  }
  const legendHelp=elem('details','brain-legend-help');
  legendHelp.append(elem('summary','','Was bedeutet das?'),
    elem('p','','Hier erscheinen alle unterstützten Beispielzeichen, auch wenn sie in der aktuellen Karte nicht eingezeichnet sind.'),
    elem('p','','💡 Licht · 🔌 bestätigte Steckdose · ⏻ Schalter · 🔊 Mediengerät · 📷 Kamera · 🌡 Temperatur · ☀ Helligkeit. Symbole benennen den Typ, nicht den Schaltzustand.'),
    elem('p','','Die Farbe kennzeichnet die Zone. Eine kräftigere Segmentfarbe zeigt gemeldete Anwesenheit. Ein umrandeter Zonenpunkt zeigt einen belegten laufenden Pfad.'),
    elem('p','','Eine gestrichelte Kontur einer symbolischen Zonenfläche zeigt denselben belegten laufenden Pfad, auch wenn der Zonenpunkt gerade nicht sichtbar ist.'),
    elem('p','','Ein aktiver Nachlauf ist ein von Home Assistant gemeldeter Timer. Er zeigt nicht, welche Regel ihn gestartet hat oder ob ein Gerät reagiert hat.'),
    elem('p','','Ein laufender Pfad verbindet einen belegten Regellauf mit dem aktiven Nachlauf und demselben eingeschalteten Gerät. Die Pfadnummer am Regelknoten verweist auf dieselbe Nummer in der Liste.'),
    elem('p','','Die direkte App-Regelwirkung zeigt nur den aktuell von Home Assistant gemeldeten Nachlauf und das eingeschaltete Ziel im selben belegten, abgeschlossenen Laufkontext. Sie bestätigt keine laufende Regel und keine physische Gerätewirkung.'),
    elem('p','','Der Wartepfad zeigt nur die beim Lesen belegten Auslöser, Bedingungen und den erreichten noch offenen Wartepfad. Die kurze Momentaufnahme bestätigt keine danach ausgeführte Zielaktion. Eine gesonderte Linie bezeichnet eine nicht erfüllte Bedingung im erreichten Sonst-Zweig.'),
    elem('p','','Das gelbe Läuft-Abzeichen zeigt nur aktuell von Home Assistant gemeldete Regeldurchläufe. Es bestätigt weder ihre Ursache noch einen Regelpfad oder eine Gerätewirkung.'),
    elem('p','','Eine gedämpfte gestrichelte Regelspur zeigt einen historischen Schritt; eine durchgehende hervorgehobene Regelspur wurde neu bestätigt. Keine der beiden bestätigt den aktuellen Gerätezustand. Auch ein Ziel aus der Regelspur bestätigt für sich noch keine Gerätewirkung.'),
    elem('p','','Die kurz gestrichelte Linie für den manuellen Modus zeigt nur: Der zugeordnete Helfer und die Leuchte sind eingeschaltet. Sie zeigt weder eine Person noch die Ursache des Einschaltens.'),
    elem('p','','Die Raute am Regelknoten zeigt eine konfigurierte Bedingung, aber keinen belegten Stopp oder dessen Ursache.'),
    elem('p','','Bei dicht stehenden Knoten kann der Pfeil oder die Linie aus dieser Perspektive entfallen. Die belegten Pfade bleiben in der Liste; eine Pfadnummer am Regelknoten bezeichnet die zugeordnete laufende Regel, nicht die sichtbare Geometrie.'));
  const refreshLegend=()=>{
    let shown=0;
    for(const {selector,item} of legendRows){
      const overview=item.dataset.legendKind==='overview-current';
      const drawn=overview?!zone&&!!regions.querySelector(selector):
        [...svg.querySelectorAll(selector)].some(shape=>shape.localName!=='path'||!!shape.getAttribute('d')?.trim());
      const hidden=overview&&!!zone||!drawn&&!legendHelp.open;
      if(item.hidden!==hidden)item.hidden=hidden;
      if(drawn)shown++;
    }
    const hidden=shown>0||legendHelp.open;
    if(legendStatus.hidden!==hidden)legendStatus.hidden=hidden;
    const note=mapActions.querySelector('[data-brain-coverage-known]');
    if(note){
      // Dense pages consist exclusively of the exact configured association
      // pairs. Unpainted pairs remain in their accessible relation list.
      const drawn=scene&&!mapFailed&&!stage.hidden?[...svg.querySelectorAll('.brain-rule-association')].filter(shape=>!!shape.getAttribute('d')?.trim()).length:null;
      const text=brainCoverageLinkSummary(Number(note.dataset.brainCoverageKnown),Number(note.dataset.brainCoverageOther),drawn);
      if(note.textContent!==text)note.textContent=text;
    }
  };
  legendHelp.addEventListener('toggle',refreshLegend);
  legend.append(legendStatus,legendList,legendHelp);
  const crumbs=elem('nav','native-brain-crumbs');crumbs.setAttribute('aria-label','Brain-Zoomstufe');
  const sceneSearchSlot=elem('section','brain-selection-controls ps-brain-scene-search');
  sceneSearchSlot.hidden=true;sceneSearchSlot.setAttribute('aria-label','Ausgewählte Szene');
  const controls=elem('div','brain-selection-controls'), instructions=elem('p',''), detail=elem('section','brain-selection-detail');
  if(embedded)instructions.id='ps-mini-brain-map-help';
  const mapActions=elem('div','brain-map-actions');
  const ruleReceiptNote=elem('p','brain-timer-note brain-rule-receipt-note');ruleReceiptNote.hidden=true;
  const verifiedLane=elem('section','brain-active-timers brain-verified-lane'),
    verifiedHeading=elem('h3','','Letzte belegte Läufe'),verifiedPath=elem('ul','');
  let recentReceipts=null,activePaths=[],activePathsTimeout=null,activePathsScheduledFor=null,activePathsLease=0,activePathsDeadline=0,activePathStatus='unavailable',activePathsStartup=false;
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
  // Keep the selected completed proof readable above the Full map, even when
  // its points are on another page or the 3D canvas has fallen back to a list.
  const completedRunCue=elem('button','brain-completed-run-cue');completedRunCue.type='button';completedRunCue.hidden=true;
  completedRunCue.setAttribute('aria-description','Öffnet den belegten Regelschritt. Kein Nachweis einer Gerätewirkung.');
  let completedCueProof=null;
  const completedCueScopeCurrent=()=>{
    try{return !embedded&&!!zone&&!selected&&!selectedDevice&&!selectedSensor&&view.isConnected&&!view.hidden&&
      view.dataset.brainLevel==='zone'&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      typeof selectionScopeCurrent==='function'&&selectionScopeCurrent(zone.key)===true;}
    catch{return false;}
  };
  const clearCompletedRunCue=(restoreFocus=true)=>{
    const focused=scope.activeElement===completedRunCue;
    completedCueProof=null;if(completedRunCue.onclick)completedRunCue.onclick=null;setHidden(completedRunCue,true);
    if(completedRunCue.textContent)completedRunCue.textContent='';if(Object.hasOwn(completedRunCue.dataset,'proof'))delete completedRunCue.dataset.proof;
    if(restoreFocus&&focused&&completedCueScopeCurrent())focusMapOrList(true);
  };
  const currentCompletedRunCue=()=>completedCueScopeCurrent()?
    brainCompletedRunCueTarget(zone.key,receipt,recentReceipts,rules,Date.now(),performance.now()):null;
  const renderCompletedRunCue=()=>{
    const target=currentCompletedRunCue();
    if(!target){clearCompletedRunCue();return;}
    const label=(target.pathOnly?(target.fresh?'Neu beobachteter Regelpfad: ':'Belegter Regelpfad: '):
      (target.fresh?'Neu beobachteter Schritt: ':'Belegter Schritt: '))+target.rule.name+
      (target.pathOnly?' · Pfad zu Schritt ':' · Schritt ')+(target.index+1)+' öffnen';
    const description=target.pathOnly?'Öffnet den belegten Regelpfad. Konfiguration des Laufs und Gerätewirkung nicht bestätigt.':
      'Öffnet den belegten Regelschritt. Kein Nachweis einer Gerätewirkung.';
    // Keep an unchanged button and handler stable across ordinary State ticks.
    if(completedRunCue.textContent!==label)completedRunCue.textContent=label;
    if(completedRunCue.getAttribute('aria-description')!==description)completedRunCue.setAttribute('aria-description',description);
    const proof=target.fresh?'observed':'historical';
    if(completedRunCue.dataset.proof!==proof)completedRunCue.dataset.proof=proof;
    setHidden(completedRunCue,false);
    if(completedCueProof&&['receipt','run','rule','step','index','fresh','pathOnly'].every(key=>completedCueProof[key]===target[key]))return;
    completedCueProof=target;
    completedRunCue.onclick=()=>{
      if(completedCueProof!==target||!completedRunCue.isConnected||completedRunCue.hidden||!view.contains(completedRunCue)||!completedRunCue.getClientRects().length)return;
      const current=currentCompletedRunCue();
      if(!current||!['receipt','run','rule','step','index','pathOnly'].every(key=>current[key]===target[key])){renderCompletedRunCue();return;}
      showRule(current.rule,null,null,current.step.path);
    };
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
  let scene, mapFailed=false, zone=null, rules=[], sensors=[], lights=[], fans=[], lightPage=0, selected=null, selectedSensor=null, page=0, sensorPage=0, stepPage=0,
    receipt=null, links=null, configurationLinks=[], traceTargets=[], timerKeys=new Set(), activeTimerKey='', currentNodes=[], previous=new Map(), latestStates=null;
  const presenceArrival=brainPresenceArrivalPulse(doc,pin=>!mapFailed&&view.isConnected&&stage.isConnected&&!view.hidden&&!stage.hidden&&regions.contains(pin));
  const lightRows=new Map(),deviceStateRows=new Map();
  const liveRows=new Map(),overviewRows=new Map(),cameraBookmarks=new Map(),stepProofLabels=new Map();
  // These spans belong only to this mounted presentation. Keep exact node
  // identities until the existing reset/dispose paths retire them, even if a
  // marker or row was moved outside its original connected slot meanwhile.
  const reportedRunningNodes=new Set();
  let denseProjection=null,denseMode=null,denseReady=false,denseWithdrawn=false;
  let countdownTick=null,ruleListReturn=null;
  let passiveTimerSnapshot=null,passiveTimerIdentities=null,passiveTimerSection=null;
  const liveTimerPins=new Map();let liveTimerEdges=[];
  const passiveTimerRows=new Map(),passiveTimerWithdrawn=new Set();
  const searchKey=brainSearchKey;
  function currentSearchCandidates(){
    const roster=clean.map(row=>({anchor:row.key,name:row.label}));
    if(!zone){checkPassiveStatus([]);return [...brainSearchCandidates(roster),...currentOverview()];}
    const names=new Map([...sensors,...lights].map(row=>[row.entity,row.name]));
    const named=id=>({entity:id,name:names.get(id)||memberName?.(id)||id});
    const helpers=scopedSearchRuleBindings.filter(row=>scopedSearchRuleBindings.filter(item=>item.helper===row.helper).length===1);
    const helperIds=new Set(helpers.map(row=>row.helper)),sceneIds=new Set(scopedScenes.map(row=>row.entity));
    // The complete map/index already admits these exact typed standalone
    // names passively. Selecting their zone must not lose them from search.
    // Keep active card/helper labels and concrete inventory authoritative.
    const passive=scopedStandaloneInventory.size&&denseScopeCurrentForInventory(zone.key)?
      [...scopedStandaloneInventory].filter(([id])=>!scopedConcrete.has(id)&&!helperIds.has(id)&&!sceneIds.has(id))
        .map(([entity,name])=>({entity,name})):[];
    const current=brainSearchCandidates(roster,[{anchor:zone.key,rules,
      members:[...scopedConcrete].filter(id=>!id.startsWith('scene.')&&!helperIds.has(id)).map(named)
        .concat(scopedScenes.map(row=>({entity:row.entity,name:row.name})),helpers.map(row=>({entity:row.helper,name:row.name})),passive),
      devices:scopedDevices.map(row=>({...row,entities:row.entities.filter(id=>!id.startsWith('scene.')&&!helperIds.has(id))})),
      players:scopedPlayers,cameras:scopedCameras}]);
    // The newly read zone supersedes all overview hints for that zone.
    // A passive Original can confirm an existing registry hit even though
    // the player is intentionally absent from the command and map scopes.
    const hints=currentOverview(),services=passiveServiceHits(hints);
    checkPassiveStatus(services);
    return [...current,...services,...hints.filter(row=>row.zone!==zone.key)];
  }
  function passiveServiceHits(hints){
    if(!zone||embedded||typeof mediaSiblingScope!=='function'||!denseScopeCurrentForInventory(zone.key))return [];
    const wanted=new Set(hints.filter(row=>row.zone===zone.key&&row.kind==='entity'&&
      /^(media_player|vacuum)\.[a-z0-9_]{1,128}$/.test(row.id)&&!scopedConcrete.has(row.id)&&
      !scopedStandaloneInventory.has(row.id)).map(row=>row.id));
    if(!wanted.size)return [];
    const {scope,entities}=mediaSiblingScope(zone.key,true)??{};
    const originals=scope?.original_inventory,labels=scope?.label_membership;
    if(originals?.schema!=='pilotsuite/workspace-originals/1'||originals.anchor!==zone.key||
       ![originals,labels].every(data=>data?.truncated===false&&Array.isArray(data.items)&&data.items.length<=512))return [];
    const membership=new Map(),seen=new Set(),ids=new Set(),result=[];
    for(const row of labels.items){
      if(!row||membership.has(row.entity))return [];
      membership.set(row.entity,row);
    }
    for(const item of originals.items){
      if(!item||seen.has(item.entity)||ids.has(item.registry_id))return [];
      const {entity:id,registry_id,relation,name}=item;
      seen.add(id);ids.add(registry_id);
      if(!wanted.has(id)||!['shared_service','service_zone'].includes(relation)||
         typeof registry_id!=='string'||!/^[a-f0-9]{32}$/.test(registry_id))continue;
      const assignment=membership.get(id),tags=assignment?.label_ids;
      if(assignment?.relation!==relation||!Array.isArray(tags)||tags.length!==1||
         typeof tags[0]!=='string'||!tags[0]||tags[0]==='habitus_zone')continue;
      // An App registry watch can attest the selected read without shipping
      // display rows. If HA supplies those rows, conflicting identities veto.
      if(entities){
        const owner=entities[zone.key],row=entities[id];
        if(![owner,row].every(entry=>entry&&!entry.disabled&&!entry.disabled_by&&!entry.hidden&&!entry.hidden_by&&
           Array.isArray(entry.labels)&&entry.labels.includes(tags[0]))||
           owner.entity_id!==zone.key||!owner.labels.includes('habitus_zone')||row.entity_id!==id||
           ['id','registry_id'].some(key=>(Object.hasOwn(row,key)&&row[key]!==registry_id)||
             (Object.hasOwn(owner,key)&&scope.visual_id!=='registry:'+owner[key])))continue;
      }
      const label=typeof name==='string'&&name.trim()&&name.length<=160&&!/[\x00-\x1f\x7f]/.test(name)?name.trim():id;
      const hit={zone:zone.key,zoneName:zone.label,kind:'entity',id,label,
        serviceHint:relation==='shared_service'?'In mehreren Zonen genutzt':'Dieser Zone zugeordnet'};
      passiveProofs.set(hit,{scope,registry_id,tag:tags[0],owner:scope.visual_id});
      result.push(hit);
    }
    return result;
  }
  // Keep the read identity private. A retained passive result cannot become
  // a drill, a device card or a replacement read with the same entity ID.
  const passiveProofs=new WeakMap(),deviceHints=new WeakMap();
  // Only a complete registry hint may nominate a player, never grant its Original.
  function rememberMediaHints(hints,data){
    if(data.partial!==false)return;
    for(const hint of hints){
      if(hint.kind!=='device')continue;
      const scopes=data.scopes.filter(s=>s.anchor===hint.zone);
      if(scopes.length!==1||scopes[0].devices.length>128)continue;
      const groups=scopes[0].devices.filter(d=>d?.id===hint.id),ids=groups[0]?.entities;
      if(groups.length!==1||!Array.isArray(ids)||ids.length>128)continue;
      const players=ids.filter(id=>typeof id==='string'&&id.startsWith('media_player.'));
      if(!players.length)continue;
      const [id]=players;
      deviceHints.set(hint,players.length===1&&/^media_player\.[a-z0-9_]{1,128}$/.test(id)&&
        scopes[0].devices.filter(d=>Array.isArray(d?.entities)&&d.entities.includes(id)).length===1&&
        scopes[0].members.filter(r=>r?.entity===id).length===1?id:null);
    }
  }
  let passiveStatus=null;
  function samePassiveRead(a,b){
    const x=passiveProofs.get(a),y=passiveProofs.get(b);
    return !!x&&!!y&&a.zone===b.zone&&a.id===b.id&&x.scope===y.scope&&
      x.registry_id===y.registry_id&&x.tag===y.tag&&x.owner===y.owner;
  }
  function clearPassiveStatus(){passiveStatus?.original?.remove();passiveStatus=null;}
  function checkPassiveStatus(hits){
    if(!passiveStatus)return;
    const status=passiveStatus,{hit,text,access}=status;
    // Observe the existing local receipt even if the invalidation also
    // removed its search hit, before disposing the old physical button.
    const available=!access||access.current()===true;
    if(passiveStatus!==status)return;
    if(searchSelection.hidden||searchSelection.textContent!==text){clearPassiveStatus();return;}
    if((!status.deviceCurrent||available&&status.deviceCurrent())&&
       hits.some(row=>samePassiveRead(hit,row)&&hit.serviceHint===row.serviceHint&&hit.label===row.label)){
      if(!available){status.original?.remove();status.original=null;status.access=null;}
      return;
    }
    clearPassiveStatus();
    searchSelection.hidden=true;searchSelection.textContent='';
  }
  function showPassiveHit(row,deviceCurrent=null){
    const fresh=passiveServiceHits(currentOverview()).find(hit=>hit.id===row.id&&hit.zone===row.zone);
    if(!fresh||!samePassiveRead(row,fresh))return;
    const text=fresh.label+' · '+fresh.serviceHint+' · Kein eigener Kartenpunkt.';
    passiveStatus={hit:fresh,text,deviceCurrent};
    searchSelection.textContent=text;
    searchSelection.hidden=false;mountPassiveOriginal(passiveStatus);
  }
  function mountPassiveOriginal(status){
    const {hit,text}=status;
    // Only the Native host can supply this dedicated passive receipt path.
    // Never use the ordinary Original or media-control callbacks here.
    if(typeof preparePassiveOriginal!=='function'||selected||selectedDevice||selectedSensor||!hit.id.startsWith('media_player.')||hit.serviceHint!=='In mehreren Zonen genutzt')return;
    const access=preparePassiveOriginal(hit.zone,hit.id,passiveProofs.get(hit));
    if(access?.current()!==true)return;
    const generation=searchGeneration;
    let pending=false;
    const current=()=>passiveStatus===status&&view.isConnected&&generation===searchGeneration&&zone?.key===hit.zone&&
      !selected&&!selectedDevice&&!selectedSensor&&!searchSelection.hidden&&searchSelection.textContent===text&&
      open.isConnected&&!open.closest('[hidden]')&&open.getClientRects().length>0&&access.current()===true&&
      (!status.deviceCurrent||status.deviceCurrent())&&
      passiveServiceHits(currentOverview()).some(row=>samePassiveRead(hit,row)&&row.serviceHint===hit.serviceHint&&row.label===hit.label);
    const open=button(zoneSearch,'Home-Assistant-Original öffnen',async()=>{
      if(pending||!current())return;
      pending=true;open.disabled=true;
      try{if(!await access.open(open,current)&&passiveStatus===status){clearPassiveStatus();searchSelection.hidden=true;searchSelection.textContent='';}}
      finally{pending=false;if(current())open.disabled=false;}
    });
    open.dataset.brainPassiveOriginal='';searchSelection.after(open);
    status.original=open;status.access=access;
  }
  let searchGeneration=0,focusInventorySearch=null;
  // Shared guarded zone arrival for search and ordinary deliberate selection.
  function flyToArrivedZone(anchor,generation,manual,requireAuthority=false){
    const current=()=>generation===searchGeneration&&view.isConnected&&zone?.key===anchor&&
      !selected&&!selectedDevice&&!selectedSensor&&(scene?.manualCameraRevision??0)===manual&&
      (!requireAuthority||selectionScopeCurrent?.(anchor)===true);
    if(current())scene?.flyTo(null,{current});
  }
  const searchResultKeys=new WeakMap();
  function clearSceneSearchCard(){
    const wasOpen=!sceneSearchSlot.hidden;sceneSearchSlot.hidden=true;sceneSearchSlot.replaceChildren();
    if(wasOpen)clearSearchSelection();
  }
  function cancelSearchFlight(){searchGeneration++;scene?.cancelFlight();clearSceneSearchCard();}
  function clearSearchSelection(){
    clearPassiveStatus();
    for(const node of regions.querySelectorAll('[data-brain-search-hit]'))delete node.dataset.brainSearchHit;
    searchSelection.hidden=true;searchSelection.textContent='';
  }
  function locateSearchResult(target){
    if(embedded||!view.isConnected)return;
    let row=currentSearchCandidates().find(value=>value.zone===target.zone&&value.kind===target.kind&&value.id===target.id);
    if(!row||target.serviceHint&&!samePassiveRead(target,row)||
      row.kind==='device'&&row!==target&&(deviceHints.has(target)||deviceHints.has(row)))return;
    const wasDense=!!denseMode&&!selected&&!selectedDevice&&!selectedSensor;denseMode=null;
    if(wasDense){
      const initialZone=zone,initialGeneration=searchGeneration,initialInventory=scopedStandaloneInventory;
      drawLevel(false);
      // The dense redraw can retire the entire scope synchronously. A
      // retained search result must not become a fresh cross-zone drill.
      if(!view.isConnected||zone!==initialZone||searchGeneration!==initialGeneration||scopedStandaloneInventory!==initialInventory)return;
      const fresh=currentSearchCandidates().find(value=>value.zone===row.zone&&value.kind===row.kind&&value.id===row.id&&value.label===row.label&&value.zoneName===row.zoneName);
      if(!fresh)return;row=fresh;
    }
    cancelSearchFlight();const generation=searchGeneration,manual=scene?.manualCameraRevision??0;
    searchInput.value='';clearSearchSelection();refreshSearch(false);
    if(row.kind==='zone'){
      const arrived=()=>flyToArrivedZone(row.zone,generation,manual);
      if(zone?.key===row.zone){showZone(zone.key,rules,sensors,true,true);arrived();}
      else Promise.resolve(onDrill(row.zone)).then(arrived,()=>{});
      return;
    }
    if(!zone||zone.key!==row.zone){
      // A cross-zone overview result is only a hint. Reuse the normal
      // deliberate zone drill, then require exactly the fresh visible
      // membership before highlighting. No extra per-zone scan or retry.
      Promise.resolve(onDrill(row.zone)).then(()=>{
        if(generation!==searchGeneration||!view.isConnected||zone?.key!==row.zone||
          selected||selectedSensor||selectedDevice||(scene?.manualCameraRevision??0)!==manual)return;
        const hits=currentSearchCandidates(),fresh=hits.find(value=>value.zone===row.zone&&value.kind===row.kind&&value.id===row.id);
        if(fresh)locateSearchResult(fresh);
        else if(row.kind==='device'&&deviceHints.has(row)){
          if(!currentOverview().includes(row))return;
          const id=deviceHints.get(row),hit=hits.find(h=>h.zone===row.zone&&h.kind==='entity'&&h.id===id&&h.serviceHint==='In mehreren Zonen genutzt');
          if(hit){
            const {scope}=passiveProofs.get(hit),{entities}=mediaSiblingScope(row.zone,true)??{};
            const own=(obj,key)=>obj&&!Array.isArray(obj)&&Object.getOwnPropertyDescriptor(obj,key)?.value,entry=own(entities,id);
            const deviceCurrent=()=>{
              const live=mediaSiblingScope(row.zone,true),items=scope.original_inventory?.items;
              if(entry&&deviceHints.get(row)===id&&currentOverview().includes(row)&&live?.scope===scope&&
                 live.entities===entities&&own(entities,id)===entry&&own(entry,'device_id')===row.id&&
                 Array.isArray(items)&&items.length<=512&&items.filter(item=>item?.relation==='shared_service'&&
                   typeof item.entity==='string'&&item.entity.startsWith('media_player.')&&
                   own(own(entities,item.entity),'device_id')===row.id).length===1)return true;
              deviceHints.set(row,null);return false;
            };
            if(deviceCurrent())return showPassiveHit(hit,deviceCurrent);
          }
          searchSelection.textContent='Kein eindeutiger Gerätetreffer. Bitte nach der Entität suchen.';searchSelection.hidden=false;
        }
        else{rejectedOverview.add(overviewKey(row));refreshSearch();searchSelection.textContent='Zuordnung nicht mehr bestätigt. Kein Punkt ausgewählt.';searchSelection.hidden=false;}
      },()=>{});
      return;
    }
    if(row.serviceHint)return showPassiveHit(row);
    if(row.kind==='rule'){
      const rule=rules.find(value=>value.entity===row.id);
      if(rule){showRule(rule);scene?.frameScope();}
      return;
    }
    if(row.kind==='entity'&&row.id.startsWith('input_number.')){
      const bindings=scopedSearchRuleBindings.filter(value=>value.helper===row.id);
      if(bindings.length>1){
        searchSelection.textContent='Original-Helfer ist in mehreren Regeln belegt. Bitte die gewünschte Automation auswählen.';searchSelection.hidden=false;return;
      }
      if(bindings.length===1){
        const binding=bindings[0],matches=rules.filter(rule=>rule.entity===binding.rule);
        if(matches.length!==1)return;
        showRule(matches[0],null,null,binding.kind==='afterrun_minutes'?binding.path:null);
        const key=binding.kind==='percent_trigger'?binding.helper:'helper:'+binding.helper;
        const pins=[...regions.querySelectorAll('[data-node-type="helper"]')].filter(el=>el.dataset.brainKey===key);
        const flying=pins.length===1&&!stage.hidden&&scene?.flyTo(key);
        if(pins.length===1&&!stage.hidden&&(!pins[0].hidden||flying)){
          pins[0].dataset.brainSearchHit='';stage.focus({preventScroll:true});stage.scrollIntoView({block:'nearest'});
          searchSelection.textContent=binding.name+' · Original-Helfer in '+binding.ruleName+' markiert.';
        }else{
          const entries=[...list.querySelectorAll('[data-brain-helper-entry]')].filter(el=>el.dataset.brainHelperEntry===key);
          if(entries.length===1){index.open=true;entries[0].focus({preventScroll:true});entries[0].scrollIntoView({block:'nearest'});
            searchSelection.textContent=binding.name+' · Original-Helfer in '+binding.ruleName+' gefunden.';}
          else{focusMapOrList(true);searchSelection.textContent=binding.ruleName+' geöffnet. Kein eindeutiger sichtbarer Helferpunkt.';}
        }
        searchSelection.hidden=false;return;
      }
    }
    const passive=row.kind==='entity'&&!scopedConcrete.has(row.id)&&!scopedScenes.some(value=>value.entity===row.id)&&
      scopedStandaloneInventory.has(row.id),passiveInventory=passive?scopedStandaloneInventory:null,
      passiveName=passiveInventory?.get(row.id)??null;
    const passiveCurrent=()=>generation===searchGeneration&&view.isConnected&&zone?.key===row.zone&&
      !selected&&!selectedDevice&&!selectedSensor&&scopedStandaloneInventory===passiveInventory&&passiveInventory?.get(row.id)===passiveName&&
      denseScopeCurrentForInventory(row.zone);
    if(row.kind==='entity'&&row.id.startsWith('scene.')&&!passive){
      const matches=scopedScenes.filter(value=>value.entity===row.id);
      if(matches.length!==1||!mountSceneCard)return;
      if(selected||selectedDevice||selectedSensor)showZone(zone.key,rules,sensors,false,true);
      const anchor=zone.key,original=matches[0];
      scene?.flyTo(null);sceneSearchSlot.hidden=false;
      const heading=elem('h3','','Szene in '+zone.label);heading.tabIndex=-1;sceneSearchSlot.append(heading);
      button(sceneSearchSlot,'Zurück zur Zonenkarte',()=>{clearSceneSearchCard();focusMapOrList(true);});
      const current=()=>view.isConnected&&!sceneSearchSlot.hidden&&heading.isConnected&&zone?.key===anchor&&
        scopedScenes.includes(original)&&!selected&&!selectedDevice&&!selectedSensor;
      if(!mountSceneCard(anchor,original,sceneSearchSlot,current)){clearSceneSearchCard();return;}
      heading.focus({preventScroll:true});heading.scrollIntoView({block:'nearest'});
      searchSelection.textContent=row.label+' · bestätigte Szene der Zone geöffnet. Nicht gestartet.';searchSelection.hidden=false;
      return;
    }
    // Locate, never click a marker. Sensor focus would trigger history;
    // a camera device may request a still on opening. Search does neither.
    let key=row.id,associated=null;
    if(row.kind==='device')key='device:'+row.id;
    else{
      const sensorIndex=sensors.findIndex(value=>value.entity===row.id),
        lightIndex=lights.findIndex(value=>value.entity===row.id);
      if(sensorIndex>=0)sensorPage=Math.floor(sensorIndex/6);
      if(lightIndex>=0)lightPage=Math.floor(lightIndex/4);
      const groups=passive?[]:scopedDevices.filter(value=>value.entities.includes(row.id));
      if(groups.length===1)associated=groups[0];
    }
    if(selected||selectedDevice||selectedSensor)showZone(zone.key,rules,sensors,false,true);
    else drawLevel(false);
    if(passive&&!passiveCurrent())return;
    const find=key=>[...regions.querySelectorAll('[data-brain-key]')].find(node=>node.dataset.brainKey===key);
    // A previous camera pan can hide a known exact projected node. Ask the
    // renderer to locate that node rather than guessing a different target.
    let pin=find(key),flying=pin&&!stage.hidden&&scene?.flyTo(key,passive?{current:passiveCurrent}:undefined);
    if((!pin||pin.hidden&&!flying)&&associated){key='device:'+associated.id;pin=find(key);flying=pin&&!stage.hidden&&scene?.flyTo(key);}
    if(pin&&!stage.hidden&&(!pin.hidden||flying)){
      pin.dataset.brainSearchHit='';stage.focus({preventScroll:true});stage.scrollIntoView({block:'nearest'});
      searchSelection.textContent=associated&&key==='device:'+associated.id?
        row.label+' · zugehöriges Gerät '+associated.name+' auf der Karte markiert.':
        row.label+' · auf der Karte markiert.';
    }else{
      const deviceKey=row.kind==='device'?row.id:associated?.id;
      const item=deviceKey&&[...controls.querySelectorAll('[data-brain-search-device]')].find(el=>el.dataset.brainSearchDevice===deviceKey);
      if(item){
        item.parentElement.open=true;item.open=true;item.querySelector('summary')?.focus({preventScroll:true});
        item.scrollIntoView({block:'nearest'});
        searchSelection.textContent=row.label+' · in der Geräteliste gefunden.';
      }else if(focusInventorySearch?.(row.id)===true){
        searchSelection.textContent=row.label+' · in der Entitätenliste gefunden.';
      }else{
        focusMapOrList(true);
        searchSelection.textContent=row.label+' · in '+row.zoneName+' gefunden, in diesem Kartenausschnitt kein eindeutiger sichtbarer Punkt.';
      }
    }
    searchSelection.hidden=false;
  }
  function refreshSearch(retainResultFocus=true){
    if(embedded)return;
    const active=retainResultFocus?searchResults.getRootNode().activeElement:null;
    const focusedKey=searchResultKeys.get(active);
    let focusedResult=null;
    zoneSearch.hidden=false;searchRegistry.disabled=registryLoading||!searchKey(searchInput.value).trim();refreshAssistantDraft();
    searchCaption.textContent=zone||overviewSearch.length||loadRegistrySearch?'Brain durchsuchen':'Zonen im Brain suchen';
    searchInput.placeholder=zone||overviewSearch.length||loadRegistrySearch?'Name, Gerät, Entität oder Automation':'Zonenname';
    searchHelp.textContent=registryStatus==='ready'?
      'Zuordnungsindex der lesbaren, direkt gelabelten Entitäten und Geräte. Andere Treffer werden beim Öffnen erneut geprüft; kein vollständiger Hausbestand.':zone||overviewSearch.length?
      'Alle geladenen Zonennamen, bekannte Einträge der Übersicht und die bestätigten Geräte, Entitäten und Automationen der geöffneten Zone. Andere Treffer werden beim Öffnen erneut geprüft; kein vollständiger Hausbestand.':
      'Alle geladenen Habituszonen. Öffne eine Zone, um dort Geräte, Entitäten und Automationen zu suchen.';
    const terms=searchKey(searchInput.value).trim().split(/\s+/).filter(Boolean),forms=brainSearchTerms(searchInput.value);
    let matches=0;
    for(const entry of overviewRows.values()){
      entry.row.hidden=!forms.every(spellings=>spellings.some(term=>entry.searchName.includes(term)));
      if(!entry.row.hidden)matches++;
    }
    searchClear.hidden=!searchInput.value;
    searchResults.replaceChildren();searchResults.hidden=!terms.length;
    const candidates=currentSearchCandidates(),found=resolveBrainSearch(candidates,searchInput.value);
    searchStatus.textContent=!zone&&(!terms.length||!currentOverview().length)?(matches?matches+' von '+overviewRows.size+' Zonen in der Liste':'Keine passende Zone in der Liste.'):
      !terms.length?'Suche im geladenen Bereich.':found.total?
      found.total+' Treffer'+(found.total>found.items.length?' · erste '+found.items.length+' sichtbar':''):
      'Keine passenden Treffer im geladenen Bereich.';
    if(terms.length)for(const row of found.items){
      const helperMatches=row.kind==='entity'&&row.zone===zone?.key?scopedSearchRuleBindings.filter(value=>value.helper===row.id):[];
      const item=elem('li',''),caption=row.serviceHint??(helperMatches.length===1?'Original-Helfer · '+helperMatches[0].ruleName:row.kind==='entity'&&row.id.startsWith('scene.')?'Szene':({zone:'Zone',rule:'Automation',device:'Gerät',entity:'Entität'})[row.kind]);
      // Ranking returns display copies. Keep the exact receipt on the button.
      const target=row.serviceHint?candidates.find(hit=>hit.serviceHint&&hit.zone===row.zone&&hit.id===row.id):
        row.kind==='device'?candidates.find(hit=>hit.kind==='device'&&hit.zone===row.zone&&hit.id===row.id):row;
      const choose=button(item,'',()=>locateSearchResult(target));
      const key=overviewKey(row);
      searchResultKeys.set(choose,key);
      if(focusedKey===key)focusedResult=choose;
      choose.append(elem('strong','',row.label),elem('span','',caption+' · '+row.zoneName+' · '+row.id));
      choose.setAttribute('aria-label','Im Brain finden: '+row.label+' · '+row.zoneName+' · '+row.id);
      searchResults.append(item);
    }
    // A delayed index response replaces result buttons. Preserve keyboard
    // context only for the same zone/kind/id; never fall onto a namesake.
    if(focusedKey)(focusedResult??searchInput).focus({preventScroll:true});
  }
  const resetRegistry=()=>{clearTimeout(registryExpiry);registryExpiry=null;registryGeneration++;registrySearch=[];registryStatus='';registryPartial=false;registryLoading=false;
    searchRegistry.disabled=false;searchRegistryStatus.textContent='';refreshSearch();};
  const withdrawnSchedules=new WeakSet();
  let configuredNextExpiry=null;
  const stopRegistryWatch=watchRegistrySearch?.(()=>{retireSymbolicAssignment();withdrawDenseCoverage();clearPassiveTimers();clearConfiguredNextTime();scopedScenes=[];scopedSearchRuleBindings=[];cancelSearchFlight();clearSearchSelection();resetRegistry();});
  searchRegistry.onclick=async()=>{
    if(!loadRegistrySearch||registryLoading||!searchKey(searchInput.value).trim()||!view.isConnected)return;
    clearTimeout(registryExpiry);registryExpiry=null;const generation=++registryGeneration;registryLoading=true;searchRegistry.disabled=true;registrySearch=[];registryStatus='';
    searchRegistryStatus.textContent='Zuordnungsindex wird gelesen …';refreshSearch();
    try{
      const data=await loadRegistrySearch();
      if(generation!==registryGeneration||!view.isConnected)return;
      if(!data||typeof data.partial!=='boolean'||!Array.isArray(data.scopes)||data.scopes.length>128||
        data.scopes.some(row=>!Array.isArray(row.members)||!Array.isArray(row.rules)||!Array.isArray(row.devices))||
        data.scopes.reduce((total,row)=>total+row.members.length+row.rules.length,0)>1024)throw Error('index');
      registrySearch=brainSearchCandidates(clean.map(row=>({anchor:row.key,name:row.label})),data.scopes).filter(row=>row.kind!=='zone');
      rememberMediaHints(registrySearch,data);
      registryStatus='ready';registryPartial=data.partial;rejectedOverview.clear();
      registryExpiry=setTimeout(()=>{if(generation===registryGeneration){resetRegistry();searchRegistryStatus.textContent='Zuordnungsindex abgelaufen. Bei Bedarf erneut durchsuchen.';}},120000);
      searchRegistryStatus.textContent=registryPartial?'Zuordnungsindex teilweise verfügbar. Treffer können fehlen.':'Zuordnungsindex gelesen. Treffer sind vorläufig.';
    }catch{if(generation===registryGeneration)searchRegistryStatus.textContent='Erweiterte Suche nicht verfügbar. Geladener Bereich bleibt durchsuchbar.';}
    finally{if(generation===registryGeneration){registryLoading=false;searchRegistry.disabled=false;refreshSearch();}}
  };
  searchInput.addEventListener('input',event=>{if(event.isTrusted)finishDeviceListFocus();cancelSearchFlight();clearSearchSelection();refreshSearch();});
  searchInput.addEventListener('keydown',event=>{
    if(event.key==='ArrowDown'&&!searchResults.hidden&&searchResults.firstElementChild){
      event.preventDefault();searchResults.firstElementChild.querySelector('button')?.focus();
    }else if(event.key==='Escape'){
      event.preventDefault();if(event.isTrusted)finishDeviceListFocus();cancelSearchFlight();searchInput.value='';clearSearchSelection();refreshSearch();
    }
  });
  searchResults.addEventListener('keydown',event=>{
    if(!['ArrowDown','ArrowUp','Escape'].includes(event.key))return;
    const buttons=[...searchResults.querySelectorAll('button')],at=buttons.indexOf(event.target);
    if(at<0)return;event.preventDefault();
    if(event.key==='Escape'||event.key==='ArrowUp'&&at===0)searchInput.focus();
    else buttons[at+(event.key==='ArrowDown'?1:-1)]?.focus();
  });
  searchClear.onclick=()=>{cancelSearchFlight();searchInput.value='';clearSearchSelection();refreshSearch();searchInput.focus();};
  let cameraScope=null,anatomicalArrival=null,deviceSensorReturn=null;
  function setCameraScope(key,overview=false,goUp=null,retainSelectedAnatomy=false){
    if(!scene)return;
    const switching=key!==cameraScope;
    const previous=switching?cameraBookmarks.get(key):null;
    const targetKey=key.startsWith('zone:')?key.slice(5):key.startsWith('rule:')?key.split('|')[1]:key.startsWith('device:')?'device:'+key.split('|')[1]:
      key.startsWith('coverage:')?(key.split('|')[1]==='groups'?key.slice(9).split('|')[0]:'coverage-group:'+key.split('|')[1]):null;
    const adopt=targetKey&&scene.zoomTransfer?.key===targetKey?targetKey:null;
    if(switching&&cameraScope){
      // Only a matching overview→selected semantic transfer may supply the
      // exact pregesture camera. A stale/nonmatching transfer cannot replace
      // an ordinary bookmark; the selected zoom/pan is still adopted below.
      const returnPose=cameraScope==='overview'&&adopt&&scene.scope?.spatialOverview===true&&scene.zoomTransfer?.overviewReturn?.scope===scene.scope?
        scene.zoomTransfer.overviewReturn.camera:scene.camera;
      cameraBookmarks.delete(cameraScope);
      cameraBookmarks.set(cameraScope,{...returnPose});
      if(cameraBookmarks.size>48)cameraBookmarks.delete(cameraBookmarks.keys().next().value);
    }
    if(previous&&!adopt){
      scene.cancelGesture?.();
      scene.camera={...previous};
    }
    const keepAnatomical=!previous&&!adopt&&cameraScope==='overview'&&anatomicalArrival!==null&&
      (key==='zone:'+anatomicalArrival||key==='coverage:'+anatomicalArrival+'|groups');
    const keepAtlas=!overview&&view.isConnected&&
      (key==='zone:'+zone?.key||key==='device:'+zone?.key+'|'+selectedDevice?.id)&&
      brainRetainSelectedAtlas({binding:miniAnatomy,scene,stage,anchor:zone?.key,level:view.dataset.brainLevel,scope:cameraScope,device:selectedDevice,devices:scopedDevices,concrete:scopedConcrete});
    if(switching)anatomicalArrival=null;
    cameraScope=key;
    // Live timer marker changes rebuild nodes in the exact same selected zone.
    // Retain only its still-current, already bound single anatomical segment.
    const keepSelected=retainSelectedAnatomy===true&&!switching&&!overview&&view.isConnected&&view.dataset.brainLevel==='zone'&&
      key==='zone:'+zone?.key&&miniAnatomy?.anchor===zone?.key&&!!miniAnatomy.presentation?.selectedVisualId&&
      miniAnatomy.presentation.symbolicAssignmentOnly!==true&&miniAnatomy.current()===true&&stage.dataset.anatomyMini==='true';
    // Exact current retained group only. This is presentation custody,
    // never a new device/Original grant or a different geometry loader.
    scene.selectedInteriorGroup=keepAtlas&&view.dataset.brainLevel==='device'&&selectedDevice?
      Object.freeze({id:selectedDevice.id,entities:Object.freeze([...selectedDevice.entities])}):null;
        scene.setScope(overview?'P':null,switching&&(!previous||!!adopt)&&!keepAnatomical&&!keepAtlas,false,overview,goUp,adopt,...(keepSelected||keepAtlas?[true]:[]));
    if(adopt){
      stage.classList.remove('brain-semantic-arrival');
      requestAnimationFrame(()=>{if(cameraScope===key&&stage.isConnected)stage.classList.add('brain-semantic-arrival');});
    }
  }
  // A camera handoff is one-use local presentation only. The new Full must
  // independently admit its zone; never copy a renderer, selected entities
  // or an old bookmark. The same normalized camera fields are used in both.
  function zoneCameraPose(camera){
    const pose={yaw:camera?.yaw,pitch:camera?.pitch,distance:camera?.distance,panX:camera?.panX??0,panY:camera?.panY??0};
    return Object.values(pose).every(Number.isFinite)&&Math.abs(pose.yaw)<=360&&Math.abs(pose.pitch)<=75&&
      pose.distance>=3.2&&pose.distance<=8&&Math.abs(pose.panX)<=.2&&Math.abs(pose.panY)<=.2?Object.freeze(pose):null;
  }
  function zoneCameraSurfaceCurrent(camera){
    try{
      const visible=node=>{const r=node.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(node);
        return node.isConnected&&!node.hidden&&node.ownerDocument===doc&&
          [r.left,r.top,r.right,r.bottom,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&
          css.display!=='none'&&css.visibility==='visible'&&Number(css.opacity)>0;};
      return !mapFailed&&!doc.hidden&&doc.visibilityState!=='hidden'&&camera===scene&&camera.view===view&&camera.stage===stage&&
        camera.lifetime.signal.aborted===false&&view.parentElement===host&&stage.parentElement===view&&
        visible(host)&&visible(view)&&visible(stage);
    }catch{return false;}
  }
  let miniCameraPoseRetired=false;
  function captureMiniZoneCameraPose(anchor){
    if(miniCameraPoseRetired||!embedded||zone?.key!==anchor||selected||selectedDevice||selectedSensor||
       view.dataset.brainLevel!=='zone'||cameraScope!=='zone:'+anchor)return null;
    try{
      const camera=scene,scopeAtCapture=camera?.scope;
      const basis=()=>zoneCameraSurfaceCurrent(camera)&&camera.scope===scopeAtCapture&&scopeAtCapture?.spatialOverview===false&&
        zone?.key===anchor&&!selected&&!selectedDevice&&!selectedSensor&&view.dataset.brainLevel==='zone'&&cameraScope==='zone:'+anchor;
      const current=()=>basis()&&selectionScopeCurrent?.(anchor)===true&&basis();
      if(!current()){miniCameraPoseRetired=true;return null;}
      if(camera.flight||camera.zoomTransfer)return null;
      const pose=zoneCameraPose(camera.camera);
      if(!current()){miniCameraPoseRetired=true;return null;}
      return pose;
    }catch{miniCameraPoseRetired=true;return null;}
  }
  // One stable selected atlas on each side of the direct Back traversal.
  // Only five camera numbers cross mounts. A gesture always wins.
  function zoneCameraReturn(anchor,visualId,take){
    const binding=miniAnatomy,camera=scene,scope=camera?.scope,before=zoneCameraPose(camera?.camera);
    if(!before||!binding||binding.anchor!==anchor||!visualId||binding.presentation?.selectedVisualId!==visualId||
       !binding.presentation.volumeAtlasToken||binding.presentation.volumeAtlasRequired!==true)return null;
    const manual=camera.manualCameraRevision??0;
    const stable=()=>zoneCameraSurfaceCurrent(camera)&&camera.scope===scope&&scope?.spatialOverview===false&&
      miniAnatomy===binding&&zone?.key===anchor&&!selected&&!selectedDevice&&!selectedSensor&&
      view.dataset.brainLevel==='zone'&&cameraScope==='zone:'+anchor&&!camera.flight&&!camera.zoomTransfer&&
      (camera.manualCameraRevision??0)===manual&&Object.keys(before).every(k=>(camera.camera[k]??0)===before[k]);
    const ready=()=>stable()&&binding.result==='ready'&&binding.note?.isConnected&&!binding.presenceRetired&&
      !!binding.renderer&&binding.renderer===camera.anatomyRenderer&&camera.anatomyMini===true&&
      stage.dataset.anatomyMini==='true'&&stage.dataset.anatomyUnderlay==='true';
    if(!stable())return null;
    let spent=false;
    const use=()=>{
      if(spent)return null;spent=true;
      try{
        if(!ready())return null;
        if(!embedded)return before;
        const pose=zoneCameraPose(take());
        if(pose&&ready()){camera.camera={...pose};camera.draw();}
      }catch{}
      return null;
    };
    if(!embedded)return use;
    if(binding.result==='ready')use();else binding.returnReady=use;
  }
  function prepareMiniZoneCameraArrival(anchor,offered){
    const pose=zoneCameraPose(offered),camera=scene;
    if(embedded||!pose||zone||selected||selectedDevice||selectedSensor||view.dataset.brainLevel!=='overview'||
       cameraScope!=='overview'||!zoneCameraSurfaceCurrent(camera)||camera.scope?.spatialOverview!==true||camera.flight||camera.zoomTransfer)return null;
    const priorScope=camera.scope,revision=camera.manualCameraRevision??0,before=zoneCameraPose(camera.camera);
    if(!before)return null;
    let spent=false;
    // Before publishing the fresh selected rows, check that the user did
    // not move the new overview while its existing scoped read was pending.
    return ()=>{
      if(spent)return null;spent=true;
      const now=zoneCameraPose(camera.camera);
      if(!now||Object.keys(before).some(key=>now[key]!==before[key])||!zoneCameraSurfaceCurrent(camera)||
         camera.scope!==priorScope||cameraScope!=='overview'||zone||(camera.manualCameraRevision??0)!==revision||camera.flight||camera.zoomTransfer)return null;
      let applied=false;
      return ()=>{
        if(applied)return false;applied=true;
        const current=()=>zoneCameraSurfaceCurrent(camera)&&camera.scope!==priorScope&&camera.scope?.spatialOverview===false&&
          view.dataset.brainLevel==='zone'&&zone?.key===anchor&&!selected&&!selectedDevice&&!selectedSensor&&
          cameraScope==='zone:'+anchor&&(camera.manualCameraRevision??0)===revision&&!camera.flight&&!camera.zoomTransfer;
        try{if(!current()||selectionScopeCurrent?.(anchor)!==true||!current())return false;}catch{return false;}
        camera.camera={...pose};camera.draw();return true;
      };
    };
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
  let anatomicalColors=null;
  const applyAnatomicalPalette=entries=>{
    anatomicalColors=Array.isArray(entries)?new Map(entries.filter(row=>Array.isArray(row)&&row.length===2&&zoneColors.has(row[0])&&
      typeof row[1]==='string'&&/^#[a-f0-9]{6}$/i.test(row[1]))):null;
    scene?.setAnatomicalPalette(anatomicalColors);
    for(const dot of view.querySelectorAll('.brain-overview-swatch[data-zone-key] circle')){
      const key=dot.parentNode.dataset.zoneKey;
      dot.setAttribute('fill',anatomicalColors?.get(key)??zoneColors.get(key));
    }
  };
  const zoneSwatch=key=>{
    if(!zoneColors.has(key))return null;
    const swatch=doc.createElementNS(svgNS,'svg'),dot=doc.createElementNS(svgNS,'circle');
    swatch.setAttribute('class','brain-overview-swatch');swatch.setAttribute('viewBox','0 0 16 16');
    swatch.setAttribute('aria-hidden','true');swatch.setAttribute('focusable','false');swatch.dataset.zoneKey=key;
    dot.setAttribute('cx','8');dot.setAttribute('cy','8');dot.setAttribute('r','6');
    dot.setAttribute('fill',anatomicalColors?.get(key)??zoneColors.get(key));swatch.append(dot);
    return swatch;
  };
  let zoneCrumb=null;
  const crumb=(level,label,action,key=null)=>{
    const b=button(crumbs,label,action);if(level)b.setAttribute('aria-current','location');
    if(denseMode){const lease=denseProjection,mode=denseMode,click=b.onclick;
      b.onclick=event=>{if(b.isConnected&&denseMode===mode&&denseScopeCurrent(lease))click?.(event);};}
    if(key)zoneCrumb=b.lastChild;
    const swatch=key&&zoneSwatch(key);if(swatch)b.prepend(swatch);return b;
  };
  const quickHistory=elem('aside','brain-quick-history');
  quickHistory.setAttribute('role','tooltip');
  quickHistory.id='ps-brain-quick-history';quickHistory.hidden=true;
  let dismissedQuickOwner=null,quickOwner=null,quickItem=null,quickBinaryClass=null,quickEntityButton=null,quickTimer,quickBusy=false,quickPinned=false,quickExpanded=false,quickFocus=false,quickWaiting=null;
  // Borrowed App's existing named return is not a native Recorder peek.
  const nativeQuickPeek=inlineEntityDetailsMode==='native'&&!stockOriginalOnly;
  let quickAdmission=null,quickPlacement=null;
  function quickPeekGeometry(owner){
    try{
      const win=doc.defaultView,map=stage.getBoundingClientRect(),marker=owner.getBoundingClientRect();
      if(![map.left,map.top,map.width,map.height,stage.clientLeft,stage.clientTop,stage.clientWidth,stage.clientHeight,
        stage.offsetWidth,stage.offsetHeight,win.innerWidth,win.innerHeight].every(Number.isFinite)||
        stage.clientWidth<=0||stage.clientHeight<=0||Math.abs(map.width-stage.offsetWidth)>1||Math.abs(map.height-stage.offsetHeight)>1)return null;
      const origin={x:map.left+stage.clientLeft,y:map.top+stage.clientTop};
      const clip={left:Math.max(0,origin.x),top:Math.max(0,origin.y),
        right:Math.min(win.innerWidth,origin.x+stage.clientWidth),bottom:Math.min(win.innerHeight,origin.y+stage.clientHeight)};
      const viewport=win.visualViewport;
      if(viewport&&[viewport.offsetLeft,viewport.offsetTop,viewport.width,viewport.height].every(Number.isFinite)){
        clip.left=Math.max(clip.left,viewport.offsetLeft);clip.top=Math.max(clip.top,viewport.offsetTop);
        clip.right=Math.min(clip.right,viewport.offsetLeft+viewport.width);clip.bottom=Math.min(clip.bottom,viewport.offsetTop+viewport.height);
      }
      const parent=node=>node.assignedSlot??node.parentElement??node.getRootNode()?.host??null;
      const clips=value=>['hidden','clip','auto','scroll','overlay'].includes(value);
      const altered=(value,normal='none')=>value!=null&&value!==''&&value!==normal;
      const length=(value,size)=>{
        if(value==='0')return 0;
        const match=/^(\d+(?:\.\d+)?|\.\d+)(px|%)$/.exec(value);
        return match?Number(match[1])*(match[2]==='%'?size/100:1):NaN;
      };
      const corner=(value,rect)=>{
        if(value==null||value==='')return [0,0];
        const parts=value.trim().split(/\s+/);
        if(parts.length>2)return null;
        const radius=[length(parts[0],rect.width),length(parts[1]??parts[0],rect.height)];
        return radius.every(n=>Number.isFinite(n)&&n>=0)?radius:null;
      };
      const clipElement=(node,force=false)=>{
        const style=win.getComputedStyle(node),transform=String(style.transform??'none').replace(/\s+/g,'');
        // An arbitrary clip/mask/filter or transformed/hidden coordinate
        // space cannot attest the visible adjacent rectangle. Identity CSS
        // transform is harmless; unsupported geometry stays neutral.
        if(altered(style.visibility,'visible')||style.display==='none'||altered(style.contentVisibility,'visible')||
          style.opacity!=null&&style.opacity!==''&&(!Number.isFinite(Number(style.opacity))||Number(style.opacity)<=0)||
          !['','none','matrix(1,0,0,1,0,0)','matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)'].includes(transform)||
          [style.clipPath,style.webkitClipPath,style.maskImage,style.webkitMaskImage,style.maskBorderSource,style.webkitMaskBoxImageSource,
            style.filter,style.webkitFilter,style.backdropFilter,style.webkitBackdropFilter,style.translate,style.rotate,style.scale,style.perspective].some(value=>altered(value))||
          altered(style.clip,'auto')||style.zoom!=null&&!['','1','normal','100%'].includes(String(style.zoom)))return false;
        const paint=String(style.contain??'').split(/\s+/).some(value=>['paint','strict','content'].includes(value));
        let clipX=force||paint||clips(style.overflowX),clipY=force||paint||clips(style.overflowY);
        if(!clipX&&!clipY)return true;
        const rect=node.getBoundingClientRect();
        if(![rect.left,rect.top,rect.width,rect.height,node.clientLeft,node.clientTop,node.clientWidth,node.clientHeight].every(Number.isFinite)||
          rect.width<=0||rect.height<=0||node.clientWidth<=0||node.clientHeight<=0)return false;
        const values=[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomLeftRadius,style.borderBottomRightRadius];
        if(values.some(value=>value==null||value==='')&&style.borderRadius&&style.borderRadius!=='0px')return false;
        const radii=values.map(value=>corner(value,rect));
        if(radii.some(value=>value===null))return false;
        const [tl,tr,bl,br]=radii;
        // A rectangle inset by 0.3 of each corner radius in both axes is
        // conservatively inside the rounded ellipse (0.7² + 0.7² < 1).
        // Use outer radii against the client box: never assume less clipping.
        const inset={
          left:Math.ceil(.3*Math.max(tl[0],bl[0])),right:Math.ceil(.3*Math.max(tr[0],br[0])),
          top:Math.ceil(.3*Math.max(tl[1],tr[1])),bottom:Math.ceil(.3*Math.max(bl[1],br[1]))
        };
        if(Object.values(inset).some(value=>value>0))clipX=clipY=true;
        if(clipX){
          clip.left=Math.max(clip.left,rect.left+node.clientLeft+inset.left);
          clip.right=Math.min(clip.right,rect.left+node.clientLeft+node.clientWidth-inset.right);
        }
        if(clipY){
          clip.top=Math.max(clip.top,rect.top+node.clientTop+inset.top);
          clip.bottom=Math.min(clip.bottom,rect.top+node.clientTop+node.clientHeight-inset.bottom);
        }
        return clip.right>clip.left&&clip.bottom>clip.top;
      };
      let ancestor=stage,depth=0;
      // One bounded owning composed clipping chain, including stage itself
      // and paint containment even when computed overflow remains visible.
      for(;ancestor&&depth<32;ancestor=parent(ancestor),depth++){
        if(!clipElement(ancestor,ancestor===stage))return null;
      }
      if(ancestor||![clip.left,clip.top,clip.right,clip.bottom,marker.left,marker.top,marker.right,marker.bottom].every(Number.isFinite)||
        Math.min(clip.right,marker.right)<=Math.max(clip.left,marker.left)||Math.min(clip.bottom,marker.bottom)<=Math.max(clip.top,marker.top))return null;
      return {origin,clip,marker};
    }catch{return null;}
  }
  function quickPeekCurrent(ticket,geometry=null){
    try{
      if(!nativeQuickPeek||quickPinned||!ticket||quickAdmission!==ticket||quickOwner!==ticket.owner||quickItem!==ticket.item||
        zone!==ticket.zone||scene?.scope!==ticket.sceneScope||cameraScope!==ticket.cameraScope||
        view.hidden||!hitAuthorized()||!ticket.owner.isConnected||!hitVisible(ticket.owner)||
        ticket.owner.dataset.brainKey!==ticket.item.entity||!scopedConcrete.has(ticket.item.entity)||
        !sensors.includes(ticket.item)||sensors.filter(item=>item.entity===ticket.item.entity).length!==1||
        !quickMetadataCurrent(ticket.item,latestStates))return false;
      const g=geometry??quickPeekGeometry(ticket.owner);
      if(!g)return false;
      const topHit=(x,y)=>{
        let hit=doc.elementFromPoint(x,y);
        for(let depth=0;hit?.shadowRoot&&depth<16;depth++){
          const next=hit.shadowRoot.elementFromPoint(x,y);
          if(!next||next===hit)return false;hit=next;
        }
        return !!hit&&!hit.shadowRoot&&stage.contains(hit)&&ticket.owner.contains(hit)&&
          hit.closest('button[data-brain-key]')===ticket.owner;
      };
      if(scope.activeElement===ticket.owner){
        // Keyboard intent is unambiguous, but the focused marker must still
        // have a real visible point in the current composed clip.
        const left=Math.max(g.marker.left,g.clip.left),right=Math.min(g.marker.right,g.clip.right),
          top=Math.max(g.marker.top,g.clip.top),bottom=Math.min(g.marker.bottom,g.clip.bottom);
        if(right<=left||bottom<=top)return false;
        return [[.5,.5],[.25,.25],[.75,.25],[.25,.75],[.75,.75]].some(([x,y])=>topHit(left+(right-left)*x,top+(bottom-top)*y));
      }
      const point=ticket.point;
      if(!point||!ticket.owner.matches(':hover')||![point.x,point.y].every(Number.isFinite)||
        point.x<g.clip.left||point.x>=g.clip.right||point.y<g.clip.top||point.y>=g.clip.bottom||!topHit(point.x,point.y))return false;
      const hits=hitStack(point.x,point.y);
      return hits.length===1&&hits[0]===ticket.owner;
    }catch{return false;}
  }
  function clearQuickPlacement(){
    if(!nativeQuickPeek)return;
    quickPlacement=null;delete quickHistory.dataset.quickPeek;
    for(const key of ['--ps-peek-x','--ps-peek-y','--ps-peek-width'])quickHistory.style.removeProperty(key);
  }
  function syncQuickPeek(){
    if(!nativeQuickPeek||quickPinned||!quickOwner)return true;
    try{
      const g=quickPeekGeometry(quickOwner);
      if(!g||!quickPeekCurrent(quickAdmission,g)){closeQuick();return false;}
      if(quickHistory.hidden)return true;
      // State pulses can redraw the same geometry. Leave an already fitted,
      // unchanged actual box alone instead of forcing four layouts per frame.
      const signature=[g.clip.left,g.clip.top,g.clip.right,g.clip.bottom,g.marker.left,g.marker.top,g.marker.right,g.marker.bottom,
        g.origin.x,g.origin.y,stage.scrollLeft,stage.scrollTop].join('|');
      const before=quickHistory.getBoundingClientRect();
      if(quickPlacement?.signature===signature&&quickHistory.dataset.quickPeek==='ready'&&
        before.left===quickPlacement.left&&before.top===quickPlacement.top&&before.right===quickPlacement.right&&before.bottom===quickPlacement.bottom)return true;
      quickHistory.dataset.quickPeek='pending';
      for(const region of brainQuickPeekRegions(g.clip,g.marker)){
        quickHistory.style.setProperty('--ps-peek-width',region.width+'px');
        quickHistory.style.setProperty('--ps-peek-x','0px');quickHistory.style.setProperty('--ps-peek-y','0px');
        const size=quickHistory.getBoundingClientRect(),position=brainQuickPeekPosition(region,size.width,size.height);
        if(!position)continue;
        quickHistory.style.setProperty('--ps-peek-x',position.x-g.origin.x+stage.scrollLeft+'px');
        quickHistory.style.setProperty('--ps-peek-y',position.y-g.origin.y+stage.scrollTop+'px');
        const r=quickHistory.getBoundingClientRect();
        if(![r.left,r.top,r.right,r.bottom].every(Number.isFinite)||
          r.left<region.left-.5||r.top<region.top-.5||r.right>region.right+.5||r.bottom>region.bottom+.5)continue;
        quickPlacement={signature,left:r.left,top:r.top,right:r.right,bottom:r.bottom};
        quickHistory.dataset.quickPeek='ready';return true;
      }
    }catch{
      // Optional geometry failure cannot retire the Brain renderer. Hide
      // before cleanup so an uncertain old graph is never left visible.
      quickHistory.hidden=true;
    }
    closeQuick();return false;
  }
  const closePinned=elem('button','brain-quick-history-close','Verlauf schließen');closePinned.type='button';closePinned.hidden=true;
  const expandPinned=elem('button','brain-quick-history-expand','Verlauf vergrößern');expandPinned.type='button';expandPinned.hidden=true;expandPinned.setAttribute('aria-pressed','false');
  expandPinned.onclick=()=>{
    if(!quickPinned||!quickOwner||quickHistory.hidden)return;
    quickExpanded=!quickExpanded;
    syncQuickSize();
  };
  function syncQuickSize(){
    quickHistory.toggleAttribute('data-expanded',quickPinned&&quickExpanded);
    expandPinned.hidden=!quickPinned;
    expandPinned.setAttribute('aria-pressed',String(quickPinned&&quickExpanded));
    expandPinned.textContent=quickExpanded?'Verlauf verkleinern':'Verlauf vergrößern';
  }
  let clickFocus=null;
  function restoreClickFocus(){
    const prior=clickFocus;if(!prior)return;clickFocus=null;
    if(cameraBookmarks.get(prior.key)!==prior.pose)return;
    cameraBookmarks.delete(prior.key);
    if(scene?.scope!==prior.scope||cameraScope!==prior.key||
      (scene.manualCameraRevision??0)!==prior.manual||!stage.isConnected||stage.hidden)return;
    scene.cancelFlight();scene.camera={...prior.pose};scene.draw();
  }
  function focusClickedSensor(owner,item){
    if(!hitAuthorized()||!hitVisible(owner)||quickOwner!==owner||!quickPinned||
      !quickMetadataCurrent(item,latestStates)||clickFocus)return;
    const pose={...scene.camera},prior={key:cameraScope,scope:scene.scope,pose,manual:scene.manualCameraRevision??0};
    const current=()=>hitAuthorized()&&scene.scope===prior.scope&&cameraScope===prior.key&&
      (scene.manualCameraRevision??0)===prior.manual&&regions.contains(owner)&&owner.dataset.brainKey===item.entity&&
      quickOwner===owner&&quickPinned&&quickMetadataCurrent(item,latestStates);
    if(scene.flyTo(item.entity,{current,allowMini:embedded})){cameraBookmarks.set(prior.key,pose);clickFocus=prior;}
  }
  const dismissQuick=(restore=false)=>{
    if(!quickOwner)return;
    const owner=quickOwner;
    restoreClickFocus();
    const inside=restore||quickHistory.contains(scope.activeElement);
    // Focus an existing pin while still pinned, so its focus listener cannot
    // start a fresh read as the chart is dismissed.
    if(inside&&owner.isConnected&&!owner.hidden)owner.focus({preventScroll:true});
    // Removing the floating chart can synthesize a pointer-enter on the
    // underlying pin. Explicit dismissal remains final until a new deliberate
    // selection, focus change, or pointer departure from that pin.
    dismissedQuickOwner=owner;closeQuick();
    if(inside&&(!owner.isConnected||owner.hidden))focusMapOrList(true);
  };
  closePinned.onclick=()=>dismissQuick(true);
  function refreshQuickMode(item){
    quickHistory.toggleAttribute('data-pinned',quickPinned);
    closePinned.hidden=!quickPinned;syncQuickSize();
    if(quickEntityButton)quickEntityButton.hidden=!quickPinned||!inlineDetailAvailable(item);
    quickHistory.setAttribute('role',quickPinned?'region':'tooltip');
    if(quickPinned){
      clearQuickPlacement();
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
    if(!quickPinned&&quickOwner)syncQuickPeek();
  }
  function cancelDetailHistory(root){
    for(const chart of root.querySelectorAll('[data-ps-history-detail]'))chart.cancelHistoryRead?.();
  }
  function closeQuick(){
    restoreClickFocus();
    clearTimeout(quickTimer);if(quickOwner)cancelDetailHistory(quickHistory);
    if(quickEntityButton)onInlineDetailClosed?.(quickEntityButton);
    quickEntityButton=null;
    quickOwner?.removeAttribute('aria-describedby');quickOwner?.removeAttribute('aria-controls');
    quickOwner=null;quickItem=null;quickBinaryClass=null;quickWaiting=null;quickAdmission=null;quickPinned=quickExpanded=quickFocus=false;quickHistory.hidden=true;clearQuickPlacement();quickHistory.replaceChildren();
    refreshQuickMode();
  }
  async function loadQuickHistory(item,owner,reading){
    if(!reading.isConnected||quickOwner!==owner||!zone)return;
    if(nativeQuickPeek&&!quickPinned){
      if(!quickPeekCurrent(quickAdmission)){closeQuick();return;}
      if(!syncQuickPeek())return;
    }
    if(quickBusy){
      quickWaiting={item,owner,reading};
      const status=elem('p','brain-quick-history-waiting','Verlauf wird geladen …');
      reading.replaceChildren(status);
      if(quickPinned)status.setAttribute('role','status');
      else syncQuickPeek();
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
      if(nativeQuickPeek&&!quickPinned&&quickOwner===owner)syncQuickPeek();
      const next=quickWaiting;quickWaiting=null;
      if(next)void loadQuickHistory(next.item,next.owner,next.reading);
    }
  }
  function quickMetadataCurrent(item,states){
    if(item.entity.startsWith('binary_sensor.')){
      const kind=psBinaryHistoryKind(item.entity,states?.[item.entity],item.unit);
      return !!kind&&(!quickBinaryClass||quickBinaryClass===kind);
    }
    const sample=states?.[item.entity],attributes=sample?.attributes;
    return !!sample&&!attributes?.restored&&!attributes?.assumed_state&&
      (sample.entity_id===undefined||sample.entity_id===item.entity)&&attributes?.unit_of_measurement===item.unit;
  }
  function inlineDetailAvailable(item){
    if(!item||!scopedConcrete.has(item.entity)||!/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(item.entity))return false;
    if(item.entity.startsWith('binary_sensor.')&&!psBinaryHistoryKind(item.entity,latestStates?.[item.entity],item.unit))return false;
    return inlineEntityDetailsMode==='app'?typeof onEntityDetails==='function'&&canEntityDetails?.(item.entity)===true:
      inlineEntityDetailsMode==='native'&&typeof onOriginalEntity==='function'&&canOpenOriginalEntity?.(item.entity)!==false;
  }
  function previewSensor(item,owner,pin=false,moveFocus=false,point=null){
    if(!pin&&dismissedQuickOwner===owner)return;
    if(pin||dismissedQuickOwner!==owner)dismissedQuickOwner=null;
    if(quickOwner===owner){
      if(pin){quickPinned=true;quickFocus=moveFocus;refreshQuickMode(item);}
      else if(nativeQuickPeek&&quickAdmission&&point)quickAdmission.point=point;
      return;
    }
    closeQuick();quickOwner=owner;quickItem=item;quickBinaryClass=psBinaryHistoryKind(item.entity,latestStates?.[item.entity],item.unit);quickPinned=pin;quickFocus=moveFocus;
    if(nativeQuickPeek&&!pin){
      quickAdmission={owner,item,zone,sceneScope:scene?.scope,cameraScope,point};
      if(!quickPeekCurrent(quickAdmission)){closeQuick();return;}
    }
    const admission=quickAdmission;
    quickTimer=setTimeout(async()=>{
      if(nativeQuickPeek&&admission&&quickAdmission!==admission)return;
      if(!owner.isConnected||quickOwner!==owner||!zone){
        if(nativeQuickPeek&&!quickPinned&&quickOwner===owner&&quickAdmission===admission)closeQuick();
        return;
      }
      if(nativeQuickPeek&&!quickPinned&&!quickPeekCurrent(admission)){closeQuick();return;}
      const reading=elem('div','');
      const header=elem('div','brain-quick-history-heading');
      const actions=elem('div','brain-quick-history-actions');
      if(inlineDetailAvailable(item)){
        const target=button(actions,'Entitätsdetails',()=>{
          if(quickOwner!==owner||quickItem!==item||quickEntityButton!==target||!quickPinned||target.hidden||
            !target.isConnected||!owner.isConnected||owner.hidden||stage.hidden||doc.hidden||
            quickHistory.hidden||!quickHistory.getClientRects().length||!inlineDetailAvailable(item)||
            !quickMetadataCurrent(item,latestStates))return;
          if(inlineEntityDetailsMode==='app')onEntityDetails(item.entity,target);
          else onOriginalEntity(item.entity,target);
        });
        quickEntityButton=target;target.hidden=true;
        target.className='brain-quick-history-entity';
        target.setAttribute('aria-label',(stockOriginalOnly?'Home-Assistant-Original: ':'Entitätsdetails: ')+item.name);
        target.setAttribute('aria-description',stockOriginalOnly||inlineEntityDetailsMode==='native'?'Originalkarte von Home Assistant':'Integrierte PilotSuite-Karte');
      }
      actions.append(expandPinned,closePinned);
      header.append(elem('strong','',item.name),actions);
      quickHistory.replaceChildren(header,reading);
      quickHistory.hidden=false;refreshQuickMode(item);
      void loadQuickHistory(item,owner,reading);
    },pin?0:450);
  }
  view.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&hitChoice){closeHitChoice(true);event.preventDefault();event.stopPropagation();return;}
    if(event.key==='Escape'&&quickOwner){
      dismissQuick();event.stopPropagation();
    }
  });
  view.addEventListener('pointerdown',event=>{
    if(hitChoice&&!hitChooser.contains(event.target))closeHitChoice(false);
    // The visible camera controls and keyboard already share one camera
    // operation. A generic outside click must not restore the old camera
    // before those controls run. Explicit minus/reset still close inline
    // detail through the camera's existing close handler.
    const cameraControl=event.target.closest('.brain-camera button[data-camera]');
    if(quickOwner&&!quickOwner.contains(event.target)&&!(quickPinned&&(quickHistory.contains(event.target)||cameraControl)))closeQuick();
  },true);
  const conditionReturn=new WeakMap();
  const showConditionPanel=({showTargets=false,origin=null}={})=>{
    const panel=controls.querySelector('.brain-condition-map');
    if(!panel)return;
    if(origin?.isConnected&&view.contains(origin))conditionReturn.set(panel,origin);
    else conditionReturn.delete(panel);
    const targets=panel.querySelector('.brain-configured-targets');
    if(showTargets&&targets)targets.open=true;
    panel.focus({preventScroll:true});
    panel.scrollIntoView({block:'nearest'});
  };
  // An original/embedded detail owns its actual verified modal lifecycle.
  // Presentation never opens an entity or waits before the existing action.
  function originalClickPresentation(owner,key){
    const native=inlineEntityDetailsMode==='native';
    const admitted=()=>native?canOpenOriginalEntity?.(key)===true:canEntityDetails?.(key)===true;
    const direct=inlineEntityDetailsMode==='stock-direct'&&/^(?:light|switch|fan|media_player|climate|vacuum|remote|cover)[.][a-z0-9_]+$/.test(key);
    if(!(['app','native'].includes(inlineEntityDetailsMode)||direct)||!admitted()||!hitAuthorized()||!hitVisible(owner)||quickPinned||
      !scopedConcrete.has(key)||scopedCameras.includes(key))return null;
    const camera=scene,prior={zone,scope:scene.scope,key:cameraScope,pose:{...scene.camera},manual:scene.manualCameraRevision??0};
    // This identity is local presentation custody, not selection or action
    // authority. Only the exact animated flight actually created for it
    // may be stopped by this receipt.
    const flightOwner=direct?Object.freeze({}):null;
    let opened=false,stopped=false,flight=null;
    const current=()=>{
      try{return !stopped&&hitAuthorized()&&(!direct||scene===camera)&&zone===prior.zone&&scene.scope===prior.scope&&cameraScope===prior.key&&
        (scene.manualCameraRevision??0)===prior.manual&&regions.contains(owner)&&owner.dataset.brainKey===key&&
        scopedConcrete.has(key)&&admitted()&&!quickPinned;}
      catch{return false;}
    };
    const finish=restore=>{
      if(stopped)return;
      const valid=opened&&current();stopped=true;
      if(cameraBookmarks.get(prior.key)===prior.pose)cameraBookmarks.delete(prior.key);
      if(restore&&valid){scene.cancelFlight();scene.camera={...prior.pose};scene.draw();}
      else if(flight&&scene?.flight===flight)scene.cancelFlight();
    };
    return {...(direct?{matches:(opener,entity)=>opener===owner&&entity===key&&current()}:{}),current,opened(proof){
      const flightCurrent=()=>{
        let valid=false;try{valid=current()&&proof?.()===true;}catch{}
        if(!valid&&opened)finish(false);return valid;
      };
      if(opened||!flightCurrent())return;if(scene.flyTo(key,{current:flightCurrent,allowMini:embedded,...(direct?{flightOwner}:{})})){
        // A callback or reduced-motion draw can synchronously admit a
        // different presentation. A post-return pointer is not ownership.
        if(direct){
          const started=camera.flight?.presentationOwner===flightOwner?camera.flight:null;
          if(camera.flight&&!started||!flightCurrent()||camera.flight&&camera.flight!==started){
            if(started&&scene===camera&&camera.flight===started)camera.cancelFlight();
            finish(false);return;
          }
          flight=started;
        }else flight=scene.flight;
        opened=true;cameraBookmarks.set(prior.key,prior.pose);}},
      pause(){if(flight&&scene?.flight===flight)scene.cancelFlight();flight=null;},
      closed(){finish(true);},cancel(){finish(false);}};
  }
  // An ordinary visible device marker keeps its existing list expansion.
  // Its exact child/outer details form the only reversible close boundary.
  let deviceListFocus=null;
  function finishDeviceListFocus(restore=false){
    const operation=deviceListFocus;if(!operation)return;
    const valid=restore&&operation.current();deviceListFocus=null;
    operation.device.removeEventListener('toggle',operation.toggle);
    operation.devices.removeEventListener('toggle',operation.toggle);
    if(valid){scene.cancelFlight();scene.camera={...operation.pose};scene.draw();}
    else if(operation.flight&&scene?.flight===operation.flight)scene.cancelFlight();
  }
  function focusDeviceList(owner,row,devices,device,summary,outerSummary,entry){
    if(deviceListFocus?.owner===owner&&deviceListFocus.current())return;
    finishDeviceListFocus();
    const key='device:'+row.id,anchor=zone?.key;
    if(!hitAuthorized()||!hitVisible(owner)||owner.dataset.brainKey!==key||quickPinned||
      selected||selectedDevice||selectedSensor||!scopedDevices.includes(row)||
      scopedDevices.filter(item=>item.id===row.id).length!==1||
      row.entities.some(id=>scopedCameras.includes(id))||!devices.open||!device.open||
      !controls.contains(devices)||device.parentNode!==devices)return;
    const camera=scene,scope=scene.scope,priorKey=cameraScope,pose={...scene.camera},manual=scene.manualCameraRevision??0;
    const operation={owner,row,devices,device,summary,outerSummary,entry,pose,flight:null,current:null,toggle:null};
    const current=()=>deviceListFocus===operation&&hitAuthorized()&&scene===camera&&scene.scope===scope&&
      cameraScope===priorKey&&zone?.key===anchor&&(scene.manualCameraRevision??0)===manual&&
      !selected&&!selectedDevice&&!selectedSensor&&scopedDevices.includes(row)&&
      regions.contains(owner)&&owner.dataset.brainKey===key&&controls.contains(devices)&&device.parentNode===devices&&
      !row.entities.some(id=>scopedCameras.includes(id))&&!quickPinned;
    operation.current=current;
    operation.toggle=()=>{
      if(deviceListFocus!==operation)return;
      if(!current()){finishDeviceListFocus();return;}
      if(!devices.open||!device.open)finishDeviceListFocus(true);
    };
    deviceListFocus=operation;
    if(!scene.flyTo(key,{current:()=>current()&&devices.open&&device.open,allowMini:embedded})){
      finishDeviceListFocus();return;
    }
    operation.flight=scene.flight;
    devices.addEventListener('toggle',operation.toggle);
    device.addEventListener('toggle',operation.toggle);
  }
  view.addEventListener('click',event=>{
    const operation=deviceListFocus;if(!operation)return;
    const target=event.target?.closest?.('button,summary,a,input,select,textarea');
    // Keep only this exact marker, collapse controls, or same-row drill.
    // Other deliberate actions cancel, without moving the user's camera.
    if(target&&![operation.owner,operation.summary,operation.outerSummary,operation.entry].includes(target))
      finishDeviceListFocus();
  },true);
  const marker=(node,index)=>{
    const m=button(regions,node.label,node.original?()=>scopedCameras.includes(node.key)&&(cameraAdapter||stockOriginalOnly&&cameraOriginalNotice&&canEntityDetails?.(node.key)===true)?openCameraDevice(node.key):canEntityDetails?.(node.key)?onEntityDetails(node.key,m):onOriginalEntity(node.key,m):node.open?()=>node.open(m):()=>{});m.className='brain-region';
    m.title=node.label;m.dataset.brainKey=node.key;m.dataset.brainMarker=String(index+1);
    if(node.kind)m.dataset.nodeType=node.kind;
    // Name the existing actionable rule, not its decorative caption, glyph or path number.
    if(node.kind==='rule'&&typeof node.open==='function'&&!node.original)m.setAttribute('aria-label',node.label);
    if(node.original&&!node.quick&&(inlineEntityDetailsMode==='app'||inlineEntityDetailsMode==='stock-direct'&&
        /^(?:light|switch|fan|media_player|climate|vacuum|remote|cover)[.][a-z0-9_]+$/.test(node.key))&&!scopedCameras.includes(node.key)){
      const existing=m.onclick;
      m.onclick=event=>{if(!view.isConnected)return;
        if(canEntityDetails?.(node.key)===true&&(event.isTrusted||chosenHitMarker===m))
          onEntityDetails(node.key,m,originalClickPresentation(m,node.key));
        else existing?.(event);
      };
    }
    // Native direct original only. Cover/helper and camera actions retain
    // their separate existing verification/stream paths.
    if(node.original&&!node.quick&&inlineEntityDetailsMode==='native'&&
      !/^(?:cover|camera|input_boolean|input_number)\./.test(node.key)){
      const existing=m.onclick;
      m.onclick=event=>{if(!view.isConnected)return;
        if(canOpenOriginalEntity?.(node.key)===true&&(event.isTrusted||chosenHitMarker===m))
          onOriginalEntity(node.key,m,originalClickPresentation(m,node.key));
        else existing?.(event);
      };
    }
    if(node.targetZone&&node.open&&!node.original&&!node.quick&&!embedded){
      m.onclick=event=>{if(!view.isConnected)return;
        node.open(m,event.isTrusted||chosenHitMarker===m);};
    }
    if(node.kind==='device'&&node.open&&node.focusList){
      m.onclick=event=>{if(!view.isConnected)return;
        const deliberate=event.isTrusted||chosenHitMarker===m;
        node.open(m);if(deliberate)node.focusList(m);};
    }
    if(node.kind==='rule'&&node.open&&!selected&&!selectedDevice&&!embedded){
      const rule=rules.find(row=>row.entity===node.key);
      if(rule)m.onclick=event=>{if(!view.isConnected)return;
        const deliberate=event.isTrusted||chosenHitMarker===m;
        node.open(m);if(deliberate)focusDeepArrival(rule);};
    }
    if(node.zoom)m.brainZoom=node.zoom;
    if(typeof node.wheelCurrent==='function'&&typeof m.brainZoom==='function')m.brainWheelZoomCurrent=point=>{
      try{
        if(!node.wheelCurrent()||!hitVisible(m))return false;
        if(point==null)return true;
        const hits=hitStack(point.x,point.y);
        return hits.length===1&&hits[0]===m;
      }catch{return false;}
    };
    // A configured trigger can be an already admitted light/switch. Its
    // graph role is not its device type and a trace must not change its glyph.
    if(node.kind==='input'&&/^(?:light|switch)\.[a-z0-9_]+$/.test(node.key)&&scopedConcrete.has(node.key))
      m.dataset.nodeGlyph=node.key.split('.')[0];
    else if(node.kind==='input')m.dataset.nodeGlyph='sensor';
    else if(node.kind==='rule'||node.kind==='branch')m.dataset.nodeGlyph='rule';
    else if(node.kind==='condition')m.dataset.nodeGlyph='condition';
    else if(node.kind==='helper')m.dataset.nodeGlyph='helper';
    else if(node.kind==='output'&&/^timer\.[a-z0-9_]+$/.test(node.key))m.dataset.nodeGlyph='timer';
    else if(node.kind==='output'&&/^light\.[a-z0-9_]+$/.test(node.key))m.dataset.nodeGlyph='light';
    else if(node.kind==='output'&&/^switch\.[a-z0-9_]+$/.test(node.key))m.dataset.nodeGlyph='switch';
    else if(node.kind==='output'&&fans.some(row=>row.entity===node.key))m.dataset.nodeGlyph='fan';
    if(node.configuredGuard){
      m.dataset.conditionMarker='configured';
      const badge=elem('span','brain-condition-marker','◇');badge.setAttribute('aria-hidden','true');
      m.append(badge);
    }
    // Only the exact camera neuron inside its deliberately opened device
    // can enter Live. The device marker above remains still-preview only.
    if(selectedDevice&&node.original&&deepCameras.has(node.key)&&scopedCameras.includes(node.key)){
      m.brainInlineDetail=true;
      m.brainZoom=()=>{
        const entry=deepCameras.get(node.key);
        if(entry?.startLive?.(false))scene?.flyTo(node.key);
      };
      m.setAttribute('aria-description','Plus oder gezielt hineinzoomen: Livebild. Minus: zurück zum Standbild.');
    }
    if(node.cardAction){
      m.setAttribute('aria-label',node.label+': '+node.cardAction);
      m.onclick=event=>node.open(m,event,()=>m.parentNode===regions&&regions.parentNode===stage&&stage.parentNode===view);
    }
    if(node.quick){
      // The sensor pin is the quick-history action; the list keeps Originalentität separate.
      m.setAttribute('aria-label',node.label+': Verlauf anzeigen');
      m.onclick=event=>{
        if(quickOwner===m&&quickPinned)dismissQuick();
        else{previewSensor(node.quick,m,true,event.detail===0);
          if(event.isTrusted||chosenHitMarker===m)focusClickedSensor(m,node.quick);}
      };
      // Semantic zoom uses the existing inline chart, not a second route or
      // query. The data source still proves exact scope and unit before/after
      // the Recorder request. A binary or untyped reading is not a zoom target.
      if(typeof onSensorDetail==='function'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(node.quick.entity)&&node.quick.unit===null){
        const open=()=>{
          if(quickOwner===m&&quickPinned)return;
          if(!psBinaryHistoryKind(node.quick.entity,latestStates?.[node.quick.entity],node.quick.unit)){closeQuick();return;}
          previewSensor(node.quick,m,true,false);focusClickedSensor(m,node.quick);
        };
        binaryHistoryPins.set(m,{item:node.quick,open});
      }
      if(typeof onSensorDetail==='function'&&/^sensor\.[a-z0-9_]{1,128}$/.test(node.quick.entity)&&
        typeof node.quick.unit==='string'&&node.quick.unit===node.quick.unit.trim()&&
        /^[-+\p{L}\p{N}\p{Sc}°%‰·/^. *_]{1,16}$/u.test(node.quick.unit)){
        m.brainInlineDetail=true;
        m.brainZoom=()=>{
          if(quickOwner===m&&quickPinned)return;
          if(latestStates&&!quickMetadataCurrent(node.quick,latestStates)){closeQuick();return;}
          previewSensor(node.quick,m,true,false);
          // The same deliberate chart focus receipt as a direct marker click:
          // return to its original pose, and never move a retired selection.
          focusClickedSensor(m,node.quick);
        };
      }
      // Preserve the existing climate preview. Newly supported numeric
      // units request Recorder only after deliberate click/keyboard choice.
      const legacyHover=!node.coveragePage&&['°C','°F','%','lx','lux'].includes(node.quick.unit);
      if(legacyHover)m.addEventListener('focus',()=>{if(!restoringHitFocus)previewSensor(node.quick,m);});
      m.addEventListener('blur',()=>{if(dismissedQuickOwner===m)dismissedQuickOwner=null;if(quickOwner===m&&!quickPinned)closeQuick();});
      if(legacyHover)m.addEventListener('pointerenter',event=>{
        if(event.pointerType==='mouse'&&!quickPinned&&(!nativeQuickPeek||event.isTrusted===true))
          previewSensor(node.quick,m,false,false,nativeQuickPeek?{x:event.clientX,y:event.clientY}:null);
      });
      if(legacyHover&&nativeQuickPeek)m.addEventListener('pointermove',event=>{
        if(event.isTrusted!==true||event.pointerType!=='mouse'||quickPinned||quickAdmission?.owner!==m)return;
        quickAdmission.point={x:event.clientX,y:event.clientY};
        if(!quickPeekCurrent(quickAdmission))closeQuick();
      });
      m.addEventListener('pointerleave',event=>{
        if(event.pointerType==='mouse'&&dismissedQuickOwner===m&&event.relatedTarget?.isConnected&&!quickHistory.contains(event.relatedTarget))dismissedQuickOwner=null;
        if(event.pointerType==='mouse'&&quickOwner===m&&!quickPinned&&scope.activeElement!==m)closeQuick();
      });
    }
    if(node.coverageCurrent){
      const click=m.onclick,zoom=m.brainZoom,valid=()=>m.isConnected&&node.coverageCurrent();
      m.onclick=event=>{if(valid())click?.(event);};
      if(zoom)m.brainZoom=(...args)=>{if(valid())return zoom(...args);};
    }
    if(!node.open&&!node.original){m.tabIndex=-1;m.setAttribute('aria-hidden','true');m.style.pointerEvents='none';}
    return m;
  };
  // A local chooser for actual overlapping HTML click targets only. Never
  // infer a hidden point or use 3D/raycast geometry as an action authority.
  const hitChooser=elem('section','brain-hit-choice');hitChooser.dataset.brainHitChoice='';
  hitChooser.hidden=true;hitChooser.setAttribute('role','dialog');hitChooser.setAttribute('aria-label','Überlappende Kartenpunkte auswählen');
  let hitChoice=null,restoringHitFocus=false,chosenHitMarker=null;
  const hitAuthorized=()=>{
    try{return !!zone&&view.isConnected&&!stage.hidden&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      !!scene?.scope&&!scene.scope.spatialOverview&&typeof selectionScopeCurrent==='function'&&selectionScopeCurrent(zone.key)===true;}
    catch{return false;}
  };
  const hitVisible=marker=>{
    if(!marker?.isConnected||!regions.contains(marker)||!marker.matches('button.brain-region[data-brain-key]')||
      marker.hidden||marker.disabled||marker.tabIndex<0||marker.getAttribute('aria-hidden')==='true'||
      marker.hasAttribute('data-brain-live-timer'))return false;
    const style=doc.defaultView.getComputedStyle(marker),r=marker.getBoundingClientRect();
    return style.display!=='none'&&style.visibility==='visible'&&style.pointerEvents!=='none'&&r.width>0&&r.height>0;
  };
  const hitStack=(x,y)=>{
    const rect=stage.getBoundingClientRect();
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<rect.left||x>=rect.right||y<rect.top||y>=rect.bottom||
      x<0||y<0||x>=doc.defaultView.innerWidth||y>=doc.defaultView.innerHeight||typeof scope.elementsFromPoint!=='function')return [];
    const raw=scope.elementsFromPoint(x,y),buttons=[...new Set(raw.map(el=>el.closest?.('button[data-brain-key]')).filter(hitVisible))];
    return buttons;
  };
  const hitGeometry=marker=>{
    const stageRect=stage.getBoundingClientRect(),r=marker.getBoundingClientRect();
    return [r.left-stageRect.left,r.top-stageRect.top,r.width,r.height].map(n=>Math.round(n*100)/100).join('|');
  };
  function restoreHitFocus(marker){
    restoringHitFocus=true;
    try{(hitAuthorized()&&hitVisible(marker)?marker:stage.isConnected&&!stage.hidden?stage:indexTitle).focus({preventScroll:true});}
    finally{restoringHitFocus=false;}
  }
  function closeHitChoice(restore=false){
    const old=hitChoice;if(!old)return;
    hitChoice=null;hitChooser.hidden=true;hitChooser.replaceChildren();
    if(restore)restoreHitFocus(old.origin);
  }
  const hitCurrent=choice=>{
    if(!choice||hitChoice!==choice||!hitAuthorized()||zone!==choice.zone||scene.scope!==choice.scope||
      view.dataset.brainLevel!==choice.level||JSON.stringify(scene.camera)!==choice.camera)return false;
    const rect=stage.getBoundingClientRect(),current=hitStack(rect.left+choice.x,rect.top+choice.y);
    return current.length===choice.items.length&&choice.items.every((item,i)=>
      current[i]===item.marker&&item.key===item.marker.dataset.brainKey&&item.geometry===hitGeometry(item.marker));
  };
  function checkHitChoice(){
    if(!hitChoice)return;
    try{if(!hitCurrent(hitChoice))closeHitChoice(hitChooser.contains(scope.activeElement));}
    catch{closeHitChoice(false);}
  }
  function offerHitChoice(event){
    if(!hitAuthorized()||hitChoice)return false;
    const origin=event.target.closest?.('button[data-brain-key]');
    if(!hitVisible(origin))return false;
    const buttons=hitStack(event.clientX,event.clientY);
    if(buttons.length<2||buttons[0]!==origin)return false;
    if(buttons.length>40||new Set(buttons.map(el=>el.dataset.brainKey)).size!==buttons.length){
      closeQuick();index.open=true;indexTitle.focus({preventScroll:true});return true;
    }
    const rect=stage.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
    const choice={origin,zone,scope:scene.scope,level:view.dataset.brainLevel,camera:JSON.stringify(scene.camera),x,y,
      items:buttons.map(marker=>({marker,key:marker.dataset.brainKey,geometry:hitGeometry(marker)}))};
    // Existing hover-driven unpinned preview may have been scheduled on the
    // pressed target. Choosing here does not start or pin any other history.
    closeQuick();hitChoice=choice;
    const heading=elem('h4','','Welchen Kartenpunkt meinst du?');hitChooser.append(heading);
    for(const item of choice.items){
      const marker=item.marker,name=(marker.title||marker.getAttribute('aria-label')||item.key).slice(0,160);
      const pick=button(hitChooser,name,()=>{
        if(hitChoice!==choice||!pick.isConnected)return;
        if(!hitCurrent(choice)||!hitVisible(marker)){closeHitChoice(true);return;}
        closeHitChoice(false);restoreHitFocus(marker);
        // Replay the existing exact marker action without another pointer
        // pick. Programmatic/keyboard click never enters this chooser.
        if(hitAuthorized()&&zone===choice.zone&&scene.scope===choice.scope&&view.dataset.brainLevel===choice.level&&
          JSON.stringify(scene.camera)===choice.camera&&hitVisible(marker)&&marker.dataset.brainKey===item.key){
          chosenHitMarker=marker;try{marker.click();}finally{chosenHitMarker=null;}
        }
      });
      pick.dataset.brainHitCandidate=item.key;pick.append(elem('small','',item.key));
    }
    const cancel=button(hitChooser,'Abbrechen',()=>{if(hitChoice===choice&&cancel.isConnected)closeHitChoice(true);});cancel.dataset.brainHitCancel='';
    hitChooser.hidden=false;
    const box=hitChooser.getBoundingClientRect(),margin=4;
    const place=(point,origin,length,size,viewport)=>{
      const lo=Math.max(margin,margin-origin),hi=Math.min(length-size-margin,viewport-origin-size-margin);
      return Math.max(margin,Math.min(Math.max(lo,point),Math.max(lo,hi)));
    };
    hitChooser.style.left=`${place(x-box.width/2,rect.left,rect.width,box.width,doc.defaultView.innerWidth)}px`;
    hitChooser.style.top=`${place(y+8,rect.top,rect.height,box.height,doc.defaultView.innerHeight)}px`;
    hitChooser.querySelector('button').focus({preventScroll:true});
    // No action on opening; even if rendering changed during the focus event
    // suppress the original ambiguous click, and close the stale choice.
    checkHitChoice();return true;
  }
  const source=(row,rule)=>({key:row.entity||rule.entity+':'+row.kind,kind:'input',
    label:row.entity?memberName(row.entity):virtual[row.kind]||'Anderer Auslöser'});
  const destination=(rule,entity)=>clean.find(row=>row.key!==zone?.key&&row.key===rule.target_zones?.[entity]);
  const outputNode=(rule,entity,verifiedTarget=false)=>{
    const targetZone=destination(rule,entity);
    const label=memberName(entity)+(targetZone?' · '+targetZone.label:'')+(verifiedTarget?' · Ziel aus Regelspur':'');
    const sourceZone=zone;
    const open=(origin,deliberate=false)=>{
      // Every semantic or visual route must still be the same configured
      // target in the current selected scope. Only presentation differs:
      // a deliberate full-map selection can also animate the arrival.
      if(!origin?.isConnected||!view.contains(origin)||!sourceZone||zone!==sourceZone||!rules.includes(rule)||
        !rule.targets?.includes(entity)||destination(rule,entity)!==targetZone)return;
      try{if(selectionScopeCurrent?.(sourceZone.key)!==true)return;}catch{return;}
      // The named list remains usable when the map cannot be focused.
      if(!deliberate||embedded||!hitAuthorized())return onDrill(targetZone.key);
      cancelSearchFlight();const generation=searchGeneration,manual=scene?.manualCameraRevision??0;
      return Promise.resolve(onDrill(targetZone.key)).then(()=>{
        flyToArrivedZone(targetZone.key,generation,manual,true);
      },()=>{});
    };
    return {key:entity,kind:'output',verifiedTarget,label,
      ...(targetZone?{targetZone:targetZone.key,open}:{})};
  };
  const graph=(batch,detail,extraInputs,extraLights,deviceNodes=[],focusEntities=null)=>{
    const nodes=new Map(),edges=[],associations=[],traceTargets=[],timerKeys=new Set();
    const put=node=>{if(!nodes.has(node.key)||node.verifiedTarget)nodes.set(node.key,node);return node.key;};
    const run=detail&&receipt?.anchor===zone?.key&&receipt.run?.rule===selected?.entity?receipt.run:null;
    for(const sensor of extraInputs)put({key:sensor.entity,kind:'input',label:sensor.name});
    for(const rule of batch){
      for(const timer of rule.timer_targets??[])timerKeys.add(timer);
      const configuredGuard=detail&&Array.isArray(rule.conditions)&&rule.conditions.some(group=>
        Array.isArray(group?.items)&&group.items.some(row=>row?.kind&&row.kind!=='disabled'));
      put({key:rule.entity,kind:'rule',configuredGuard,label:rule.name+(configuredGuard?' · Konfigurierte Bedingungen anzeigen':''),
        open:detail?(configuredGuard?origin=>showConditionPanel({origin}):null):()=>showRule(rule)});
      const sources=(rule.sources??[]).slice();
      if(run?.input)sources.sort((a,b)=>Number(b.entity===run.input)-Number(a.entity===run.input));
      const percentBindings=detail?brainPercentTriggerBindings(rule,inlineRuleParameters):[];
      for(const row of sources){
        const binding=percentBindings.find(item=>item.helper===row.entity&&row.kind==='state');
        const node=source(row,rule);
        if(binding){node.kind='helper';node.binding=binding;
          node.label='Ausleuchtungsziel · '+binding.name+' · '+binding.percent+' %';
          if(onRuleHelper)node.open=origin=>{const anchor=zone?.key;
            return onRuleHelper(anchor,binding,origin,scene?{...scene.camera}:null,()=>zone?.key===anchor&&selected===rule&&view.isConnected);};
        }
        // The helper IS the existing source, not a second or downstream edge.
        edges.push([put(node),rule.entity]);
      }
      if(detail&&rule.steps?.length){
        const stepOffset=stepPage*stepPageSize;
        for(const [index,step] of rule.steps.slice(stepOffset,stepOffset+stepPageSize).entries()){
          const key='branch:'+step.path;
          put({key,kind:'branch',label:'Regelschritt '+(stepOffset+index+1),pathLabel:brainConfiguredStepCaption(step)});
          edges.push([rule.entity,key]);
          const configured=brainConfiguredStepTargets(step);
          const confirmed=receipt?.anchor===zone?.key&&receipt.run?.rule===rule.entity&&receipt.run.action_path===step.path?brainConfiguredStepTraceTargets(step,receipt.run):[];
          for(const entity of [...new Set([...confirmed,...configured])]){
            const verifiedTarget=confirmed.includes(entity);
            const output=put(outputNode(rule,entity,verifiedTarget));
            edges.push([key,output]);
            if(confirmed.includes(entity))traceTargets.push([key,output]);
          }
        }
      }else for(const entity of (rule.targets||[]))edges.push([rule.entity,put(outputNode(rule,entity))]);
      if(detail&&(!embedded||onRuleHelper||passiveConfiguredAssociations===true)){
        const annotation=brainRuleAssociations(rule,inlineRuleParameters,
          (rule.steps??[]).slice(stepPage*stepPageSize,stepPage*stepPageSize+stepPageSize).map(step=>step.path),memberName,id=>scopedConcrete.has(id));
        for(const node of annotation.nodes)put({...node,open:node.configuredReference===true?null:node.kind==='condition'?origin=>showConditionPanel({origin}):origin=>{
          if(onRuleHelper&&node.binding){
            const anchor=zone?.key, binding=node.binding;
            return onRuleHelper(anchor,binding,origin,scene?{...scene.camera}:null,()=>zone?.key===anchor&&selected===rule&&view.isConnected);
          }
          const slot=controls.querySelector('.brain-inline-rule-comparison');
          if(slot){slot.tabIndex=-1;slot.focus({preventScroll:true});slot.scrollIntoView({block:'nearest'});}
          else showConditionPanel({showTargets:true,origin});
        }});
        associations.push(...annotation.links);
      }
    }
    const assignedKeys=new Set(extraLights.map(item=>item.entity));
    for(const light of extraLights)put({key:light.entity,kind:'output',label:light.name});
    for(const node of deviceNodes)put(node);
    if(focusEntities){
      for(const row of brainDeviceRuleRelations(batch,focusEntities))for(const id of new Set([...row.conditions,...row.thresholds])){
        if(!nodes.has(id))put({key:id,kind:'input',label:scopedNames.get(id)||memberName(id)});
        if(!edges.some(([a,b])=>a===id&&b===row.rule.entity))associations.push([id,row.rule.entity]);
      }
    }
    const incident=focusEntities?edges.filter(([from,to])=>focusEntities.has(from)||focusEntities.has(to)):edges;
    const focusKeys=focusEntities?new Set([...focusEntities,...incident.flat(),...associations.flat()]):null;
    const limited=[],omitted={};
    for(const kind of ['input','condition','rule','branch','helper','output','device']){
      const members=[...nodes.values()].filter(node=>node.kind===kind&&(!focusKeys||focusKeys.has(node.key)));
      if(kind==='output')members.sort((a,b)=>Number(!!b.verifiedTarget)-Number(!!a.verifiedTarget)||Number(timerKeys.has(b.key))-Number(timerKeys.has(a.key))||Number(assignedKeys.has(b.key))-Number(assignedKeys.has(a.key)));
      omitted[kind]=Math.max(0,members.length-8);
      limited.push(...members.slice(0,8));
    }
    const shown=new Set(limited.map(node=>node.key));
    const visibleEdge=([a,b])=>shown.has(a)&&shown.has(b);
    return {nodes:limited,links:[...incident,...associations].filter(visibleEdge),configurationLinks:associations.filter(visibleEdge),traceTargets:traceTargets.filter(visibleEdge),timerKeys,omitted};
  };
  // Whole-zone configured map is a bounded display of the already admitted
  // entities and rules. No discovery, inferred sequence, or extra read.
  const completeZoneGraph=deviceNodes=>{
    const displayIds=inventoryIds();
    if(displayIds.size>40||rules.length>40||deviceNodes.length>40)return null;
    const nodes=new Map(),edges=new Map(),associations=new Map(),timerKeys=new Set();
    const put=node=>{if(!nodes.has(node.key))nodes.set(node.key,node);};
    const pair=(into,a,b)=>{if(nodes.has(a)&&nodes.has(b)&&a!==b)into.set(JSON.stringify([a,b]),[a,b]);};
    const ruleCounts=new Map();for(const rule of rules)ruleCounts.set(rule?.entity,(ruleCounts.get(rule?.entity)??0)+1);
    if(inventoryCoverage.sensorsIncomplete||!Object.hasOwn(inventoryCoverage,'topologyUnavailable')||
       rules.some(rule=>!/^automation\.[a-z0-9_]{1,128}$/.test(rule?.entity??'')||ruleCounts.get(rule.entity)!==1))return null;
    for(const id of displayIds){
      const kind=/^(sensor|binary_sensor)\./.test(id)?'input':/^(input_[a-z_]+|timer|counter|schedule)\./.test(id)?'helper':'output';
      put({key:id,kind,label:inventoryName(id)||memberName?.(id)||id});
    }
    for(const rule of rules)nodes.set(rule.entity,{key:rule.entity,kind:'rule',label:rule.name||rule.entity,open:()=>showRule(rule)});
    for(const node of deviceNodes)put(node);
    if(manual?.targets.size&&!nodes.has(manual.helper))put({key:manual.helper,kind:'input',label:'Manueller Modus'});
    if(!nodes.size||nodes.size>40)return null;
    for(const rule of rules){
      if([rule.sources,rule.targets,rule.timer_targets].some(rows=>rows!=null&&(!Array.isArray(rows)||rows.length>128))||
         !boundedCoverageConditions(rule))return null;
      for(const row of rule.sources??[])if(displayIds.has(row?.entity))pair(edges,row.entity,rule.entity);
      for(const id of rule.targets??[])if(displayIds.has(id))pair(edges,rule.entity,id);
      for(const id of rule.timer_targets??[])if(scopedConcrete.has(id))timerKeys.add(id);
      if(rule.conditions!=null){
        // Use the same recursive already-admitted relation projection as the
        // dense map: nested AND/OR/NOT subjects and literal threshold helpers
        // are configured associations, never execution or control authority.
        const guards=brainDeviceRuleRelations([rule],displayIds)[0];
        for(const id of [...(guards?.conditions??[]),...(guards?.thresholds??[])])pair(associations,id,rule.entity);
      }
    }
    // One edge may be both a trigger and condition; keep the trigger edge
    // and leave the full condition semantics in the existing rule detail.
    for(const key of edges.keys())associations.delete(key);
    if(edges.size+associations.size>128)return null;
    return {nodes:[...nodes.values()],links:[...edges.values(),...associations.values()],configurationLinks:[...associations.values()],traceTargets:[],timerKeys,omitted:{}};
  };

  function paintSelectedSegmentProof(active){
    let current=false;
    try{current=active===true&&view.isConnected&&!view.hidden&&view.dataset.brainLevel==='zone'&&!!zone&&
      miniAnatomy?.anchor===zone.key&&!!miniAnatomy.presentation?.selectedVisualId&&miniAnatomy.presentation.segmentOnly!==true&&miniAnatomy.presentation.symbolicAssignmentOnly!==true&&miniAnatomy.current()===true;}catch{}
    scene?.setSelectedCurrentPath?.(current);
  }
  // The selected mesh belongs to one exact admitted zone. Presence is a
  // separate current State sample, never a proof of an executing rule.
  function refreshSelectedSegmentPresence(){
    const owner=scene,binding=miniAnatomy,anchor=zone?.key,renderer=owner?.anatomyRenderer,model=owner?.scope,states=latestStates;
    let row=null;
    try{if(states&&typeof anchor==='string'&&Object.hasOwn(states,anchor))row=states[anchor];}catch{}
    const sameBinding=()=>!!binding&&miniAnatomy===binding&&!binding.presenceRetired&&binding.anchor===anchor&&zone?.key===anchor&&
      !!binding.presentation?.selectedVisualId&&binding.presentation.symbolicAssignmentOnly!==true&&binding.result==='ready'&&
      binding.note?.isConnected===true&&!!renderer&&binding.renderer===renderer&&scene===owner&&owner.anatomyRenderer===renderer&&
      owner.scope===model&&model?.spatialOverview===false&&owner.anatomyMini===true;
    const physical=()=>owner.stage===stage&&owner.view===view&&host.isConnected&&host.ownerDocument===doc&&
      view.isConnected&&view.ownerDocument===doc&&view.parentElement===host&&
      stage.isConnected&&stage.ownerDocument===doc&&stage.parentElement===view;
    const basis=()=>sameBinding()&&physical()&&!mapFailed&&!denseWithdrawn&&!host.hidden&&!view.hidden&&
      ['zone','device'].includes(view.dataset.brainLevel)&&!stage.hidden&&
      stage.dataset.anatomyMini==='true'&&stage.dataset.anatomyUnderlay==='true'&&
      !doc.hidden&&doc.visibilityState!=='hidden';
    // Moving a connected view to another host is still a retired physical
    // presentation, not a way to reuse an old State witness.
    const physicalCurrent=()=>{
      if(!sameBinding())return false;
      if(!physical()){binding.presenceRetired=true;return false;}
      return true;
    };
    const current=()=>{
      try{
        if(!physicalCurrent()||!basis())return false;
        let admitted=false;try{admitted=binding.current()===true;}catch{}
        if(!admitted){binding.presenceRetired=true;return false;}
        if(!physicalCurrent()||!basis()||latestStates!==states||!states||!Object.hasOwn(states,anchor)||states[anchor]!==row)return false;
        return !!row&&typeof row==='object'&&!Array.isArray(row)&&Object.hasOwn(row,'entity_id')&&row.entity_id===anchor&&
          Object.hasOwn(row,'state')&&row.state==='on'&&Object.hasOwn(row,'attributes')&&
          !!row.attributes&&typeof row.attributes==='object'&&!Array.isArray(row.attributes)&&
          !row.attributes.restored&&!row.attributes.assumed_state;
      }catch{return false;}
    };
    owner?.setSelectedPresence?.(current()?current:null);
  }
  function resetActivePaths(){
    scene?.setSelectedCurrentPath?.(false);
    clearTimeout(activePathsTimeout);activePathsTimeout=null;activePathsScheduledFor=null;
    activePaths=[];activePathsLease=0;activePathsDeadline=0;activePathStatus='unavailable';activePathsStartup=false;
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
  const clearOnHidden=()=>{if(doc.hidden||doc.visibilityState==='hidden'){if(deviceSensorReturn?.parent)deviceSensorReturn.parent.disabled=true;deviceSensorReturn=null;scene?.setSelectedPresence?.(null);scene?.syncOverviewCurrentProof?.(false);retireSymbolicAssignment();if(nativeQuickPeek&&!quickPinned&&quickOwner)closeQuick();presenceArrival.clear();withdrawDenseCoverage();finishDeviceListFocus();closeHitChoice(false);clearPassiveTimers();}if(doc.hidden){if(typeof refreshReportedRunning==='function')refreshReportedRunning(null);clearConfiguredNextTime();closeAssistant();cancelSearchFlight();resetActivePaths();highlight();for(const entry of deepCameras.values())entry.suspend?.();}updateCountdowns();};
  doc.addEventListener('visibilitychange',clearOnHidden);
  // A scroll can clip a focused peek without moving its local map point.
  const quickPeekScroll=()=>{if(nativeQuickPeek&&!quickPinned&&quickOwner)syncQuickPeek();};
  if(nativeQuickPeek){
    doc.addEventListener('scroll',quickPeekScroll,{capture:true,passive:true});
    if(scope!==doc)scope.addEventListener('scroll',quickPeekScroll,{capture:true,passive:true});
  }
  function refreshActivePaths(){
    const now=Date.now(),elapsed=performance.now();
    // Absolute HA timer dates and the accepted monotonic evidence horizon
    // are both upper bounds. A local wall-clock adjustment cannot renew either.
    const leaseExpired=now>=activePathsLease||!(elapsed<activePathsDeadline);
    const startupExpired=activePathsStartup&&(leaseExpired||
      (activePaths.length>0&&activePaths.every(path=>path.expires<=now||!(elapsed<path.timerMapDeadline))));
    activePaths=activePaths.filter(path=>{
      const output=latestStates?.[path.output],timer=latestStates?.[path.timer],ruleState=latestStates?.[path.rule];
      const valid=!leaseExpired&&path.expires>now&&elapsed<path.timerMapDeadline&&timerActive(path.timer)&&brainStrictPathState(timer,path.timer,'active')&&
        sameBrainActiveRuleInterval(path.ruleInterval,ruleState,path.rule)&&
        Date.parse(timer.attributes?.finishes_at)===path.expires&&brainStrictPathState(output,path.output,'on')&&
        sameMarker(path.timerMarker,timer)&&sameMarker(path.outputMarker,output)&&
        !output.attributes?.restored&&!output.attributes?.assumed_state;
      // A reported zero runs withdraws only the waiting hint. It does not
      // prove a completed trace, change the timer proof, or create a flash.
      if(valid&&path.waiting&&ruleState.attributes?.current===0)path.waiting=false;
      return valid;
    });
    if(activePathStatus==='snapshot'&&(!activePaths.length||leaseExpired)||
       activePathStatus==='empty'&&leaseExpired)activePathStatus=startupExpired?'expired':'unavailable';
    setHidden(activeLane,!observePaths||!zone||!!selectedSensor||doc.hidden);
    const showCue=!activeLane.hidden&&!!activePaths.length;
    stage.toggleAttribute('data-active-light-paths',showCue);
    const scopedCue=!activeLane.hidden&&receipt?.scopedObserved===true&&receipt?.live===true&&
      receipt.anchor===zone?.key&&!!receipt.run&&performance.now()<receipt.until;
    paintSelectedSegmentProof(showCue||scopedCue);
    if(showCue){
      const label=activePaths.length===1?'1 belegter, laufender Pfad · Zur Pfadliste':
        activePaths.length+' belegte, laufende Pfade · Zur Pfadliste';
      if(activeCue.textContent!==label)activeCue.textContent=label;
      setHidden(activeCue,false);
    }else if(!activeCue.hidden)clearActiveCue();
    const message={loading:'Aktueller Stand wird geprüft …',empty:'Derzeit kein laufender Pfad belegt.',
      unavailable:'Kein aktueller Live-Stand verfügbar.',expired:'Momentaufnahme abgelaufen · Regelspuren lesen',
      snapshot:activePathsStartup?'Aktive Pfade beim Öffnen geprüft':'',
      ...(activePathsStartup?{empty:'Aktive Pfade beim Öffnen geprüft · Kein laufender Pfad belegt.'}:{})}[activePathStatus];
    if(activeMessage.textContent!==message)activeMessage.textContent=message;
    setHidden(activeMessage,!message);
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

    // Use the same proved logical execution pairs as the running-edge painter.
    // A selected output branch can be in this map even when its input is
    // outside or its line is not drawable from this camera angle. The rule
    // marker/list retain current evidence; configuration alone never maps it.
    const configuredPairs=new Set(activePaths.length?configurationLinks.map(pair=>JSON.stringify(pair)):[]);
    const mappedExecutionPairs=new Set(activePaths.length?(links??[]).map(pair=>JSON.stringify(pair)).filter(key=>!configuredPairs.has(key)):[]);
    const rows=activePaths.map(path=>{
      const key=pathKey(path);
      let number=activeNumbers.get(key);
      if(!number){
        number=1;while(usedNumbers.has(number))number++;
        activeNumbers.set(key,number);usedNumbers.add(number);
      }
      const rule=rules.find(row=>row.entity===path.rule);
      const inMap=visibleRules.has(path.rule)&&[...brainCurrentPathPairs([path],selected)].some(key=>mappedExecutionPairs.has(key));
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
      badge.setAttribute('aria-hidden','true');
      const caption=node.querySelector('.brain-rule-node-caption');
      if(caption)caption.prepend(badge);else node.append(badge);
    }
    const qualifiedSteps=new Map();
    for(const path of activePaths){
      const key=pathKey(path);
      if(qualifiedSteps.has(key)){qualifiedSteps.set(key,null);continue;}
      const owners=rules.filter(rule=>rule.entity===path.rule);
      const output=owners.length===1?brainCurrentOutputStep(path,owners[0]):null;
      const timer=output?brainCurrentTimerStep(path,owners[0],output):null;
      qualifiedSteps.set(key,output?{output:brainConfiguredPathLabel(output.path),
        timer:timer?brainConfiguredPathLabel(timer.path):''}:null);
    }
    // A changed configured branch must retire its qualified caption even if
    // the same current receipt still occupies this list row.
    const signature=JSON.stringify([rows,[...qualifiedSteps]]);
    if(signature!==activeListSignature){
      activeListSignature=signature;
      const focusedPath=activeList.contains(scope.activeElement)?scope.activeElement.dataset.pathJump:null;
      const jumpButtons=new Map();
      activeList.replaceChildren(...rows.map(({key,number,inMap,ruleId,timer,names,expires,outputLabel,waiting,sharedTimer,stepNumber,output,outputStep})=>{
        const item=elem('li','brain-active-path-row'), roles=elem('dl','brain-active-path-roles');
        const rule=rules.find(row=>row.entity===ruleId),captions=qualifiedSteps.get(key);
        for(const [roleIndex,label] of ['Auslöser','Regel',sharedTimer?'Gemeinsamer Nachlauf':'Nachlauf',outputLabel].entries()){
          const pair=elem('div',''),value=elem('dd','');
          if(roleIndex===1&&rule){
            const jump=elem('button','brain-path-rule-jump',names[roleIndex]);
            jump.type='button';jump.dataset.pathJump='rule:'+key;
            jump.setAttribute('aria-label','Regel öffnen: '+names[roleIndex]);
            jump.onclick=()=>{
              if(!jump.isConnected)return;
              const paths=activePaths.filter(path=>pathKey(path)===key),owners=rules.filter(row=>row.entity===ruleId);
              if(paths.length!==1||owners.length!==1||activePathsLease<=Date.now()||paths[0].expires<=Date.now()||
                !(performance.now()<activePathsDeadline&&performance.now()<paths[0].timerMapDeadline))return;
              const current=owners[0],exact=brainCurrentOutputStep(paths[0],current);
              if(exact){showRule(current,null,null,exact.path);return;}
              const linked=(current.steps??[]).filter(step=>brainConfiguredStepTargets(step).includes(timer));
              if(linked.length===1)showRule(current,timer,linked[0].path);
              else showRule(current);
            };
            jumpButtons.set(jump.dataset.pathJump,jump);value.append(jump);
          }else{
            value.textContent=names[roleIndex];
            if(roleIndex===2&&captions?.timer)value.append(' ',elem('span','brain-active-path-exact-step',captions.timer));
            if(roleIndex===3&&stepNumber!==null){
              const paths=activePaths.filter(path=>pathKey(path)===key);
              const step=paths.length===1?brainCurrentOutputStep(paths[0],rule):null;
              if(step){
                const jump=elem('button','brain-active-path-output-jump','Schritt '+stepNumber);
                jump.type='button';jump.dataset.pathJump='output:'+key;
                jump.setAttribute('aria-label','Zu Schritt '+stepNumber+': '+names[roleIndex]);
                if(captions?.output)jump.setAttribute('aria-description',captions.output);
                jump.onclick=()=>{
                  if(!jump.isConnected)return;
                  const paths=activePaths.filter(path=>pathKey(path)===key&&path.outputStep===outputStep),owners=rules.filter(row=>row.entity===ruleId);
                  if(paths.length!==1||owners.length!==1||activePathsLease<=Date.now()||paths[0].expires<=Date.now()||
                !(performance.now()<activePathsDeadline&&performance.now()<paths[0].timerMapDeadline))return;
                  const current=owners[0],exact=brainCurrentOutputStep(paths[0],current);
                  if(!exact)return;
                  showRule(current,null,null,exact.path);
                  const marker=[...list.querySelectorAll('[data-brain-list-step]')]
                    .find(row=>row.dataset.brainListStep==='branch:'+outputStep);
                  if(marker){
                    index.open=true;marker.tabIndex=-1;marker.focus({preventScroll:true});
                    marker.scrollIntoView({block:'nearest'});
                  }
                };
                jumpButtons.set(jump.dataset.pathJump,jump);value.append(' ',jump);
                if(captions?.output)value.append(' ',elem('span',/^action\/0\/(?:then|choose\/[0-7]\/sequence)\/[0-4]$/.test(step.path)?
                  'brain-active-path-branch-cue':'brain-active-path-exact-step',captions.output));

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
    const expires=activePathStatus==='snapshot'||activePathStatus==='empty'?
      Math.min(activePathsDeadline,...activePaths.map(path=>path.timerMapDeadline)):null;
    if(expires!==activePathsScheduledFor){
      clearTimeout(activePathsTimeout);activePathsTimeout=null;activePathsScheduledFor=expires;
      if(expires!==null)activePathsTimeout=setTimeout(()=>{activePathsTimeout=null;activePathsScheduledFor=null;highlight();},Math.max(1,expires-performance.now()));
    }
  }
  let focusedStep=null;
  const stepFocusButtons=new Map();
  const highlight=()=>{
    if(receipt?.scopedObserved===true&&receipt.live&&(doc.hidden||performance.now()>=receipt.until)){
      receipt=doc.hidden?null:{...receipt,live:false,scopedObserved:false};scene?.setVerifiedRoute(receipt?.anchor??null,false);
      if(doc.hidden)recentReceipts=null;
    }
    refreshActivePaths();syncLiveTimerMap();renderCompletedRunCue();
    const run=receipt&&receipt.anchor===zone?.key?receipt.run:null,delayReceipt=brainRunMatchesConfiguredWait(rules,run);
    const recent=recentReceipts&&recentReceipts.anchor===zone?.key?recentReceipts.runs:null;
    const entries=[];
    for(const observed of recent??(run?[run]:[])){
      const matchedRule=rules.find(rule=>rule.entity===observed.rule);
      const stepIndex=matchedRule?(matchedRule.steps??[]).findIndex(step=>step.path===observed.action_path):-1;
      const timestamp=Date.parse(observed.started);
      if(stepIndex<0||!Number.isFinite(timestamp))continue;
      const delayedPath=brainRunMatchesConfiguredWait([matchedRule],observed);
      const names=[memberName(observed.input),matchedRule.name,delayedPath?
        'Regelpfad '+(stepIndex+1)+' · Regelspur erreicht diesen Pfad · Konfiguration des Laufs nicht bestätigt':'Regelschritt '+(stepIndex+1)];
      if(!delayedPath&&observed.resolved_targets?.length)
        names.push('Ziel aus Regelspur: '+observed.resolved_targets.map(memberName).join(', '));
      const isFresh=!!receipt?.live&&['started','input','rule','action_path'].every(key=>observed[key]===run?.[key]);
      const when=isFresh?new Date(timestamp).toLocaleTimeString('de-DE'):
        new Date(timestamp).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'medium'});
      entries.push((isFresh?(receipt.scopedObserved===true?(delayedPath?'Neu beobachteter Lauf/Regelpfad · ':'Neu beobachteter Lauf/Regelschritt · '):'Neu bestätigt · '):'')+when+' · '+names.join(' → '));
    }
    setHidden(verifiedLane,!entries.length);
    const oldEntries=Array.from(verifiedPath.children,item=>item.textContent);
    if(JSON.stringify(oldEntries)!==JSON.stringify(entries))
      verifiedPath.replaceChildren(...entries.map(text=>elem('li','',text)));
    if(!links){setHidden(ruleReceiptNote,true);refreshLegend();return;}
    const configuredPairs=new Set(configurationLinks.map(pair=>JSON.stringify(pair)));
    const graphLinks=links.concat(liveTimerEdges);
    const executionEdges=graphLinks.filter(pair=>!configuredPairs.has(JSON.stringify(pair)));
    const pairs=[];
    if(run){
      if(executionEdges.some(([a,b])=>a===run.input&&b===run.rule))pairs.push([run.input,run.rule]);
      const step='branch:'+run.action_path;
      if(!delayReceipt&&executionEdges.some(([a,b])=>a===run.rule&&b===step))pairs.push([run.rule,step]);
    }
    const showReceipt=!embedded&&!mapFailed&&!selectedSensor&&selected&&run?.rule===selected.entity&&pairs.length>0;
    setHidden(ruleReceiptNote,!showReceipt);
    if(showReceipt){
      const label=receipt.live?(receipt.scopedObserved===true?'Neu beobachteter Lauf/Regelschritt':'Neu bestätigt'):'Historische Regelspur';
      const when=Date.parse(run.started),dated=!receipt.live&&Number.isFinite(when)?
        ' · Laufbeginn '+new Date(when).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'medium'}):'';
      const text=label+dated+' · Kein Nachweis für den aktuellen Gerätezustand.'+
        (delayReceipt?' Regelspur erreicht diesen Pfad · Konfiguration des Laufs nicht bestätigt.':'');
      if(ruleReceiptNote.textContent!==text)ruleReceiptNote.textContent=text;
    }
    for(const [key,note] of stepProofLabels){
      const label=run?.rule===selected?.entity&&key==='branch:'+run?.action_path?
        (delayReceipt?'Regelspur erreicht diesen Pfad · Konfiguration des Laufs nicht bestätigt':
          receipt?.live?(receipt.scopedObserved===true?'Neu beobachteter Regelschritt':'Neu bestätigt'):'Früher bestätigt'):'';
      if(note.textContent!==label)note.textContent=label;
      setHidden(note,!label);
    }
    const activeTimers=links.filter(([,key])=>timerKeys.has(key)&&timerActive(key));
    activeTimerKey=JSON.stringify(activeTimers);
    const currentPairs=brainCurrentPathPairs(activePaths,selected);
    const running=executionEdges.filter(pair=>currentPairs.has(JSON.stringify(pair)));
    const focused=links.filter(([from,to])=>focusedStep&&(from===focusedStep||to===focusedStep));
    const scopedResolved=receipt?.scopedObserved===true&&run&&!selected&&!delayReceipt?
      executionEdges.filter(([a,b])=>a===run.rule&&run.resolved_targets?.includes(b)):[];
    // The direct owning App may supply an exact current-pairs reader from
    // its selected finished trace. It cannot grant native timer authority.
    // Bind this callback to the actual selected rule, historical receipt and
    // physical renderer. Camera redraws must recheck it, not reuse old rows.
    const effectBasis=!embedded&&!mapFailed&&typeof readCurrentStockEffect==='function'&&scene&&
      selected&&zone&&!selectedSensor&&!selectedDevice&&receipt?.live===false&&run?.rule===selected.entity&&view.dataset.brainLevel==='rule'?
      {scene,zone,selected,receipt,scope:scene.scope}:null;
    const currentStockEffect=effectBasis?()=>{
      try{
        if(doc.hidden||doc.visibilityState==='hidden'||view.hidden||!view.isConnected||!stage.isConnected||stage.parentNode!==view||
           scene!==effectBasis.scene||scene.scope!==effectBasis.scope||zone!==effectBasis.zone||selected!==effectBasis.selected||
           receipt!==effectBasis.receipt||selectedSensor||selectedDevice||view.dataset.brainLevel!=='rule')return [];
        const rows=readCurrentStockEffect(zone.key,selected.entity);
        if(!Array.isArray(rows)||!Object.isFrozen(rows)||rows.length!==5||rows.some(row=>!Array.isArray(row)||!Object.isFrozen(row)||row.length!==2||
          row.some(id=>typeof id!=='string'))||new Set(rows.map(row=>JSON.stringify(row))).size!==5)return [];
        const keys=new Set(executionEdges.map(row=>JSON.stringify(row)));
        return rows.every(row=>keys.has(JSON.stringify(row)))?rows:[];
      }catch{return [];}
    }:null;
    const waitingBasis=typeof readCurrentStockWaiting==='function'&&!embedded&&!observePaths&&inlineEntityDetailsMode==='stock-direct'&&
      !mapFailed&&scene&&selected&&zone&&!receipt&&!selectedSensor&&!selectedDevice&&view.dataset.brainLevel==='rule'?
      {scene,zone,selected,scope:scene.scope,links,configurationLinks,currentNodes}:null;
    const currentStockWaiting=waitingBasis?()=>{
      const current=()=>!doc.hidden&&doc.visibilityState!=='hidden'&&!view.hidden&&view.isConnected&&stage.isConnected&&stage.parentNode===view&&
        scene===waitingBasis.scene&&scene.scope===waitingBasis.scope&&zone===waitingBasis.zone&&selected===waitingBasis.selected&&
        links===waitingBasis.links&&configurationLinks===waitingBasis.configurationLinks&&currentNodes===waitingBasis.currentNodes&&
        !receipt&&!selectedSensor&&!selectedDevice&&view.dataset.brainLevel==='rule';
      try{
        if(!current())return [];
        const path=readCurrentStockWaiting(zone.key,selected.entity);
        return current()?brainStockWaitingPairs(path,selected,executionEdges,configurationLinks,currentNodes):[];
      }catch{return [];}
    }:null;
    scene?.setSemanticGraph(graphLinks,{pairs,resolved:[...traceTargets,...scopedResolved],activeTimers,running,focused,configuration:configurationLinks,live:receipt?.live,
      ...(currentStockEffect?{currentStockEffect}:{}),...(currentStockWaiting?{currentStockWaiting}:{})});
    refreshLegend();
  };
  function failMap(focused=null){
    if(mapFailed)return;
    mapFailed=true;presenceArrival.clear();closeHitChoice(false);
    scene?.destroy();scene=null;
    view.hidden=false;
    stage.hidden=camera.hidden=legend.hidden=true;
    mapNotice.hidden=false;
    mapNotice.textContent='3D-Karte nicht verfügbar. Zonen, Sensoren und Regeln bleiben als Liste nutzbar.';
    refreshLegend();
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
  const deviceReadings=new Map(),deviceEnergyReadings=new Map(),mediaRows=new Map(),deviceReturns=new Map(),deviceGlyphPins=new Map();
  const outletGlyph=(key,states)=>scopedConcrete.has(key)?psEntityGlyph(key,states?.[key]):'switch';
  const exactDeviceGlyph=(key,states)=>{
    if(!scopedConcrete.has(key))return null;
    if(scopedPlayers.includes(key)||scopedCameras.includes(key)||fans.some(row=>row.entity===key)||
       lights.some(row=>row.entity===key)||/^(climate|vacuum|sensor|binary_sensor|cover)\./.test(key))return psEntityGlyph(key,states?.[key]);
    return null;
  };
  const numericPins=new Map(),binaryHistoryPins=new Map();
  const deepMedia=new Map();
  const deepCameras=new Map();
  function clearCameras(){
    for(const entry of deepCameras.values())entry.dispose?.();
    deepCameras.clear();
  }
  function showDeepCamera(parent,key,deferPreview=false){
    if(!cameraAdapter){
      // A direct selected device has no legacy camera adapter. Offer its
      // existing local entity detail, not an automatic still or stream.
      if(embedded||inlineEntityDetailsMode!=='stock-direct'||typeof onEntityDetails!=='function'||
         typeof selectionScopeCurrent!=='function'||typeof canEntityDetails!=='function')return;
      const origin=zone,device=selectedDevice;
      const admitted=()=>!!origin&&!!device&&zone===origin&&selectedDevice===device&&
        scopedDevices.includes(device)&&scopedDevices.filter(row=>row.entities.includes(key)).length===1&&
        device.entities.includes(key)&&scopedCameras.filter(id=>id===key).length===1&&
        scopedConcrete.has(key)&&canEntityDetails(key)===true;
      if(!admitted())return;
      const slot=elem('div','brain-direct-camera-choice');parent.append(slot);
      const caption='Kamera ansehen · Standbild: '+(memberName?.(key)||key);
      const open=button(slot,caption,()=>{});open.dataset.brainKey=key;
      open.setAttribute('aria-label',caption);
      const present=()=>admitted()&&view.isConnected&&!view.hidden&&!doc.hidden&&doc.visibilityState!=='hidden'&&
        view.dataset.brainLevel==='device'&&parent===controls&&controls.parentNode===view&&
        slot.parentNode===parent&&open.parentNode===slot&&open.isConnected&&open.ownerDocument===doc&&
        !open.disabled&&!open.closest('[hidden],[aria-hidden="true"]')&&
        Array.from(open.getClientRects()).some(rect=>rect&&Number.isFinite(rect.width)&&rect.width>0&&
          Number.isFinite(rect.height)&&rect.height>0);
      open.onclick=event=>{
        if(event?.isTrusted!==true||event.type!=='click'||event.currentTarget!==open||![2,3].includes(event.eventPhase)||
           typeof event.composedPath!=='function'||!event.composedPath().includes(open))return;
        try{if(present()&&selectionScopeCurrent(origin.key)===true&&present())onEntityDetails(key,open);}catch{}
      };
      return;
    }
    const slot=elem('div','brain-deep-camera');parent.append(slot);
    const anchor=zone.key,device=selectedDevice;
    const entry={view:null,request:0,liveIntent:false,watchScope:null,watchReady:null,stopWatch:null};deepCameras.set(key,entry);
    const valid=()=>slot.isConnected&&zone?.key===anchor&&selectedDevice===device&&deepCameras.get(key)===entry;
    const available=()=>{
      if(doc.hidden||cameraAdapter.current?.(anchor,key)===false)return false;
      const state=latestStates?.[key];
      return state?.entity_id===key&&typeof state.state==='string'&&!['unknown','unavailable'].includes(state.state)&&
        !state.attributes?.restored&&!state.attributes?.assumed_state;
    };
    const status=elem('p','');status.setAttribute('role','status');slot.append(status);
    const actions=elem('div','');slot.append(actions);
    const live=button(actions,'In Kamera zoomen · Livebild',()=>entry.startLive?.(true));
    const back=button(actions,'Zurück zum Standbild',()=>entry.returnToStill?.());
    const reopen=button(actions,'Standbild erneut öffnen',()=>void show(false));
    live.hidden=back.hidden=reopen.hidden=true;
    const picture=elem('div','');slot.append(picture);
    let showingLive=false;
    const stopWatch=()=>{entry.stopWatch?.();entry.stopWatch=null;entry.watchScope=null;entry.watchReady=null;};
    entry.dispose=()=>{entry.request++;stopWatch();entry.view?.destroy();entry.liveIntent=false;};
    const clear=message=>{
      if(status.textContent===message&&!reopen.hidden&&live.hidden&&back.hidden)return;
      entry.request++;stopWatch();entry.view?.hide();live.hidden=back.hidden=true;reopen.hidden=false;showingLive=false;entry.liveIntent=false;status.textContent=message;
    };
    entry.suspend=()=>clear('Kamerawiedergabe beendet. Standbild bei Bedarf erneut öffnen.');
    entry.startLive=(focusBack)=>{
      if(!valid()||!available()||live.hidden||entry.liveIntent||!picture.querySelector('img'))return false;
      // A second explicit camera selection must not leave the first one streaming.
      for(const other of deepCameras.values())if(other!==entry&&other.liveIntent)other.suspend?.();
      void show(true,{focusBack});return true;
    };
    entry.returnToStill=()=>{
      if(!entry.liveIntent||!valid())return false;
      void show(false);return true;
    };
    entry.update=()=>{
      if(valid()&&!available())clear('Kamera derzeit nicht verfügbar.');
    };
    async function show(withStream,{focusBack=false}={}){
      if(!valid()||!available())return clear('Kamera derzeit nicht verfügbar.');
      entry.liveIntent=withStream;
      const request=++entry.request;
      const current=()=>valid()&&request===entry.request&&available();
      entry.view?.hide();live.hidden=reopen.hidden=true;back.hidden=!withStream;
      status.textContent='Kamerazugriff wird geprüft …';
      try{
        const [module,access]=await Promise.all([import('./zone-camera-detail-v1.js'),cameraAdapter.access(anchor,key)]);
        if(!current())return;
        if(access?.anchor!==anchor||access.entity!==key||access.authorized!==true)throw Error('camera scope');
        const watchScope=module.cameraWatchScope(access.scope_watch,anchor,key);
        if(access.scope_watch!==undefined&&!watchScope)throw Error('camera watch scope');
        if(entry.watchScope&&JSON.stringify(entry.watchScope)!==JSON.stringify(watchScope)){
          clear('Kamerazugriff oder Zuordnung geändert. Standbild bei Bedarf erneut öffnen.');return;
        }
        if(watchScope&&!entry.watchScope){
          entry.watchScope=watchScope;
          const watch=cameraAdapter.watch?.((type,data)=>{
            if(valid()&&entry.watchScope===watchScope&&(type==='disconnected'||module.cameraScopeAffected(watchScope,type,data)))
              clear('Kamerazugriff oder Zuordnung geändert. Standbild bei Bedarf erneut öffnen.');
          });
          if(!watch||typeof watch.stop!=='function')throw Error('camera registry watch');
          entry.stopWatch=watch.stop;entry.watchReady=watch.ready;
        }
        if(entry.watchScope){
          const ready=await entry.watchReady;
          if(!current())return;
          if(!ready)throw Error('camera registry watch');
        }
        if(!entry.view)entry.view=module.mountZoneCameraDetail(picture,{anchor,entity:key,name:memberName?.(key),scopeCurrent:()=>valid()&&available(),
          loadSnapshot:request=>valid()&&available()?cameraAdapter.snapshot(request):null,
          loadStream:request=>valid()&&available()?cameraAdapter.stream(request):null});
        const browserCanStream=Boolean(doc.createElement('video').canPlayType('application/vnd.apple.mpegurl'));
        showingLive=withStream&&access.canStream===true&&browserCanStream;
        entry.liveIntent=showingLive;
        status.textContent='';
        // Back is visible even while the live request is outstanding, and
        // immediately aborts that cycle before a new scoped preview is read.
        back.hidden=!showingLive;
        await entry.view.show({depth:showingLive?'camera-detail':'camera-preview',authorized:true,revision:access.revision,canStream:access.canStream});
        if(!current())return;
        live.hidden=showingLive||access.canStream!==true||!browserCanStream||!picture.querySelector('img');
        if(!picture.querySelector('img')&&!picture.querySelector('video'))reopen.hidden=false;
        if(access.canStream===true&&!browserCanStream)status.textContent='Livebild in diesem Browser nicht verfügbar. Standbild bleibt nutzbar.';
        else if(withStream&&!showingLive)status.textContent='Livebild derzeit nicht verfügbar.';
        if(showingLive&&focusBack)back.focus({preventScroll:true});
      }catch{if(current())clear('Kameradetail derzeit nicht verfügbar.');}
    }
    if(deferPreview===true)entry.suspend();
    else void show(false);
  }

  let deepMediaSiblings=null;
  function clearDeepMedia(){
    deepMediaSiblings?.destroy();deepMediaSiblings=null;
    for(const entry of deepMedia.values())entry.view?.destroy();
    deepMedia.clear();
  }
  function showDeepMediaSiblings(parent,keys){
    if(keys.length<2||typeof mediaSiblingScope!=='function')return;
    const anchor=zone.key,device=selectedDevice,basis=mediaSiblingScope(anchor);
    if(!basis?.entities)return;
    const slot=elem('div','brain-deep-media-siblings');parent.append(slot);
    const valid=()=>{const current=mediaSiblingScope(anchor);return slot.isConnected&&zone?.key===anchor&&selectedDevice===device&&
      current?.scope===basis.scope&&current?.entities===basis.entities;};
    void import('./zone-media-detail-v1.js').then(module=>{
      if(!valid()){slot.remove();return;}
      const groups=module.scopedMediaSiblingGroups(basis.scope,keys,basis.entities),group=groups.find(row=>row.device===device.id);
      if(!group){slot.remove();return;}
      deepMediaSiblings=module.mountMediaSiblingSummary(slot,{group,entities:basis.entities,current:valid,
        focusOriginal:entity=>{
          const child=deepMedia.get(entity)?.child,heading=child?.querySelector('.ps-media-detail h3');
          if(!valid()||!heading?.isConnected)return;
          heading.scrollIntoView({block:'nearest'});heading.focus({preventScroll:true});
        }});
      if(!deepMediaSiblings){slot.remove();return;}deepMediaSiblings.update(latestStates);
    }).catch(()=>{slot.remove();});
  }
  function showDeepMedia(parent,key){
    const child=elem('div','brain-deep-media');parent.append(child);
    const anchor=zone.key,device=selectedDevice;
    const entry={child,view:null,prior:null,writable:null};deepMedia.set(key,entry);
    const valid=()=>child.isConnected&&zone?.key===anchor&&selectedDevice===device&&deepMedia.get(key)===entry;
    const update=()=>{
      if(!entry.view||!valid())return;
      const row=latestStates?.[key],writable=typeof onMediaAction==='function'&&canMediaAction?.(anchor,key)!==false;
      if(row===entry.prior&&writable===entry.writable)return;
      entry.prior=row;entry.writable=writable;
      const cap=writable&&Object.hasOwn(mediaCapabilities,key)?mediaCapabilities[key]:{};
      entry.view.update({anchor,entity:key,readable:row?.entity_id===key,name:memberName?.(key),
        state:row,revision:row?.last_updated,capabilities:{play:cap?.play===true,pause:cap?.pause===true,stop:cap?.stop===true,volume:cap?.volume===true,volume_up:cap?.volume_up===true,volume_down:cap?.volume_down===true,mute:cap?.mute===true,source:cap?.source===true,turn_on:cap?.turn_on===true,turn_off:cap?.turn_off===true,remote:cap?.remote,remote_unavailable:cap?.remote_unavailable===true,sonos_group_singleton:cap?.sonos_group_singleton===true,universal_read_only:cap?.universal_read_only===true}});
    };
    entry.update=update;
    void import('./zone-media-detail-v1.js').then(module=>{
      if(!valid())return;
      entry.view=module.mountZoneMediaDetail(child,{anchor,entity:key,
        onAction:onMediaAction?request=>valid()&&canMediaAction?.(anchor,key)!==false?onMediaAction(request):null:undefined});
      update();
    }).catch(()=>{if(valid())child.append(elem('p','','Mediendetail derzeit nicht verfügbar.'));});
  }

  let ruleComparison=null;
  function reset(){
    if(typeof clearReportedRunning==='function')clearReportedRunning();
    deviceSensorReturn=null;
    syncSymbolicAssignment();clearSymbolicPaint();
    finishDeviceListFocus();closeHitChoice(false);cancelConfiguredNextExpiry();focusInventorySearch=null;
    passiveTimerSection=null;passiveTimerRows.clear();liveTimerPins.clear();liveTimerEdges=[];
    ruleComparison?.dispose();ruleComparison=null;
    delete regions.dataset.zoneHulls;
    stage.querySelector('.brain-zone-focus')?.remove();
    if(scene)scene.regionFocus=null;
    closeQuick();dismissedQuickOwner=null;
    scene?.setManualEdges([]);
    timerFeedback.textContent='';densityNote.hidden=verifiedLane.hidden=true;clearCompletedRunCue(false);
    clearPulses();presenceArrival.clear();inventoryValues.clear();overviewRows.clear();stepProofLabels.clear();lightRows.clear();deviceStateRows.clear();deviceReadings.clear();deviceEnergyReadings.clear();mediaRows.clear();deviceReturns.clear();deviceGlyphPins.clear();numericPins.clear();binaryHistoryPins.clear();clearDeepMedia();clearCameras();clearSearchSelection();zoneSearch.hidden=embedded;
    cancelDetailHistory(detail);
    regions.replaceChildren();list.replaceChildren();crumbs.replaceChildren();controls.replaceChildren();mapActions.replaceChildren();detail.replaceChildren();
    tagDisplays.length=0;tagToggle.hidden=true;
    const nextLevel=selectedSensor?'sensor':selected?'rule':selectedDevice?'device':zone?'zone':'overview';
    const keepAtlas=['zone','device'].includes(view.dataset.brainLevel)&&
      brainRetainSelectedAtlas({binding:miniAnatomy,scene,stage,anchor:zone?.key,level:nextLevel,scope:cameraScope,device:selectedDevice,devices:scopedDevices,concrete:scopedConcrete});
    view.dataset.brainLevel=nextLevel;
    if(!embedded&&!keepAtlas)delete stage.dataset.anatomyMini;
    // Keep an explicitly selected sensor ahead of global map utilities in DOM
    // order as well as visually. Reuse the same chart and restore normal map order.
    if(selectedSensor){if(detail.nextSibling!==zoneSearch)view.insertBefore(detail,zoneSearch);}
    else if(view.lastChild!==detail)view.append(detail);
    configuredTimeSnapshotText?.(zone?.key,selected&&!receipt&&!selectedSensor&&!selectedDevice?selected:null);
    onLevelChange?.(view.dataset.brainLevel);
    stage.toggleAttribute('data-brain-rule-frame',!!selected&&!selectedSensor&&!embedded);
    stage.removeAttribute('data-brain-complete-map');stage.removeAttribute('data-brain-coverage-map');
    stage.toggleAttribute('data-brain-mini-viewport',embedded&&view.dataset.brainLevel==='zone');
    configurationLinks=[];
    anatomyToggle.hidden=embedded||view.dataset.brainLevel!=='overview'||mapFailed;
    if(anatomyToggle.hidden){
      delete stage.dataset.anatomyFullyBound;cancelAnatomyPreparation();anatomyCheckbox.checked=false;anatomyStatus.hidden=true;if(!keepAtlas)scene?.setAnatomicalSurface(false);
    }
    stage.hidden=camera.hidden=legend.hidden=mapFailed||!!selectedSensor;
    refreshTimerSummary();
    detail.hidden=!selectedSensor;
    if(selectedSensor)clearActiveCue();
    index.hidden=!!selectedSensor;if(mapFailed&&!selectedSensor)index.open=true;
  }
  // A failed preselection must not discard an independently admitted Full
  // surface that never left the overview. Capture its physical identities
  // before the read; never reconstruct a retired proof from checkbox state.
  function failedDrillOverviewCurrent(witness){
    try{
      const canvas=witness?.canvas,renderer=witness?.renderer,prior=witness?.presentation;
      const visible=node=>{
        const box=node.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(node);
        return [box.left,box.top,box.right,box.bottom,box.width,box.height].every(Number.isFinite)&&
          box.width>0&&box.height>0&&css.display!=='none'&&css.visibility==='visible';
      };
      return !!witness&&witness===overviewReadySurface&&!embedded&&!mapFailed&&!zone&&!selected&&!selectedDevice&&!selectedSensor&&
        host.isConnected&&!host.hidden&&host.ownerDocument===doc&&view.parentElement===host&&
        view.isConnected&&!view.hidden&&view.ownerDocument===doc&&view.dataset.brainLevel==='overview'&&stage.isConnected&&!stage.hidden&&
        stage.ownerDocument===doc&&stage.parentElement===view&&!doc.hidden&&doc.visibilityState!=='hidden'&&
        cameraScope==='overview'&&anatomyCheckbox.checked&&!anatomyDisabledByUser&&witness.controller===anatomyPreparation&&
        !!anatomyPreparation&&!anatomyPreparation.signal.aborted&&prior===overviewAnatomy&&prior.volumeAtlasRequired===true&&
        prior.volumeRosterComplete===true&&!!prior.volumeAtlasToken&&typeof prior.volumeAtlasBind==='function'&&prior.overviewCurrent?.()===true&&
        !!scene&&scene.view===view&&scene.stage===stage&&scene.lifetime?.signal.aborted===false&&scene.scope===witness.scope&&
        scene.scope?.spatialOverview===true&&scene.anatomyMini===false&&witness.load===scene.anatomyLoad&&scene.anatomyLoad?.signal.aborted===false&&
        !!renderer&&scene.anatomyRenderer===renderer&&renderer.geometryMode==='brain-volume-r48-v1'&&
        stage.dataset.anatomyUnderlay==='true'&&stage.hasAttribute('data-anatomy-anchored')&&stage.hasAttribute('data-anatomy-fully-bound')&&
        !!canvas&&canvas.isConnected&&!canvas.hidden&&canvas.ownerDocument===doc&&canvas.parentElement===stage&&
        stage.querySelectorAll('.brain-anatomy-underlay').length===1&&stage.querySelector('.brain-anatomy-underlay')===canvas&&visible(stage)&&visible(canvas);
    }catch{return false;}
  }
  function captureFailedDrillOverview(){
    const witness=overviewReadySurface;return failedDrillOverviewCurrent(witness)?witness:null;
  }
  function recoverFailedDrillOverview(witness){
    if(failedDrillOverviewCurrent(witness)){
      // No selected rows were published, so leave the current Full renderer,
      // original proof and camera alone. Only retire failed navigation cues.
      anatomicalArrival=null;scene.zoomTransfer=null;cancelSearchFlight();clearSearchSelection();closeHitChoice(false);
      clearPassiveTimers();resetActivePaths();clearCompletedRunCue(false);refreshOverviewPresence();refreshLegend();return;
    }
    // A selected, changed, hidden or retired surface cannot be recovered
    // from old data. Keep the error's fallback neutral until explicit entry.
    overviewReadySurface=null;cancelAnatomyPreparation();anatomyCheckbox.checked=false;anatomyStatus.hidden=true;
    delete stage.dataset.anatomyFullyBound;scene?.setAnatomicalSurface(false);applyAnatomicalPalette(null);
    showOverview(false,false);
  }
  function showOverview(focus=false){
    const autoAnatomy=arguments[1]!==false; // Only the explicit failed-drill neutral fallback suppresses the default.
    retireSymbolicAssignment();anatomicalArrival=null;overviewAnatomy=null;overviewReadySurface=null;miniAnatomy=null;
    const returnKey=focus&&!embedded?zone?.key:null;
    denseWithdrawn=false;withdrawDenseCoverage(false);clearPassiveTimers();clearSceneSearchCard();scopedScenes=[];scopedSearchRuleBindings=[];
    ruleListReturn=null;
    if(scene)scene.zoomTransfer=null;
    if(focus)onOverview?.();
    resetActivePaths();
    rawEntityLabels=null;
    zone=null;rules=[];sensors=[];lights=[];fans=[];lightPage=0;selected=null;selectedSensor=null;selectedDevice=null;scopedPlayers=[];scopedCameras=[];scopedCovers=[];scopedConcrete.clear();scopedNames.clear();scopedStandaloneInventory.clear();manual=null;links=null;currentNodes=[];reset();
    title.textContent='Karte aller Habituszonen';
    scene?.setSemanticGraph(null);
    crumb(true,'Gesamtübersicht',()=>{});
    indexTitle.textContent='Zonen nach Namen';
    index.open=true;list.dataset.scope='overview';
    // Some projected regions are occluded on a small map. The same complete
    // index is an immediate alternative without rotating the map or reading HA.
    if(!embedded&&!mapFailed&&clean.length){
      const label=clean.length===1?'Zonennamen ansehen':'Alle '+clean.length+' Zonennamen ansehen';
      button(mapActions,label,()=>{
        index.open=true;indexTitle.focus({preventScroll:true});indexTitle.scrollIntoView({block:'start'});
      }).className='brain-overview-index-jump';
    }
    instructions.textContent=mapFailed?'Wähle eine Zone in der Namensliste.':'Zonenregionen, kein Grundriss. Ziehen dreht die Karte. Über einem Zonennamen oder einer farbigen Modellregion nach innen scrollen, um stufenlos in diese Zone zu zoomen. Frei auf der Karte scrollen erst nach Fokus; am fokussierten Punkt mit dem Trackpad weiter aufziehen.';
    regions.dataset.zoneHulls='symbolic';
    const focusName=elem('p','brain-zone-focus','Eine Zone fokussieren oder auf eine farbige Modellregion zeigen.');
    focusName.setAttribute('aria-live','polite');stage.append(focusName);
    // Two authorized anchors may have the same HA display name. Reuse the
    // existing exact-name disambiguation; keep unique names and map geometry
    // unchanged. The anchor is an identity, not a new membership or grant.
    const zoneNameCollisions=inventoryNameCollisions(clean.map(row=>({id:row.key,name:row.label})));
    const zoneName=row=>inventoryAccessibleName({id:row.key,name:row.label},zoneNameCollisions);
    let focusedZone=null;
    const focusRegion=(row=null)=>{
      focusedZone=row;
      focusName.textContent=row?zoneName(row):'Eine Zone fokussieren oder auf eine farbige Modellregion zeigen.';
      scene?.highlightRegion(row?.key??null);
    };
    let revealStatus=null;const focusDelivery=brainOverviewFocusDelivery(focusRegion);
    const linkRegionFocus=(control,row)=>{
      control.addEventListener('focus',()=>focusDelivery.focus(row,true));
      control.addEventListener('blur',()=>focusDelivery.focus(row,false));
    };
    for(const [index,row] of clean.entries()){
      const drill=()=>onDrill(row.key);
      const deliberateDrill=()=>{
        cancelSearchFlight();const generation=searchGeneration,manual=scene?.manualCameraRevision??0;
        Promise.resolve(drill()).then(()=>{
          flyToArrivedZone(row.key,generation,manual,true);
        },()=>{});
      };
      const pin=marker({...row,open:drill},index);
      // Semantic zoom uses the existing programmatic activation and gesture
      // transfer, never the ordinary click's independent presentation flight.
      pin.onclick=event=>{if(!view.isConnected)return;if(event.isTrusted)deliberateDrill();else drill();};
      pin.brainAnatomyClick=()=>{if(view.isConnected&&view.dataset.brainLevel==='overview'&&scene?.scope?.spatialOverview&&regions.contains(pin))deliberateDrill();};
      pin.brainAnatomyHover=active=>{if(view.isConnected&&view.dataset.brainLevel==='overview'&&scene?.scope?.spatialOverview&&regions.contains(pin))focusDelivery.surface(row,active===true);};
      pin.dataset.brainZoneName=row.label;
      let qualifiedName=zoneName(row),reveal=null;
      if(zoneNameCollisions.has(row.key)){
        pin.title=qualifiedName;pin.setAttribute('aria-label',qualifiedName);
      }
      linkRegionFocus(pin,row);
      pin.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')focusDelivery.marker(row,true);});
      pin.addEventListener('pointerleave',()=>focusDelivery.marker(row,false));
      const li=elem('li','brain-overview-zone'), label=elem('span','brain-overview-name');
      const zoneText=doc.createTextNode(row.label);label.append(zoneSwatch(row.key),zoneText);
      appendInventoryIdentity(label,{id:row.key,name:row.label},zoneNameCollisions);
      const occupancy=elem('span','brain-overview-presence'),actions=elem('div','brain-overview-actions');
      const currentPath=elem('span','brain-overview-current-path');currentPath.hidden=true;
      const zoom=button(actions,'Im Brain öffnen',drill),operate=button(actions,'Bedienen',()=>onSelect(row.key));
      zoom.onclick=event=>{if(!view.isConnected)return;if(event.isTrusted)deliberateDrill();else drill();};
      zoom.setAttribute('aria-label','In '+qualifiedName+' zoomen');
      operate.setAttribute('aria-label',qualifiedName+' bedienen');
      if(!embedded&&!mapFailed&&scene){
        const status=elem('span','brain-overview-reveal-status');status.hidden=true;status.setAttribute('role','status');
        reveal=button(actions,'Auf Karte zeigen',()=>{
          if(revealStatus)revealStatus.hidden=true;
          status.hidden=true;revealStatus=status;
          cancelSearchFlight();scene.cancelFlight(true);scene.cancelGesture?.();
          // Deliberate reveal, not a zone selection. Keep the named list
          // usable when the current exact marker cannot be made reachable.
          const active=doc.activeElement,root=stage.getRootNode(),focused=root.activeElement;
          const sameFocus=()=>doc.activeElement===active&&root.activeElement===focused;
          const camera=scene,scopeAtStart=camera.scope;
          const current=()=>reveal.isConnected&&sameFocus()&&view.isConnected&&view.dataset.brainLevel==='overview'&&
            scene===camera&&camera.scope===scopeAtStart&&scopeAtStart?.spatialOverview===true&&pin.isConnected&&regions.contains(pin)&&pin.dataset.brainKey===row.key;
          const fallback=()=>{
            if(!current())return;
            focusName.textContent=qualifiedName+' – auf der Karte nicht erreichbar; Namensliste nutzen.';
            status.textContent='Keine erreichbare Kameraposition gefunden. „Im Brain öffnen“ bleibt verfügbar.';
            status.hidden=false;
          };
          if(!scene.flyTo(row.key,{revealNamed:true,current,onComplete:()=>{
            if(!current())return;
            if(pin.hidden){fallback();return;}
            pin.scrollIntoView({block:'nearest',inline:'nearest'});
            pin.focus({preventScroll:true});
          }}))fallback();
        });
        reveal.setAttribute('aria-label',qualifiedName+' auf Karte zeigen');
        linkRegionFocus(reveal,row);actions.append(status);
      }
      for(const control of [zoom,operate])linkRegionFocus(control,row);
      li.append(label,occupancy,currentPath,actions);list.append(li);
      const renameZone=name=>{
        qualifiedName=name;pin.dataset.brainZoneName=name;
        pin.firstChild.nodeValue=zoneText.nodeValue=name;
        pin.title=name+(occupancy.textContent?' · '+occupancy.textContent:'');
        pin.setAttribute('aria-label',name);
        zoom.setAttribute('aria-label','In '+name+' zoomen');
        operate.setAttribute('aria-label',name+' bedienen');
        reveal?.setAttribute('aria-label',name+' auf Karte zeigen');
        if(focusedZone===row)focusName.textContent=name;
      };
      overviewRows.set(row.key,{pin,zoom,occupancy,currentPath,renameZone,label:qualifiedName,row:li,searchName:searchKey(row.label)+' '+brainSearchRomanized(row.label)});
    }
    refreshSearch();
    setCameraScope('overview',true);refreshOverviewPresence();if(typeof refreshReportedRunning==='function')refreshReportedRunning(latestStates);refreshLegend();
    if(autoAnatomy&&defaultAnatomy&&!anatomyDisabledByUser&&!anatomyToggle.hidden&&!anatomyCheckbox.checked){
      anatomyCheckbox.checked=true;anatomyCheckbox.dispatchEvent(new Event('change'));
    }
    // Return to the exact named zone, not its namesake or a hidden map
    // marker. Keep the existing camera bookmark and search filter unchanged.
    const returned=returnKey?overviewRows.get(returnKey):null;
    if(returned&&view.isConnected){
      const {pin,zoom,row}=returned;
      if(!stage.hidden&&scene?.scope?.spatialOverview&&pin.isConnected&&regions.contains(pin)&&
          pin.dataset.brainKey===returnKey&&!pin.hidden&&!pin.disabled){
        pin.focus({preventScroll:true});return;
      }
      if(index.open&&row.isConnected&&list.contains(row)&&!row.hidden&&zoom.isConnected&&row.contains(zoom)&&!zoom.hidden&&!zoom.disabled){
        zoom.focus({preventScroll:true});zoom.scrollIntoView({block:'nearest'});return;
      }
    }
    focusMapOrList(focus);
  }
  let scopedDevices=[],scopedPlayers=[],scopedCameras=[],scopedCovers=[],scopedConcrete=new Set(),scopedNames=new Map(),scopedScenes=[],scopedStandaloneInventory=new Map(),scopedSearchRuleBindings=[];
  const inventoryIds=()=>new Set([...scopedConcrete,...scopedStandaloneInventory.keys()]);
  const inventoryName=id=>scopedStandaloneInventory.get(id)||scopedNames.get(id);
  const inventoryValues=new Map();
  let inventoryCoverage={},preferCompactZoneMap=false;
  let rawEntityLabels=null;
  let afterrunParameters=[],legacyParameters=[],inlineRuleParameters=[];
  let mediaCapabilities={};
  let manual=null;
  const manualStatus=elem('p','brain-timer-note');
  manualStatus.hidden=true;
  let selectedDevice=null,deviceOpenedFromList=false;
  // One selected-zone presentation belongs to this mounted Full or Mini scope.
  // Semantic leaf navigation may rebuild its graph, but a fresh workspace
  // scope or a revoked owner must not inherit the previous segment.
  function restoreMiniAnatomy(deviceReturn=null){
    if(!scene||!['zone','device'].includes(view.dataset.brainLevel)||!miniAnatomy)return;
    const binding=miniAnatomy,level=view.dataset.brainLevel,renew=level==='device'&&deviceReturn?.binding===binding&&deviceReturn.camera===scene;
    const current=()=>{try{return binding.anchor===zone?.key&&binding.current()===true&&(!renew||deviceReturn.current()===true&&miniAnatomy===binding);}catch{return false;}};
    const fallbackText='Gerätekarte: symbolische Karte; vorheriges Modellsegment nicht mehr geladen.';
    const withdraw=()=>{if(miniAnatomy!==binding)return;if(binding.presentation?.symbolicAssignmentOnly===true)retireSymbolicAssignment();else miniAnatomy=null;
      if(!renew||deviceReturn.camera===scene){if(!embedded)delete stage.dataset.anatomyMini;scene.setAnatomicalSurface(false);applyAnatomicalPalette(null);}
      if(renew&&deviceReturn.sameScope()&&binding.note?.isConnected)binding.note.textContent=fallbackText;
      else binding.note?.remove();};
    if(!current()){withdraw();return;}
    const presentation=binding.presentation,verified=!!presentation?.selectedVisualId;
    if(presentation?.symbolicAssignmentOnly===true){
      if(level!=='zone')return;
      const entries=brainSymbolicAssignmentEntries(presentation,null,zone.key);
      if(!entries||!symbolicOwnerCurrent(binding.current)){withdraw();return;}
      scene.setAnatomicalSurface(false);if(!embedded)delete stage.dataset.anatomyMini;
      delete stage.dataset.anatomyFullyBound;binding.result='symbolic';binding.renderer=null;
      const note=elem('p','brain-mini-anatomy-status');note.setAttribute('role','status');note.textContent=brainSymbolicAssignmentText(presentation,true);
      paintSymbolicAssignment(entries,note,'zone',zone.key);mapActions.append(note);binding.note=note;return;
    }
    const keepAtlas=brainRetainSelectedAtlas({binding,scene,stage,anchor:zone?.key,level,scope:cameraScope,device:selectedDevice,devices:scopedDevices,concrete:scopedConcrete});
    // Ordinary device entry retains only the already loaded selected
    // geometry. A fresh exact same-device history return is the sole
    // internal exception, never a generic device load or old fallback.
    if(level==='device'&&!keepAtlas&&!renew)return;
    if(!embedded){if(!verified)return;stage.dataset.anatomyMini='true';}
    const note=elem('p','brain-mini-anatomy-status');note.setAttribute('role','status');mapActions.append(note);binding.note=note;
    if(renew)note.textContent=fallbackText;
    const atlasRequired=presentation?.volumeAtlasRequired===true;
    const status=result=>{
      if(miniAnatomy!==binding)return;
      if(!current()){withdraw();return;}
      if(result==='ready'){binding.result='ready';binding.renderer=scene.anatomyRenderer;if(!binding.note?.isConnected)return;if(verified)applyAnatomicalPalette([[zone.key,presentation.selectedColor]]);binding.note.textContent=(verified?(presentation.source==='shared'?'Dieselbe anatomische Zone · gemeinsame PilotSuite-Zuordnung':presentation.source==='browser-session'?'Dieselbe anatomische Zone · aktuelle Zonenliste (nicht gespeichert)':'Dieselbe anatomische Zone'):'Neutrale Gesamtkontur · Segmentzuordnung nicht bestätigt')+(verified?(presentation.segmentOnly===true?' · Nur Modellsegment; Entitäten und Regelstruktur hier nicht geladen.':' · Zugeordnete Entitäten auf diesem Modellsegment (symbolisch, keine physischen Geräteorte); Gruppen und Regelstruktur schematisch.'):' · Knotenpositionen weiterhin symbolisch.')+(verified&&presentation.segmentOnly!==true&&observePaths?' · Helligkeitsimpuls des Segments nur bei belegtem laufendem Pfad oder kurz neu beobachtetem Regelschritt. Anwesenheit bleibt separat.':'')+(view.dataset.brainLevel==='device'&&atlasRequired?(presentation.selectedInteriorPlan?' · Modellpunkte nur bei vollständiger, passender Gruppe; keine physischen Geräteorte. Entitätenliste bleibt verfügbar.':' · Gerätekarte: räumliche Gerätegruppierung noch nicht dargestellt.'):'')+' HRA, CC BY 4.0.';refreshSelectedSegmentPresence();refreshActivePaths();}
      if(binding.returnReady){
        const apply=binding.returnReady;binding.returnReady=null;
        if(result==='ready')apply();
      }
      if(result==='fallback'){
        // A retired exact atlas is terminal for this binding, including
        // when the former zone note was removed during device navigation.
        if(atlasRequired){withdraw();return;}
        binding.result='fallback';binding.renderer=null;if(!embedded)delete stage.dataset.anatomyMini;applyAnatomicalPalette(null);binding.note?.remove();
      }
    };
    if(keepAtlas){status('ready');return;}
    if(renew){
      if(!current()){withdraw();return;}
      scene.selectedInteriorGroup=Object.freeze({id:selectedDevice.id,entities:Object.freeze([...selectedDevice.entities])});
      scene.setAnatomicalSurface(true,result=>{
        if(result==='ready'&&!deviceReturn.ready()){withdraw();return;}
        status(result);
      },presentation);
      return true;
    }
    scene.setAnatomicalSurface(true,status,presentation);
  }
  const denseScopeCurrentForInventory=anchor=>{
    try{return inventoryCoverage.denseScopeWatched!==false&&view.isConnected&&!doc.hidden&&doc.visibilityState!=='hidden'&&selectionScopeCurrent?.(anchor)===true&&
      (typeof inventoryCoverage.denseScopeCurrent!=='function'||inventoryCoverage.denseScopeCurrent()===true);}
    catch{return false;}
  };
  function showZone(anchor, inventory, assigned=[], focus=true, preservePage=false, members=null, deviceScope=null){
    overviewReadySurface=null;
    if(!embedded&&!zone&&scene&&stage.dataset.anatomyUnderlay==='true'&&stage.hasAttribute('data-anatomy-anchored')&&clean.some(row=>row.key===anchor))anatomicalArrival=anchor;
    else if(zone?.key!==anchor)anatomicalArrival=null;
    if(denseWithdrawn&&(members===null||deviceScope===null||selectionScopeCurrent?.(anchor)!==true))return;
    denseWithdrawn=false;
    if(zone?.key!==anchor||inventory!==rules||members!==null||deviceScope!==null||!preservePage){
      withdrawDenseCoverage(false);denseReady=true;
    }
    clearSceneSearchCard();
    if(miniAnatomy&&(!preservePage||members!==null||deviceScope!==null||zone?.key!==anchor)){miniAnatomy=null;applyAnatomicalPalette(null);}
    if(ruleListReturn?.anchor!==anchor)ruleListReturn=null;
    if(deviceScope!==null||zone?.key!==anchor){
      preferCompactZoneMap=false;
      const rawDevices=deviceScope?.devices;
      inventoryCoverage={...deviceScope?.inventoryCoverage,deviceScopeIncomplete:!Array.isArray(rawDevices)||
        rawDevices.length>128||rawDevices.some(row=>!Array.isArray(row?.entities)||row.entities.length>128)||
        !Array.isArray(deviceScope?.players)||deviceScope.players.length>=16||
        !Array.isArray(deviceScope?.cameras)||deviceScope.cameras.length>=16};
      rawEntityLabels=deviceScope?.entity_labels??null;
      scopedScenes=mountSceneCard?brainScopedSceneRows(deviceScope?.scenes):[];
      scopedStandaloneInventory=denseScopeCurrentForInventory(anchor)?brainStandaloneInventory({scenes:deviceScope?.inventoryScenes,thermostats:deviceScope?.inventoryThermostats,vacuums:deviceScope?.inventoryVacuums},deviceScope):new Map();
      scopedCovers=psCoverRows(deviceScope?.covers);
      mediaCapabilities=deviceScope?.media_capabilities??{};
      scopedCameras=(Array.isArray(deviceScope?.cameras)?deviceScope.cameras:[])
        .filter(id=>typeof id==='string'&&/^camera\.[a-z0-9_]+$/.test(id)).slice(0,16);
      inlineRuleParameters=Array.isArray(deviceScope?.parameters)&&deviceScope.parameters.length<=32?deviceScope.parameters:[];
      afterrunParameters=(Array.isArray(deviceScope?.parameters)?deviceScope.parameters:[]).filter(row=>
        row?.kind==='afterrun_minutes'&&/^input_number\.[a-z0-9_]+$/.test(row.entity)&&
        /^automation\.[a-z0-9_]+$/.test(row.rule)&&Array.isArray(row.step_paths)&&
        Number.isSafeInteger(row.minutes)).slice(0,32);
      legacyParameters=(Array.isArray(deviceScope?.parameters)?deviceScope.parameters:[]).filter(row=>
        row&&/^input_number\.[a-z0-9_]{1,128}$/.test(row.entity)&&
        /^automation\.[a-z0-9_]{1,128}$/.test(row.rule)).slice(0,32);
      scopedPlayers=[...new Set((Array.isArray(deviceScope?.players)?deviceScope.players:[])
        .filter(id=>typeof id==='string'&&/^media_player\.[a-z0-9_]+$/.test(id)))].slice(0,16);
      const stockCovers=psStockCoverMembers(members,!embedded&&inlineEntityDetailsMode==='stock-direct'||embedded&&inlineEntityDetailsMode==='stock-direct-mini');
      scopedDevices=(Array.isArray(deviceScope?.devices)?deviceScope.devices:[]).slice(0,128)
        .filter(row=>typeof row?.name==='string'&&typeof row.id==='string'&&Array.isArray(row.entities))
        .map(row=>{
          const entities=[...new Set(row.entities.filter(id=>typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)&&(!id.startsWith('cover.')||scopedCovers.some(row=>row.entity===id)||stockCovers.has(id))))];
          const {via_device_id,...device}=row;
          return {...device,reportedEntityTotal:entities.length,entities:entities.slice(0,128)};
        })
        .filter(row=>row.entities.length);
      if(deviceScope?.legacyMemberCards!==true&&Array.isArray(rawDevices)&&rawDevices.length<=768&&
          rawDevices.slice(0,128).some(row=>row&&Object.hasOwn(row,'via_device_id'))&&gatewayScopeCurrent(anchor))
        indexGateways(rawDevices,scopedDevices,deviceScope.standalone);
      const grouped=new Set(scopedDevices.flatMap(row=>row.entities));
      for(const key of scopedCameras)if(!grouped.has(key))
        scopedDevices.push({id:key,name:memberName?.(key)||key,entities:[key]});
      for(const row of scopedCovers)if(!grouped.has(row.entity))scopedDevices.push({id:row.entity,name:row.name,entities:[row.entity]});
    }
    if(zone?.key!==anchor)resetActivePaths();
    if(members!==null||zone?.key!==anchor){
      lights=[...new Map((Array.isArray(members)?members:[])
        .filter(row=>/^(?:light|switch)\.[a-z0-9_]+$/.test(row?.entity)&&typeof row.name==='string')
        .sort((a,b)=>Number(b.entity.startsWith('light.'))-Number(a.entity.startsWith('light.')))
        .slice(0,128).map(row=>[row.entity,row])).values()];
      const rows=Array.isArray(members)?members:[],counts=new Map();
      for(const row of rows)counts.set(row?.entity,(counts.get(row?.entity)??0)+1);
      fans=deviceScope?.legacyMemberCards===true?[]:rows.filter(row=>/^fan\.[a-z0-9_]+$/.test(row?.entity)&&
        typeof row.name==='string'&&counts.get(row.entity)===1).slice(0,16);
      scopedDevices=scopedDevices.filter(row=>row.standaloneFan!==true);
      const assignedIds=new Set(scopedDevices.flatMap(row=>row.entities));
      // Direct singleton fan entities remain findable without inventing a
      // physical device or new grant. No duplicate or legacy scope fallback.
      if(deviceScope!==null)for(const row of fans){
        if(!assignedIds.has(row.entity)&&scopedDevices.length<128)
          scopedDevices.push({id:row.entity,name:row.name,entities:[row.entity],standaloneFan:true});
      }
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
      scopedNames=new Map([...sensors,...(Array.isArray(members)?members:[])].filter(row=>typeof row?.entity==='string'&&typeof row.name==='string').map(row=>[row.entity,row.name]));
      scopedConcrete=new Set([...scopedPlayers,...scopedDevices.flatMap(row=>row.entities),...lights.map(row=>row.entity),
        ...(Array.isArray(members)?members.map(row=>row?.entity):[]),...sensors.map(row=>row.entity)]
        .filter(id=>typeof id==='string'&&/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)));
      for(const id of scopedStandaloneInventory.keys())if(scopedConcrete.has(id))scopedStandaloneInventory.delete(id);
    }
    if(deviceScope!==null||!preservePage){
      clearPassiveTimers();
      if(passiveTimerScopeCurrent?.(anchor)===true&&!doc.hidden&&doc.visibilityState!=='hidden'){
        passiveTimerSnapshot=brainPassiveTimerSnapshot(deviceScope?.passive_original_timers,anchor,scopedConcrete);
        passiveTimerIdentities=brainPassiveTimerIdentities(deviceScope?.passive_timer_identities,passiveTimerSnapshot);
      }
      const mapping=psManualLighting(deviceScope?.manual_lighting);
      if(mapping){const targets=new Set(mapping.targets.filter(id=>scopedConcrete.has(id)));
        manual={helper:mapping.helper,targets,projection:{...mapping,targets:[...targets],control:targets.size===mapping.targets.length?mapping.control:null}};
      }else manual=null;
    }
    rules=inventory;
    if(deviceScope!==null)scopedSearchRuleBindings=deviceScope?.searchRuleParameters===true?brainSearchRuleBindings(rules,inlineRuleParameters):[];
    selected=null;selectedSensor=null;selectedDevice=null;if(!preservePage){page=0;sensorPage=0;lightPage=0;index.open=false;}drawLevel(focus);
  }
  const verifiedStep=(rule,value=receipt)=>value?.anchor===zone?.key&&value.run?.rule===rule?.entity?
    (rule.steps??[]).findIndex(step=>step.path===value.run.action_path):-1;
  // Explicit transition into an already scoped semantic detail. Keep the
  // prior scope bookmark and don't invoke the marker's semantic zoom/action.
  function focusDeepArrival(rule=null,device=null){
    if(embedded||!hitAuthorized()||(!rule&&!device))return;
    const anchor=zone.key,scope=scene.scope,manual=scene.manualCameraRevision??0;
    const current=()=>hitAuthorized()&&zone?.key===anchor&&scene.scope===scope&&
      (scene.manualCameraRevision??0)===manual&&!selectedSensor&&
      (rule?selected===rule&&!selectedDevice:selectedDevice===device&&!selected);
    if(current())scene.flyTo(rule?.entity??null,{current,keepVisible:true});
  }
  function showRule(rule,timer=null,timerPath=null,returnStep=null){
    clearSceneSearchCard();
    if(!zone||!rules.includes(rule))return;
    if(ruleListReturn?.anchor!==zone.key||ruleListReturn?.rule!==rule.entity||timer||returnStep)
      ruleListReturn=null;
    selected=rule;selectedSensor=null;selectedDevice=null;
    const index=returnStep?(rule.steps??[]).findIndex(step=>step.path===returnStep):
      timer?(rule.steps??[]).findIndex(step=>brainConfiguredStepTargets(step).includes(timer)&&(!timerPath||step.path===timerPath)):verifiedStep(rule);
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
    if(embedded&&!selected&&!selectedDevice&&!selectedSensor){closeQuick();return;}
    const restore=ruleListReturn?.anchor===zone.key&&ruleListReturn?.rule===selected?.entity?ruleListReturn:null;
    ruleListReturn=null;
    showZone(zone.key,rules,sensors,!restore,true);
    if(restore){
      const restored=restore.inventory===true?focusInventorySearch?.(restore.rule)===true:revealRuleList(restore.rule);
      if(!restored)focusMapOrList(true);
    }
  }
  function openCameraDevice(entity){
    clearSceneSearchCard();
    const matches=scopedDevices.filter(row=>row.entities.includes(entity));
    if(matches.length!==1)return;
    if(selectedDevice===matches[0]){controls.querySelector('.brain-deep-camera button:not([hidden])')?.focus();return;}
    selected=null;selectedSensor=null;selectedDevice=matches[0];deviceOpenedFromList=true;drawLevel(true);
  }
  function originalButton(slot,entity,label,context=null){
    if(cameraAdapter&&scopedCameras.includes(entity)){
      const caption='Kamera in PilotSuite ansehen: '+(memberName?.(entity)||entity);
      const target=button(slot,caption,()=>openCameraDevice(entity));
      target.disabled=scopedDevices.filter(row=>row.entities.includes(entity)).length!==1;return target;
    }
    const camera=cameraOriginalNotice&&/^camera\.[a-z0-9_]{1,128}$/.test(entity);
    const local=canEntityDetails?.(entity)===true;
    let primary=null;
    if(local){
      const caption=(stockOriginalOnly?(camera?'Kamera in Home Assistant öffnen: ':'Original in Home Assistant öffnen: '):'Details in PilotSuite: ')+(memberName?.(entity)||entity);
      primary=button(slot,caption,()=>onEntityDetails(entity,primary));
      primary.setAttribute('aria-label',caption);
      if(camera&&stockOriginalOnly){primary.setAttribute('aria-description','Die HA-Ansicht kann Livebild starten.');slot.append(elem('p','brain-camera-original-notice','Die HA-Ansicht kann Livebild starten.'));}
    }
    const available=canOpenOriginalEntity?.(entity)!==false;
    if(primary&&!available)return primary;
    const visibleLabel=!available?'Originaldialog hier nicht verfügbar':camera?'Kamera in Home Assistant öffnen':local?'Original in Home Assistant öffnen (neuer Tab)':label;
    const target=button(slot,visibleLabel,()=>onOriginalEntity(entity,target));
    // Keep the actual visible action in its accessible name. Use only the
    // existing caller's admitted row context; do not resolve denied names.
    if(!available){
      target.disabled=true;
      if(context!==null)target.setAttribute('aria-label',visibleLabel+': '+context);
      return target;
    }
    if(local)target.setAttribute('aria-description','Öffnet die Originalansicht in einem neuen Home-Assistant-Tab.');
    if(camera){
      target.setAttribute('aria-label','Kamera in Home Assistant öffnen: '+(memberName?.(entity)||entity));
      target.setAttribute('aria-description','Die HA-Ansicht kann Livebild starten.');
      slot.append(elem('p','brain-camera-original-notice','Die HA-Ansicht kann Livebild starten.'));
    }else{
      const detail=context??label;
      target.setAttribute('aria-label',visibleLabel===detail?visibleLabel+': in Home Assistant öffnen':visibleLabel+': '+detail);
    }
    return target;
  }
  // Only an existing local history launch may carry the real event to a
  // borrowed Full owner. Native, Mini, quick and programmatic routes keep
  // their former callback; an unadmitted launch shows the passive fallback.
  function launchSensorHistory(item,origin,event){
    if(!view.isConnected||!zone||!origin?.isConnected||!view.contains(origin)||origin.disabled||
       origin.dataset.brainSensorHistoryLaunch!==item?.entity||!sensors.includes(item)||
       sensors.filter(row=>row.entity===item.entity&&row.unit===item.unit).length!==1)return;
    let historyLaunch=null;
    try{if(!embedded&&typeof prepareSensorHistory==='function'&&selectionScopeCurrent?.(zone.key)===true)historyLaunch=prepareSensorHistory(zone.key,item,origin,event);}catch{}
    showSensor(item,true,historyLaunch);
  }
  // The sensor history is a child of the *current* physical device only
  // when its exact existing selected member and camera scope are admitted.
  // The token is local navigation evidence, never authority for a read.
  function captureDeviceSensorReturn(item){
    const device=selectedDevice;
    if(!device||selected||selectedSensor||view.dataset.brainLevel!=='device'||stage.hidden||!scene?.scope)return null;
    const origin=zone,anchor=origin?.key,id=device.id,entity=item?.entity,unit=item?.unit,camera=scene,model=camera.scope,key='device:'+anchor+'|'+id,
      devices=scopedDevices,rows=sensors,concrete=scopedConcrete,members=device.entities,projection=denseProjection,mode=denseMode;
    if(typeof anchor!=='string'||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||typeof entity!=='string'||
      !/^(sensor|binary_sensor)\.[a-z0-9_]{1,128}$/.test(entity)||!(unit==null||typeof unit==='string')||
      !Array.isArray(members)||!members.length||members.length>128||cameraScope!==key)return null;
    const roster=members.slice();
    const basis=()=>!!origin&&!mapFailed&&!denseWithdrawn&&zone===origin&&zone.key===anchor&&selectedDevice===device&&!selected&&
      host.isConnected&&!host.hidden&&host.ownerDocument===doc&&view.isConnected&&!view.hidden&&view.ownerDocument===doc&&view.parentElement===host&&
      stage.isConnected&&stage.ownerDocument===doc&&stage.parentElement===view&&scene===camera&&camera.view===view&&camera.stage===stage&&
      !doc.hidden&&doc.visibilityState!=='hidden'&&denseProjection===projection&&denseMode===mode&&
      scopedDevices===devices&&devices.filter(row=>row.id===id).length===1&&devices.includes(device)&&device.id===id&&
      device.entities===members&&members.length===roster.length&&roster.every((value,i)=>value===members[i])&&
      new Set(roster).size===roster.length&&roster.includes(entity)&&devices.filter(row=>row.entities?.includes(entity)).length===1&&
      scopedConcrete===concrete&&roster.every(value=>typeof value==='string'&&concrete.has(value))&&
      sensors===rows&&rows.includes(item)&&item.entity===entity&&item.unit===unit&&rows.filter(row=>row.entity===entity).length===1;
    const current=()=>{try{return basis()&&denseScopeCurrent(projection)&&basis();}catch{return false;}};
    const cameraCurrent=()=>scene===camera&&camera.scope===model&&model.spatialOverview===false&&cameraScope===key;
    if(!current()||!cameraCurrent())return null;
    const hadAtlas=brainRetainSelectedAtlas({binding:miniAnatomy,scene,stage,anchor,level:'device',scope:key,device,devices,concrete});
    const atlas=hadAtlas&&!embedded&&inlineEntityDetailsMode==='stock-direct'&&typeof renewSelectedDeviceAnatomy==='function'?miniAnatomy.presentation:null;
    return !selectedSensor&&view.dataset.brainLevel==='device'&&!stage.hidden&&current()&&cameraCurrent()?{device,entity,unit,camera,key,current,cameraCurrent,hadAtlas,atlas,fromList:deviceOpenedFromList}:null;
  }
  // One deliberate same-device history return may mint a fresh static
  // selected-volume presentation. The old renderer was disposed by reset;
  // no old GL mesh, timer, history read or camera request is retained.
  function restoreReturnedDeviceAtlas(origin,manual){
    const old=origin.atlas,prior=overviewAnatomy,camera=origin.camera,model=camera.scope,anchor=zone?.key,key=origin.key,
      device=origin.device,originalZone=zone;
    if(!old||embedded||inlineEntityDetailsMode!=='stock-direct'||typeof renewSelectedDeviceAnatomy!=='function'||
       miniAnatomy||!prior||!old.volumeAtlasToken||!Object.hasOwn(old,'selectedInteriorPlan'))return false;
    let binding=null,ready=false,retired=false;
    const physical=()=>scene===camera&&camera.view===view&&camera.stage===stage&&zone===originalZone&&zone?.key===anchor&&
      host.isConnected&&!host.hidden&&host.ownerDocument===doc&&view.isConnected&&!view.hidden&&view.ownerDocument===doc&&view.parentElement===host&&
      stage.isConnected&&!stage.hidden&&stage.ownerDocument===doc&&stage.parentElement===view&&
      !doc.hidden&&doc.visibilityState!=='hidden'&&!mapFailed&&!denseWithdrawn&&!selected&&!selectedSensor&&
      ['zone','device'].includes(view.dataset.brainLevel);
    const sameScope=()=>{const rect=stage.getClientRects()[0];return physical()&&!!rect&&Number.isFinite(rect.width)&&rect.width>0&&
      Number.isFinite(rect.height)&&rect.height>0&&selectedDevice===device&&camera.scope===model&&cameraScope===key&&view.dataset.brainLevel==='device';};
    const current=()=>{
      if(retired)return false;
      try{
        const basis=()=>physical()&&(binding?miniAnatomy===binding:miniAnatomy===null);
        const pending=()=>basis()&&sameScope()&&(camera.manualCameraRevision??0)===manual;
        if(ready?basis():pending()&&origin.current()&&pending())return true;
      }catch{}
      retired=true;return false;
    };
    try{
      if(!current()||!prior.overviewCurrent?.())return false;
      const request=Object.freeze({anchor,device:device.id,entity:origin.entity,unit:origin.unit,visualId:old.selectedVisualId,
        members:Object.freeze([...device.entities].sort())});
      const renewed=renewSelectedDeviceAnatomy(request,current),presentation=renewed?.presentation;
      if(!presentation||typeof renewed?.current!=='function'||!current()||!renewed.current()||!current()||
         presentation.volumeAtlasRequired!==true||presentation.volumeAtlasToken===old.volumeAtlasToken||!presentation.volumeAtlasToken||
         presentation.record!==old.record||presentation.selectedVisualId!==old.selectedVisualId||
         !Object.hasOwn(presentation,'selectedInteriorPlan')||JSON.stringify(presentation.selectedInteriorPlan)!==JSON.stringify(old.selectedInteriorPlan)||
         !brainSelectedAnatomyMatches(prior,presentation,anchor)||!prior.overviewCurrent()||!current())return false;
      binding={anchor,presentation,current:()=>current()&&renewed.current()===true&&prior.overviewCurrent()===true&&current()};
      miniAnatomy=binding;
      const delivered={binding,camera,current,sameScope,ready:()=>{
        if(!current()||camera.anatomyRenderer?.geometryMode!=='brain-volume-r48-v1'||camera.anatomyMini!==true||
           stage.dataset.anatomyUnderlay!=='true')return false;
        ready=true;return true;
      }};
      return restoreMiniAnatomy(delivered)===true;
    }catch{
      retired=true;
      if(binding&&miniAnatomy===binding){miniAnatomy=null;if(scene===camera){delete stage.dataset.anatomyMini;scene.setAnatomicalSurface(false);applyAnatomicalPalette(null);}binding.note?.remove();}
      return false;
    }
  }
  function showSensor(item,fromIndex=false,historyLaunch=null){
    const returnAnchor=zone.key,returnRule=selected,returnDevice=selectedDevice,deviceOrigin=captureDeviceSensorReturn(item);
    const restoreIndex=(deviceReturn=false)=>{
      if((!fromIndex&&!deviceReturn)||zone?.key!==returnAnchor||
          sensors.filter(row=>row.entity===item.entity&&row.unit===item.unit).length!==1)return false;
      const matches=[...list.querySelectorAll('[data-brain-sensor-history-launch]')]
        .filter(el=>el.dataset.brainSensorHistoryLaunch===item.entity);
      if(matches.length!==1)return false;
      const [launch]=matches;
      index.open=true;launch.focus({preventScroll:true});launch.scrollIntoView({block:'nearest'});
      return true;
    };
    clearSceneSearchCard();
    // Only the exact immutable presentation identity (never its old GL
    // renderer) can be offered for a fresh deliberate return.
    if(deviceOrigin?.atlas&&miniAnatomy?.presentation===deviceOrigin.atlas)miniAnatomy=null;
    selectedSensor=item;activeLane.hidden=true;reset();currentNodes=[];links=null;
    title.textContent='Sensorverlauf';
    scene?.setSemanticGraph(null);
    if(!embedded)crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(false,zone.label,()=>{
      const fromZoneIndex=fromIndex&&!returnRule&&!returnDevice;
      showZone(zone.key,rules,sensors,!fromZoneIndex,true);
      if(fromZoneIndex&&!restoreIndex())focusMapOrList(true);
    },zone.key);
    if(returnRule)crumb(false,returnRule.name,()=>{
      showRule(returnRule);
      restoreIndex();
    });
    if(deviceOrigin?.current()&&deviceOrigin.cameraCurrent()){
      const {device,entity,camera,key}=deviceOrigin;
      // reset() already closed transient peeks. Keep the stable device pose,
      // not a later flight completion while the map is hidden.
      camera.cancelFlight();camera.cancelGesture?.();
      const pose={...camera.camera},manual=camera.manualCameraRevision??0;
      if([pose.yaw,pose.pitch,pose.distance,pose.panX??0,pose.panY??0].every(Number.isFinite)&&pose.distance>0&&
        deviceOrigin.current()&&deviceOrigin.cameraCurrent()){
        deviceSensorReturn=deviceOrigin;
        let parent;
        const attached=()=>parent?.isConnected&&!parent.hidden&&!parent.disabled&&parent.ownerDocument===doc&&
          parent.parentElement===crumbs&&view.contains(parent)&&parent.getAttribute('aria-hidden')!=='true'&&
          parent.getClientRects().length>0;
        parent=crumb(false,device.name,()=>{
          if(deviceSensorReturn!==deviceOrigin)return;
          let valid=false;
          try{valid=attached()&&view.dataset.brainLevel==='sensor'&&selectedSensor===item&&
            deviceOrigin.current()&&deviceOrigin.cameraCurrent()&&(camera.manualCameraRevision??0)===manual&&
            deviceSensorReturn===deviceOrigin&&view.dataset.brainLevel==='sensor'&&selectedSensor===item&&attached();}catch{}
          deviceSensorReturn=null;
          if(!valid){parent.disabled=true;return;}
          selectedSensor=null;deviceOpenedFromList=deviceOrigin.fromList;
          camera.cancelFlight();camera.cancelGesture?.();camera.camera={...pose};
          // Returning from an existing sensor history is local navigation.
          // A camera sibling is not a new still/live viewing request.
          drawLevel(false,true);
          if(!deviceOrigin.current()||scene!==camera||cameraScope!==key||selectedSensor||view.dataset.brainLevel!=='device')return;
          // The old renderer was released. Only this exact current
          // deliberate direct return may request a fresh static volume.
          const returnedScope=camera.scope;
          const renewed=!!deviceOrigin.atlas&&stage.dataset.anatomyUnderlay!=='true'&&restoreReturnedDeviceAtlas(deviceOrigin,manual);
          if(deviceOrigin.atlas&&(!deviceOrigin.current()||scene!==camera||camera.scope!==returnedScope||cameraScope!==key||selectedSensor||view.dataset.brainLevel!=='device'))return;
          if(deviceOrigin.hadAtlas&&!renewed&&stage.dataset.anatomyUnderlay!=='true')
            mapActions.append(elem('p','brain-timer-note','Gerätekarte: symbolische Karte; vorheriges Modellsegment nicht mehr geladen.'));
          if(fromIndex&&restoreIndex())return;
          const matches=[...regions.children].filter(pin=>pin.dataset.brainKey===entity);
          if(hitAuthorized()&&matches.length===1&&hitVisible(matches[0])){restoreHitFocus(matches[0]);return;}
          if(!restoreIndex(true))focusMapOrList(true);
        });
        deviceOrigin.parent=parent;
        parent.dataset.brainDeviceSensorReturn='';
        parent.setAttribute('aria-label','Zur Gerätekarte: '+device.name);
        // Keep the existing dense crumb guard as well as a deliberate
        // physical button activation; synthetic callbacks never navigate.
        const activate=parent.onclick;
        parent.onclick=event=>{if(event?.isTrusted===true)activate?.(event);};
      }
    }
    crumb(true,item.name,()=>{});
    instructions.textContent='Aktueller Wert und Aufzeichnungen aus Home Assistant.';
    const heading=elem('h3','brain-sensor-history-heading',item.name);heading.tabIndex=-1;detail.append(heading);
    refreshSearch();if(historyLaunch)onSensorDetail(zone.key,item,detail,{historyLaunch});else onSensorDetail(zone.key,item,detail);
    if(onOriginalEntity)originalButton(detail,item.entity,'In Home Assistant öffnen',item.name);
    heading.focus();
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
      if(update(current+direction)===false)return;drawLevel(false);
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
      // Use the same literal source vocabulary as the configured graph. A
      // helper that is already an admitted source must not lose its name.
      const name=coverageTriggerSourceId(row.kind,row.entity)?
        memberName(row.entity):'';
      triggerRows.append(elem('li','',virtual[row.kind]+(name?' · '+name:'')));
    }
    // A separate descriptive row per exact configured clause supplements the
    // existing source list; no new graph relation, query, action or state.
    for(const row of brainConfiguredTriggerComparisons(rule))
      triggerRows.append(elem('li','','Grenzwert · '+memberName(row.entity)+' · '+row.caption));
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
      const targets=brainConfiguredStepTargets(step).filter(id=>
        typeof id==='string'&&/^[a-z_]+\.[a-z0-9_]{1,128}$/.test(id)).slice(0,64);
      const wait=brainConfiguredWaitLabel(step),alias=brainConfiguredStepAlias(step);
      stepRows.append(elem('li','',location(step.path,true)+(alias?' · Bezeichnung: '+alias:'')+' · '+
        (wait|| (targets.length?targets.map(memberName).join(', '):'Kein Ziel in der Karte ausgewiesen'))));
    }
    if(stepRows.childElementCount){
      const targets=elem('details','brain-configured-targets');
      targets.append(elem('summary','','Konfigurierte Ziele je Schritt'),
        elem('p','brain-timer-note','Das sind Ziele aus der Konfiguration, keine bestätigten Geräteaktionen.'),stepRows);
      section.append(targets);
    }
    if(!embedded)button(section,'Zur Regelkarte',()=>{
      const previous=conditionReturn.get(section);
      const origin=previous?.isConnected&&view.contains(previous)&&!previous.disabled&&
        previous.getAttribute('aria-hidden')!=='true'&&previous.getClientRects().length?
        previous:mapActions.querySelector('[data-brain-rule-config]');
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
      const anchor=zone.key,rule=selected;
      const link=button(group,'Nachlauf-Regler im Automationseditor',()=>
        openAfterrunShortcut(anchor,rule,row,null,link,true));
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
  function openAfterrunShortcut(anchor,rule,row,path,origin,legacy=false){
    // Navigation reuses the narrow current selected rule/path receipt. A
    // retained compact rule card is not itself a selected-zone grant.
    const current=()=>{
      try{return !embedded&&zone?.key===anchor&&selected===rule&&rules.includes(rule)&&
        !doc.hidden&&doc.visibilityState!=='hidden'&&view.isConnected&&origin?.isConnected===true&&
        origin.ownerDocument===doc&&view.contains(origin)&&!origin.closest('[hidden],[inert],[aria-hidden="true"]')&&
        origin.getClientRects().length>0&&doc.defaultView.getComputedStyle(origin).visibility==='visible'&&
        (typeof selectionScopeCurrent!=='function'||selectionScopeCurrent(anchor)===true)&&
        (legacy?legacyAfterrun(rule.entity)===row:exactAfterrun(path)===row);
      }catch{return false;}
    };
    if(current())onRuleParameter(anchor,row,path,origin,scene?{...scene.camera}:null,{legacy,selected:current});
  }
  // HA State.as_dict and the topology route both serialize UTC datetimes.
  // Preserve all six microseconds: Date.parse alone aliases distinct updates.
  function utcStateMarker(value){
    const match=typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    if(!match)return null;
    const second=match[1],parsed=Date.parse(second+'Z');
    if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,19)!==second)return null;
    return second+'.'+(match[2]??'').padEnd(6,'0')+'Z';
  }
  function refreshConfiguredTimeSnapshot(){
    const node=controls.querySelector('[data-brain-configured-time-snapshot]');
    if(!node)return;
    const exact=controls.querySelector('[data-brain-configured-next-time]');
    const text=selected&&!receipt&&!selectedSensor&&!selectedDevice&&zone&&exact?.hidden!==false?configuredTimeSnapshotText?.(zone.key,selected)??'':'';
    if(node.textContent!==text)node.textContent=text;node.hidden=!text;
  }
  function refreshRuleOperation(){
    refreshConfiguredTimeSnapshot();
    const note=controls.querySelector('[data-brain-rule-operation]');if(!note)return;
    const value=selected&&!receipt&&zone?ruleOperationText?.(zone.key,selected)??'':'';
    if(note.textContent!==value)note.textContent=value;note.hidden=!value;
  }
  function cancelConfiguredNextExpiry(){
    if(configuredNextExpiry){clearTimeout(configuredNextExpiry.timer);configuredNextExpiry=null;}
  }
  function clearConfiguredNextTime(){
    cancelConfiguredNextExpiry();
    for(const rule of rules)withdrawnSchedules.add(rule);
    configuredTimeSnapshotText?.(zone?.key,null,true);
    refreshConfiguredTimeSnapshot();updateConfiguredNextTime();
  }
  function updateConfiguredNextTime(){
    const node=controls.querySelector('[data-brain-configured-next-time]');
    if(!node||!selected){cancelConfiguredNextExpiry();return;}
    const rule=selected,anchor=zone?.key;
    // A precise State timestamp is not the selected topology's authority.
    // Reuse the already owned selected scope and, where required by the
    // normal App, its exact confirmed current registry witness.
    let scoped=false;
    try{scoped=!!anchor&&view.isConnected&&selectionScopeCurrent?.(anchor)===true&&
      (configuredTimeScopeCurrent===null||configuredTimeScopeCurrent(anchor)===true);}
    catch{}
    if(selected!==rule||zone?.key!==anchor||controls.querySelector('[data-brain-configured-next-time]')!==node)return;
    const planned=rule.configured_next_time,row=latestStates?.[rule.entity];
    const deadline=Date.parse(planned?.at),now=Date.now();
    const marker=utcStateMarker(row?.last_updated),expected=utcStateMarker(planned?.state_updated_at);
    const valid=scoped&&!withdrawnSchedules.has(rule)&&planned&&typeof planned.at==='string'&&typeof planned.evaluated_at==='string'&&
      typeof planned.state_updated_at==='string'&&typeof planned.zone==='string'&&planned.zone.length<=128&&
      !doc.hidden&&doc.visibilityState!=='hidden'&&node.isConnected&&row?.entity_id===selected.entity&&row.state==='on'&&!row.attributes?.restored&&!row.attributes?.assumed_state&&
      marker!==null&&marker===expected&&
      deadline>now&&deadline-now<=26*3600000&&Date.parse(planned.evaluated_at)<deadline&&
      deadline-Date.parse(planned.evaluated_at)<=26*3600000;
    if(!valid){cancelConfiguredNextExpiry();if(!scoped||latestStates)withdrawnSchedules.add(rule);node.hidden=true;node.textContent='';return;}
    try{
      const formatter=new Intl.DateTimeFormat('de-DE',{timeZone:planned.zone,dateStyle:'medium',timeStyle:'medium'});
      const label='Zum Stand '+formatter.format(new Date(planned.evaluated_at))+' · nächster konfigurierter Zeitpunkt: '+
        formatter.format(new Date(planned.at))+' ('+planned.zone+') · Bedingungen können die Ausführung verhindern.';
      if(node.textContent!==label)node.textContent=label;
      node.hidden=false;
      if(configuredNextExpiry?.node!==node||configuredNextExpiry.rule!==selected||configuredNextExpiry.deadline!==deadline){
        cancelConfiguredNextExpiry();
        const expiry={node,rule:selected,deadline,timer:null};configuredNextExpiry=expiry;
        expiry.timer=setTimeout(()=>{
          if(configuredNextExpiry!==expiry)return;
          configuredNextExpiry=null;
          // This timeout may only withdraw the already admitted timestamp.
          // No prediction refresh, request, or effect on another selection.
          if(selected!==expiry.rule||!view.isConnected||!node.isConnected||controls.querySelector('[data-brain-configured-next-time]')!==node)return;
          withdrawnSchedules.add(expiry.rule);node.hidden=true;node.textContent='';
        },Math.max(0,deadline-Date.now()));
      }
    }catch{cancelConfiguredNextExpiry();node.hidden=true;node.textContent='';}
  }
  // The spatial map deliberately has a legibility budget. An independent
  // index exposes the exact already-projected zone roster, including those
  // entries omitted from the current graph page. It never discovers entities
  // from global state or expands the existing control scope.
  function denseScopeCurrent(projection=null){
    try{return !!zone&&view.isConnected&&!doc.hidden&&doc.visibilityState!=='hidden'&&
      selectionScopeCurrent?.(zone.key)===true&&(typeof inventoryCoverage.denseScopeCurrent!=='function'||inventoryCoverage.denseScopeCurrent()===true)&&
      (!projection||projection===denseProjection&&projection.anchor===zone.key);}
    catch{return false;}
  }
  // A small complete map may never allocate a dense projection. Direct
  // selected-device controls still belong to the same current selection.
  function directDeviceSelectionRetired(){
    if(!zone||!selectedDevice||typeof createDeviceControl!=='function'||typeof selectionScopeCurrent!=='function')return false;
    try{return selectionScopeCurrent(zone.key)!==true;}catch{return true;}
  }
  // Passive text only. Bind to the displayed row object for this one selection.
  const gatewayLabels=new Map(),unknownGateway='Verbindung über ein Gateway nicht bestätigt.';
  let gatewayNote=null;
  function forgetGateways(){
    gatewayLabels.clear();
    if(gatewayNote)gatewayNote.textContent=unknownGateway;
    gatewayNote=null;
  }
  function gatewayScopeCurrent(anchor){
    try{return inventoryCoverage.denseScopeWatched===true&&denseScopeCurrentForInventory(anchor)&&
      inventoryCoverage.gatewayCurrent?.()===true;}catch{return false;}
  }
  function checkGateways(){
    if(gatewayLabels.size&&(!zone||!gatewayScopeCurrent(zone.key)))forgetGateways();
  }
  function indexGateways(raw,rows,standalone=[]){
    // Check ambiguity over the bounded original scope, then use only surviving display rows.
    if(!Array.isArray(standalone)||standalone.length>768||rows.length!==Math.min(raw.length,128))return;
    const devices=new Map(),claimed=new Set(standalone),via=new Map();
    if(claimed.size!==standalone.length)return;
    const valid=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);
    for(const [i,group] of raw.entries()){
      const row=rows[i];
      if(!valid(group?.id)||devices.has(group.id)||group.disabled_by||group.hidden_by||
          !Array.isArray(group.entities)||claimed.size+group.entities.length>768||
          row&&(row.id!==group.id||row.entities.length!==group.entities.length))return;
      for(const id of group.entities){if(typeof id!=='string'||claimed.has(id))return;claimed.add(id);}
      devices.set(group.id,row);
      if(Object.hasOwn(group,'via_device_id')){
        const target=group.via_device_id;
        if(!row||!valid(target))return;
        via.set(group.id,target);
      }
    }
    const duplicates=inventoryNameCollisions(rows);
    for(const [source,id] of via){
      const target=devices.get(id);
      if(!target||duplicates.has(id))continue;
      const seen=new Set();let hop=source;
      while(via.has(hop)&&!seen.has(hop)){seen.add(hop);hop=via.get(hop);}
      if(seen.has(hop))continue;
      // Never echo an address, opaque registry key or ambiguous fallback label.
      const label=target.name.normalize('NFC').trim();
      if(/^[\p{L}\p{M}\p{Nd} _()-]{1,128}$/u.test(label)&&/\p{L}/u.test(label)&&
        !/[a-f0-9]{12,}/iu.test(label.replace(/[ _()-]/gu,'')))gatewayLabels.set(devices.get(source),label);
    }
  }
  function withdrawDenseCoverage(redraw=true){
    forgetGateways();
    const hadProjection=!!denseProjection||!!denseMode||scopedStandaloneInventory.size>0||directDeviceSelectionRetired();
    const prefix=zone?'coverage:'+zone.key+'|':null;
    if(prefix)for(const key of cameraBookmarks.keys())if(key.startsWith(prefix))cameraBookmarks.delete(key);
    if(prefix&&cameraScope?.startsWith(prefix))cameraScope=null;
    denseReady=false;denseProjection=null;denseMode=null;
    if(!redraw||!hadProjection||!zone||!view.isConnected)return false;
    // Registry/session/visibility/utility invalidation cannot turn the old
    // dense snapshot into a still-readable compact snapshot. In particular
    // this also withdraws a rule or sensor detail reached from that snapshot.
    clearPassiveTimers();clearConfiguredNextTime();cancelSearchFlight();closeAssistant();resetActivePaths();
    miniAnatomy=null;rawEntityLabels=null;ruleListReturn=null;receipt=null;recentReceipts=null;
    verifiedPath.replaceChildren();activeMessage.textContent='';ruleReceiptNote.textContent='';
    densityNote.textContent='';manualStatus.textContent='';
    zone=null;rules=[];sensors=[];lights=[];fans=[];scopedDevices=[];scopedPlayers=[];scopedCameras=[];scopedCovers=[];
    scopedConcrete.clear();scopedNames.clear();scopedStandaloneInventory.clear();scopedScenes=[];scopedSearchRuleBindings=[];
    inventoryCoverage={};inlineRuleParameters=[];afterrunParameters=[];legacyParameters=[];mediaCapabilities={};
    manual=null;selected=null;selectedSensor=null;selectedDevice=null;currentNodes=[];links=null;
    denseWithdrawn=true;searchInput.value='';reset();refreshSearch(false);
    timerList.replaceChildren();activity.hidden=true;
    status.textContent='Aktueller Umfang nicht verfügbar';title.textContent='Zonenzuordnung nicht mehr bestätigt';
    instructions.textContent='Bitte öffne die Zone erneut, um ihren aktuell bestätigten Umfang zu sehen.';
    index.hidden=stage.hidden=camera.hidden=legend.hidden=anatomyToggle.hidden=zoneSearch.hidden=true;
    scene?.setSemanticGraph(null);scene?.setConfiguredRoute(null);scene?.setVerifiedRoute(null);scene?.setAnatomicalSurface(false);
    return true;
  }
  function changeDenseMode(projection,expected,next,focus=true){
    if(projection!==denseProjection||denseMode!==expected)return false;
    if(!denseScopeCurrent(projection)){withdrawDenseCoverage();return false;}
    if(selected||selectedDevice||selectedSensor)return false;
    denseMode=next;drawLevel(focus);return true;
  }
  function denseMap(projection,mode){
    if(!denseScopeCurrent(projection)||!mode)return null;
    const current=()=>{if(projection!==denseProjection||denseMode!==mode)return false;
      if(!denseScopeCurrent(projection)){withdrawDenseCoverage();return false;}
      return !selected&&!selectedDevice&&!selectedSensor;};
    const empty={configurationLinks:[],traceTargets:[],timerKeys:new Set(),omitted:{}};
    if(mode.group===null){
      const nodes=projection.groups.filter(group=>group.count).map(group=>{
        const open=()=>changeDenseMode(projection,mode,{group:group.key,page:0,relationPage:0});
        // Existing device-lane layout supports semantic zoom; this is a
        // labelled aggregate, never a device ID, state, grant or command.
        return {key:'coverage-group:'+group.key,kind:'device',label:group.label+' · '+group.count+' Entitäten',
          coverageGroup:group,coverageCurrent:current,open,zoom:open};
      });
      return {...empty,nodes,links:[],coveragePage:null};
    }
    const selectedPage=brainDenseCoveragePage(projection,mode.group,mode.page,mode.relationPage);
    if(!selectedPage)return null;
    const primary=new Set(selectedPage.primaryIds),loaded=new Set(projection.loadedRuleIds);
    const nodes=[...selectedPage.primaryIds,...selectedPage.contextIds].map(id=>{
      const group=coverageGroup(id),kind=group==='sensors'?'input':group==='helpers'?'helper':group==='automations'?'rule':'output';
      const matches=loaded.has(id)?rules.filter(row=>row.entity===id):[];
      const rule=matches.length===1?matches[0]:null;
      const open=rule?()=>{if(denseScopeCurrent(projection)&&denseMode===mode&&rules.includes(rule))showRule(rule);}:null;
      return {key:id,kind,label:inventoryName(id)||rule?.name||memberName?.(id)||id,open,
        coveragePage:true,coveragePrimary:primary.has(id),coverageCurrent:current};
    });
    const exactLinks=selectedPage.links.map(row=>[row.from,row.to]);
    // Dense map is a configuration inventory, not an observed run. All
    // edges here stay configured; ordinary/actual rule live views are unchanged.
    return {...empty,nodes,links:exactLinks,configurationLinks:exactLinks,coveragePage:selectedPage};
  }
  function mountDenseControls(projection,mode,selectedPage){
    const note=elem('p','brain-map-rule-note');note.dataset.brainCoverageStatus='';
    note.textContent=projection.knownEntityCount+' geladene bestätigte Entitäten · '+(projection.coverage.topology==='unavailable'?
      'Regel- und Verbindungsumfang unbekannt':projection.knownLoadedRuleCount+' geladene Automationen · '+
      projection.knownLinkCount+' bekannte lokale konfigurierte Verbindungen')+'. Gerätegruppen werden nicht als zusätzliche Entitäten gezählt.';
    mapActions.append(note);
    const incomplete=elem('p','brain-map-rule-note','Gesamtumfang außerhalb der geladenen Zuordnung unbekannt.'+
      (projection.coverage.sensors==='partial_or_unknown'?' Sensorliste möglicherweise unvollständig.':'')+
      (projection.coverage.deviceScope==='partial_or_unknown'?' Gerätezuordnung möglicherweise unvollständig.':'')+
      (projection.coverage.topology==='unavailable'?' Regelstruktur nicht verfügbar – weitere Verbindungen unbekannt.':
        projection.coverage.topology==='partial'?' Regelstruktur teilweise bekannt – weitere Verbindungen unbekannt.':''));
    incomplete.dataset.brainCoverageUnknown='';mapActions.append(incomplete);
    if(!selectedPage){
      instructions.textContent='Geladene Entitäten nach Gruppen. Gruppenpunkte zeigen nur bestätigte Anzahlen, keine Aktivität. Öffne eine Gruppe für einzelne Entitäten und konfigurierte Beziehungen.';
      indexTitle.textContent='Entitätsgruppen als Liste';index.open=true;return;
    }
    const group=projection.groups.find(row=>row.key===mode.group);
    instructions.textContent=group.label+' · '+selectedPage.primaryIds.length+' Entitäten dieser Gruppe · '+selectedPage.contextIds.length+
      ' verknüpfte Entitäten. Gezeichnete Kanten sind nur bestätigte Konfiguration, keine ausgeführte Regel.';
    indexTitle.textContent='Kartenpunkte dieses Ausschnitts als Liste';index.open=true;
    const back=button(mapActions,'Zurück zu Entitätsgruppen',()=>{if(back.isConnected)changeDenseMode(projection,mode,{group:null,page:0,relationPage:0});});
    back.dataset.brainCoverageBack='';
    const pageNote=elem('p','brain-map-rule-note',projection.coverage.links==='unavailable'?
      'Regelstruktur nicht verfügbar. Verbindungsumfang unbekannt.':brainCoverageLinkSummary(selectedPage.links.length,selectedPage.knownOffPageIncidentLinkCount));
    pageNote.dataset.brainCoverageLinks='';
    if(projection.coverage.links!=='unavailable'){
      pageNote.dataset.brainCoverageKnown=String(selectedPage.links.length);
      pageNote.dataset.brainCoverageOther=String(selectedPage.knownOffPageIncidentLinkCount);
    }
    mapActions.append(pageNote);
    // The existing page projection retains directed literal role evidence.
    // The spatial line style alone does not distinguish an input, condition,
    // threshold or target. Keep a compact textual counterpart for exactly
    // this page, not another graph, execution claim or data request.
    if(selectedPage.links.length){
      const relations=elem('details','brain-coverage-relations');relations.dataset.brainCoverageRelationList='';
      const heading=elem('summary','','Konfigurierte Verbindungen dieses Ausschnitts · '+selectedPage.links.length);
      const rows=elem('ul','brain-coverage-relation-rows'),loaded=new Set(projection.loadedRuleIds),
        ruleNames=new Map(rules.filter(row=>loaded.has(row?.entity)).map(row=>[row.entity,row.name]));
      const validName=value=>typeof value==='string'&&value.trim()?value:null;
      const names=projection.groups.flatMap(group=>group.ids.map(id=>({id,name:(validName(inventoryName(id))||validName(ruleNames.get(id))||validName(memberName?.(id))||id).slice(0,160)})));
      const collisions=inventoryNameCollisions(names),byId=new Map(names.map(row=>[row.id,row]));
      const label=id=>inventoryAccessibleName(byId.get(id),collisions);
      const roles={trigger:'Auslöser',condition:'Bedingung',threshold:'Schwellenwert',target:'Ziel'};
      for(const row of selectedPage.links){
        const item=elem('li','brain-coverage-relation-row');item.dataset.brainCoverageFrom=row.from;item.dataset.brainCoverageTo=row.to;
        item.append(elem('span','brain-coverage-relation-path',label(row.from)+' → '+label(row.to)),
          elem('small','brain-coverage-relation-roles',row.roles.map(role=>roles[role]).join(' · ')));
        rows.append(item);
      }
      relations.append(heading,rows);mapActions.append(relations);
    }
    const change=(page,relationPage)=>{
      if(projection!==denseProjection||denseMode!==mode)return false;
      if(!denseScopeCurrent(projection)){withdrawDenseCoverage();return false;}
      denseMode={group:mode.group,page,relationPage};return true;
    };
    mountPager('coverage-entities',group.label,group.count,BRAIN_COVERAGE_PRIMARY,mode.page,
      ['Vorige Kartenpunkte','Weitere Kartenpunkte'],page=>change(page,0));
    mountPager('coverage-relations','Verbindungsausschnitte',selectedPage.relationPageCount,1,mode.relationPage,
      ['Vorige Verbindungen','Weitere Verbindungen'],relationPage=>change(mode.page,relationPage));
  }
  // Only the already-admitted inventory participates, across all of its
  // pages. Keep ordinary display names compact; exact IDs disambiguate
  // otherwise identical visible names without changing the action scope.
  function inventoryNameCollisions(rows){
    const groups=new Map();
    for(const row of rows){
      const name=row.name.normalize('NFC').replace(/\s+/gu,' ').trim();
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(row.id);
    }
    return new Set([...groups.values()].filter(ids=>ids.length>1).flat());
  }
  function inventoryAccessibleName(row,collisions){
    return collisions.has(row.id)?row.name+' ('+row.id+')':row.name;
  }
  function appendInventoryIdentity(slot,row,collisions){
    if(collisions.has(row.id))slot.append(elem('small','brain-inventory-identity',row.id));
  }
  function mountCompleteInventory(whole=false,coverage=null){
    const anchor=zone.key,groupNames=BRAIN_COVERAGE_GROUPS.map(([key])=>key),labels=new Map(BRAIN_COVERAGE_GROUPS);
    const matchingRules=new Map(rules.filter(row=>/^automation\.[a-z0-9_]{1,128}$/.test(row?.entity)&&
      (!coverage||coverage.loadedRuleIds.includes(row.entity))).map(row=>[row.entity,row]));
    const ids=coverage?coverage.groups.flatMap(group=>group.ids):[...new Set([...inventoryIds(),...matchingRules.keys()])];
    const rows=ids.map(id=>({id,group:coverageGroup(id),name:(inventoryName(id)||matchingRules.get(id)?.name||memberName?.(id)||id).slice(0,160)}))
      .sort((a,b)=>groupNames.indexOf(a.group)-groupNames.indexOf(b.group)||a.name.localeCompare(b.name,'de')||a.id.localeCompare(b.id));
    // The dense map already carries its own device-scope coverage note.
    // Ordinary/Mini lists must also disclose the same known partial scope,
    // even when not one device was confirmed by this read.
    const devicePartial=!coverage&&inventoryCoverage.deviceScopeIncomplete===true;
    if(!rows.length&&!inventoryCoverage.sensorsIncomplete&&!inventoryCoverage.topologyUnavailable&&!devicePartial)return;
    const collisions=inventoryNameCollisions(rows);
    const disclosure=elem('details','brain-complete-inventory');disclosure.open=true;
    disclosure.dataset.brainCompleteInventory='';
    const heading=elem('summary','','Zugeordnete Entitäten im bestätigten Umfang · '+rows.length);
    const info=elem('p','',whole?'Bestätigter Umfang der aktuellen Zone. Diese Kartenansicht enthält die bestätigten Entitäten; der Namensindex bleibt auch beim Zoomen erreichbar.':'Bestätigter Umfang der aktuellen Zone. Die räumliche Karte zeigt einen begrenzten Ausschnitt; diese Liste zeigt auch nicht eingezeichnete Entitäten.');
    const topicCounts=groupNames.map(group=>({group,count:rows.filter(row=>row.group===group).length})).filter(row=>row.count);
    const counts=elem('p','brain-inventory-counts',topicCounts.map(({group,count})=>labels.get(group)+': '+count).join(' · ')||'Keine bestätigten Entitäten.');
    const topics=elem('nav','brain-inventory-topics'),topicHeadings=new Map();topics.setAttribute('aria-label','Entitätsgruppen direkt anzeigen');
    const body=elem('div','brain-inventory-body'),nav=elem('nav','brain-inventory-nav'),pageState=elem('span','');
    nav.setAttribute('aria-label','Zonenentitäten blättern');
    let offset=0;const limit=128;
    const valid=()=>disclosure.isConnected&&zone?.key===anchor&&!selected&&!selectedDevice&&!selectedSensor&&(!coverage||denseScopeCurrent(coverage));
    const render=()=>{
      body.replaceChildren();topicHeadings.clear();inventoryValues.clear();
      for(const group of groupNames){
        const visible=rows.slice(offset,offset+limit).filter(row=>row.group===group);if(!visible.length)continue;
        const section=elem('section','brain-inventory-group'),list=elem('ul','brain-inventory-list');
        const groupHeading=elem('h4','',labels.get(group));groupHeading.tabIndex=-1;topicHeadings.set(group,groupHeading);
        section.dataset.brainInventoryGroup=group;section.append(groupHeading,list);body.append(section);
        for(const row of visible){
          const li=elem('li','brain-inventory-entry');li.dataset.brainInventoryEntity=row.id;
          const rule=matchingRules.get(row.id),sensor=sensors.find(item=>item.entity===row.id);
          const current=()=>valid()&&li.isConnected&&(scopedConcrete.has(row.id)||rules.includes(rule));
          const jump=scopedStandaloneInventory.has(row.id)?null:rule?()=>showRule(rule):sensor&&onSensorDetail?()=>showSensor(sensor,true):
            canEntityDetails?.(row.id)===true?()=>row.id.startsWith('camera.')&&stockOriginalOnly&&cameraOriginalNotice&&scopedCameras.includes(row.id)?openCameraDevice(row.id):onEntityDetails(row.id,target):
            onOriginalEntity&&canOpenOriginalEntity?.(row.id)===true?()=>onOriginalEntity(row.id,target):null;
          let target=null;
          if(jump){
            target=button(li,row.name,()=>{if(current())jump();});
            target.setAttribute('aria-label',inventoryAccessibleName(row,collisions)+': '+(rule?'Regelkarte öffnen':sensor&&onSensorDetail?'Verlauf öffnen':row.id.startsWith('camera.')&&stockOriginalOnly&&cameraOriginalNotice&&scopedCameras.includes(row.id)?'Kamerakarte öffnen':'Entitätsdetails öffnen'));
            if(rule)target.onclick=event=>{
              if(!current()||!view.isConnected||rules.filter(item=>item.entity===row.id).length!==1)return;
              // Retain the exact complete-inventory origin. Legacy local
              // projections lacking a scope callback keep the old open only.
              if(typeof selectionScopeCurrent!=='function'){jump();return;}
              try{if(selectionScopeCurrent(anchor)!==true)return;}catch{return;}
              ruleListReturn={anchor,rule:rule.entity,inventory:true};jump();
              if(event?.isTrusted)focusDeepArrival(rule);
            };
            else if(sensor&&onSensorDetail&&typeof prepareSensorHistory==='function'){
              target.dataset.brainSensorHistoryLaunch=row.id;
              target.onclick=event=>{if(current())launchSensorHistory(sensor,target,event);};
            }
          }
          else li.append(elem('strong','',row.name));
          appendInventoryIdentity(li,row,collisions);
          const value=elem('span','brain-inventory-value','Nicht verfügbar');li.append(value);
          inventoryValues.set(row.id,value);list.append(li);
        }
      }
      pageState.textContent=rows.length?(offset+1)+'–'+Math.min(offset+limit,rows.length)+' von '+rows.length:'0 bestätigte Entitäten';
      previous.disabled=offset===0;next.disabled=offset+limit>=rows.length;
      if(latestStates)updateInventory(latestStates);
    };
    const previous=button(nav,'Vorige Entitäten',()=>{if(valid()&&offset){offset-=limit;render();}});
    nav.append(pageState);
    const next=button(nav,'Weitere Entitäten',()=>{if(valid()&&offset+limit<rows.length){offset+=limit;render();}});
    nav.hidden=rows.length<=limit;
    disclosure.append(heading,info);
    if(inventoryCoverage.sensorsIncomplete)disclosure.append(elem('p','brain-inventory-coverage','Sensorliste unvollständig – nicht alle zugeordneten Sensoren sind bestätigt.'));
    if(devicePartial)disclosure.append(elem('p','brain-inventory-coverage','Gerätezuordnung möglicherweise unvollständig – weitere Geräte nicht bestätigt.'));
    if(inventoryCoverage.topologyUnavailable)disclosure.append(elem('p','brain-inventory-coverage','Regelstruktur nicht verfügbar – Automationen möglicherweise unvollständig.'));
    if(typeof selectionScopeCurrent==='function'&&topicCounts.length){
      for(const {group,count} of topicCounts){
        const first=rows.findIndex(row=>row.group===group),id=rows[first]?.id;
        if(first<0||!id)continue;
        const shortcut=button(topics,labels.get(group)+': '+count,()=>{
          const current=()=>{try{return shortcut.isConnected&&valid()&&view.isConnected&&selectionScopeCurrent(anchor)===true&&
            (scopedConcrete.has(id)||rules.includes(matchingRules.get(id)));}catch{return false;}};
          if(!current())return;
          const targetOffset=Math.floor(first/limit)*limit;if(offset!==targetOffset){offset=targetOffset;render();}
          const target=topicHeadings.get(group);if(!current()||!target?.isConnected)return;
          disclosure.open=true;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
        });shortcut.dataset.brainInventoryTopic=group;
      }
      if(topics.children.length)counts.hidden=true;
    }
    disclosure.append(counts);if(topics.children.length)disclosure.append(topics);disclosure.append(body,nav);controls.append(disclosure);render();
    // Search may identify an admitted entity outside the bounded spatial map
    // and current inventory page. Navigate the existing local list only,
    // without opening an entity, history, Original or another scope.
    return id=>{
      const current=()=>{
        try{return valid()&&view.isConnected&&selectionScopeCurrent?.(anchor)===true&&
          (scopedConcrete.has(id)||rules.includes(matchingRules.get(id)));}catch{return false;}
      };
      if(!current())return false;
      const position=rows.findIndex(row=>row.id===id);
      if(position<0)return false;
      const targetOffset=Math.floor(position/limit)*limit;
      if(offset!==targetOffset){offset=targetOffset;render();}
      if(!current())return false;
      const matches=[...body.querySelectorAll('[data-brain-inventory-entity]')].filter(row=>row.dataset.brainInventoryEntity===id);
      if(matches.length!==1||!matches[0].isConnected)return false;
      disclosure.open=true;
      const row=matches[0],target=row.querySelector('button:not([disabled])')??row;
      if(target===row)row.tabIndex=-1;
      target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
      return true;
    };
  }
  // The backend verifies the loaded Timer only at the selected workspace
  // read. A changed stream value invalidates that snapshot; it never becomes
  // proof of a new timer state or an automation/physical effect.
  function clearPassiveTimers(){
    passiveTimerSnapshot=null;passiveTimerIdentities=null;passiveTimerWithdrawn.clear();passiveTimerRows.clear();
    passiveTimerSection?.remove();passiveTimerSection=null;
  }
  function passiveTimerCurrent(){
    return !!passiveTimerSnapshot&&view.isConnected&&zone?.key===passiveTimerSnapshot.anchor&&
      !doc.hidden&&doc.visibilityState!=='hidden'&&passiveTimerScopeCurrent?.(passiveTimerSnapshot.anchor)===true;
  }
  function updatePassiveTimers(states){
    if(!passiveTimerSnapshot)return;
    if(!passiveTimerCurrent()){clearPassiveTimers();return;}
    for(const row of passiveTimerSnapshot.items){
      const sample=Object.hasOwn(states??{},row.entity)?states[row.entity]:null,a=sample?.attributes;
      if(sample?.entity_id!==row.entity||sample.state!==row.state||!a||typeof a!=='object'||Array.isArray(a)||
        ['restored','assumed_state'].some(key=>Object.hasOwn(a,key)&&a[key]!==false))passiveTimerWithdrawn.add(row.entity);
      const value=passiveTimerRows.get(row.entity),label=passiveTimerWithdrawn.has(row.entity)?'Nicht mehr bestätigt':({idle:'Inaktiv',active:'Aktiv',paused:'Pausiert'})[row.state];
      if(value&&value.textContent!==label)value.textContent=label;
    }
  }
  // Path-only marker: no member, generic index, search, click or command.
  // Existing named active lane is the accessible alternative. Updating only
  // the extra node preserves all existing DOM controls/focus and camera.
  function syncLiveTimerMap(){
    const canMap=!embedded&&!selected&&!selectedDevice&&!selectedSensor&&!!zone&&!mapFailed&&!stage.hasAttribute('data-brain-coverage-map')&&
      stage.hasAttribute('data-brain-complete-map')&&!!links&&passiveTimerCurrent();
    const desired=new Map(),pairs=new Map();
    const baseKeys=new Set(currentNodes.map(node=>node.key));
    for(const path of activePaths){
      if(!path.timerIdentity||path.timerMapWithdrawn)continue;
      const timer=latestStates?.[path.timer],output=latestStates?.[path.output],ruleState=latestStates?.[path.rule];
      if(!passiveTimerCurrent()||!exactPassiveTimerIdentity(path.timerIdentity,zone.key,path.timer,passiveTimerIdentities)||
        !brainCurrentTimerWitness(timer,path.timer,'active',path.timerProof.updated,path.timerProof.context)||
        !brainCurrentTimerWitness(output,path.output,'on',path.outputProof.updated,path.outputProof.context)||
        !sameBrainActiveRuleInterval(path.ruleInterval,ruleState,path.rule)||
        !Number.isFinite(path.timerMapDeadline)||performance.now()>=path.timerMapDeadline||
        Date.parse(timer.attributes.finishes_at)!==path.expires||Date.now()>=path.expires){
        path.timerMapWithdrawn=true;continue;
      }
      if(!canMap||baseKeys.has(path.timer)||!baseKeys.has(path.input)||!baseKeys.has(path.rule)||!baseKeys.has(path.output)||
         !links.some(([a,b])=>a===path.input&&b===path.rule)||!links.some(([a,b])=>a===path.rule&&b===path.output))continue;
      const named=passiveTimerSnapshot.items.find(row=>row.entity===path.timer);
      if(!named||!desired.has(path.timer)&&(desired.size>=8||currentNodes.length+desired.size>=40))continue;
      const key=JSON.stringify([path.rule,path.timer]);
      if(!pairs.has(key)&&links.length+pairs.size>=128)continue;
      desired.set(path.timer,named.name);pairs.set(key,[path.rule,path.timer]);
    }
    const nextEdges=[...pairs.values()],changed=desired.size!==liveTimerPins.size||[...desired.keys()].some(key=>!liveTimerPins.has(key));
    if(changed){
      for(const [key,pin] of liveTimerPins)if(!desired.has(key)){pin.remove();liveTimerPins.delete(key);}
      for(const [key,name] of desired)if(!liveTimerPins.has(key)){
        const pin=marker({key,label:name,kind:'output'},currentNodes.length+liveTimerPins.size);
        pin.dataset.brainLiveTimer='';pin.append(elem('span','brain-rule-node-caption',name));
        liveTimerPins.set(key,pin);
      }
    }
    liveTimerEdges=nextEdges;
    const priorNote=mapActions.querySelector('[data-brain-live-timer-note]');
    if(desired.size){
      const note=priorNote??elem('p','brain-map-rule-note');note.dataset.brainLiveTimerNote='';
      const text='Zusätzlich im aktuellen Pfad belegt: '+desired.size+' Nachlauf-Timer.'+
        ' Kein zusätzlicher Steuerpunkt; der Original-Timerbestand bleibt eine Momentaufnahme.';
      if(note.textContent!==text)note.textContent=text;
      if(!priorNote)mapActions.append(note);
    }else priorNote?.remove();
    if(changed&&canMap)setCameraScope('zone:'+zone.key,false,()=>showOverview(true),true);
    else if(changed&&!canMap&&zone&&!selected&&!selectedDevice&&!selectedSensor&&!stage.hasAttribute('data-brain-coverage-map')&&stage.hasAttribute('data-brain-complete-map')&&!mapFailed)
      setCameraScope('zone:'+zone.key,false,()=>showOverview(true),true);
  }
  function mountPassiveTimers(){
    if(!passiveTimerCurrent()){clearPassiveTimers();return;}
    const snapshot=passiveTimerSnapshot,section=elem('section','brain-active-timers');passiveTimerSection=section;
    section.dataset.brainPassiveTimers='';section.setAttribute('aria-label','Bestätigte Original-Timer');
    section.append(elem('h3','','Original-Timer im bestätigten Umfang · '+snapshot.items.length),
      elem('p','brain-timer-note','Zustand beim ausgewählten Zonenabruf. Bei abweichender oder fehlender Zustandsmeldung wird der Wert zurückgezogen. Kein Nachweis einer Regelausführung.'));
    if(snapshot.truncated)section.append(elem('p','brain-timer-note','Begrenzte Anzeige: erste 32 bestätigte Timer; weitere sind nicht in diesem Ausschnitt enthalten.'));
    if(snapshot.items.length){
      const list=elem('ul','brain-inventory-list');
      for(const row of snapshot.items){
        const li=elem('li','brain-inventory-entry');li.dataset.brainPassiveTimer=row.entity;
        const value=elem('span','brain-inventory-value',passiveTimerWithdrawn.has(row.entity)?'Nicht mehr bestätigt':({idle:'Inaktiv',active:'Aktiv',paused:'Pausiert'})[row.state]);
        li.append(elem('strong','',row.name),value);list.append(li);passiveTimerRows.set(row.entity,value);
      }
      section.append(list);
    }else section.append(elem('p','brain-timer-note','Keine Original-Timer im bestätigten Umfang.'));
    controls.append(section);if(latestStates!==null)updatePassiveTimers(latestStates);
  }
  // Large device rosters are a local index over the existing exact bounded
  // grouping, not a new discovery/authorization route. Off-map entries remain
  // passive until a fresh, exact-device Original adapter is available.
  function mountLargeDeviceInventory(device){
    const anchor=zone.key,ids=device.entities.filter(id=>scopedConcrete.has(id)),
      total=device.reportedEntityTotal??ids.length;
    if(total<=32)return;
    const mapped=new Set(currentNodes.filter(node=>ids.includes(node.key)).map(node=>node.key));
    const section=elem('details','brain-complete-inventory');section.open=true;section.dataset.brainDeviceInventory='';
    const title=elem('summary','','Geräteentitäten im bestätigten Umfang · '+ids.length);
    section.append(title,elem('p','brain-inventory-counts',mapped.size+' in der Karte · '+(ids.length-mapped.size)+' weitere im Namensindex.'));
    if(total>ids.length)section.append(elem('p','brain-inventory-coverage','Begrenzter Geräteumfang: '+ids.length+' von '+total+' gelieferten Zuordnungen angezeigt. Weitere Zuordnungen sind hier nicht bestätigt.'));
    section.append(elem('p','','Alle hier aufgeführten Namen und gemeldeten Zustände gehören zur aktuellen Gerätezuordnung. '+
      (!embedded&&typeof onOffMapOriginal==='function'?'Karteneinträge lassen sich fokussieren. Weitere Originalentitäten öffnen sich hier nur bei bestätigter Gerätezuordnung; sonst bleiben sie lesbar.':
        'Ein Karteneintrag kann fokussiert werden; nicht eingezeichnete Entitäten sind hier nur lesbar.')));
    const body=elem('ul','brain-inventory-list'),nav=elem('nav','brain-inventory-nav'),position=elem('span','');
    nav.setAttribute('aria-label','Geräteentitäten blättern');position.setAttribute('role','status');
    const focusStatus=elem('p','brain-inventory-counts');focusStatus.dataset.brainDeviceMapFocusStatus='';focusStatus.setAttribute('role','status');focusStatus.hidden=true;
    const size=16;let offset=0;
    const current=()=>section.isConnected&&zone?.key===anchor&&selectedDevice===device&&!selected&&!selectedSensor;
    const scopeCurrent=()=>current()&&inventoryCoverage.denseScopeWatched===true&&denseScopeCurrent();
    const rows=ids.map(id=>({id,name:(scopedNames.get(id)||memberName?.(id)||id).slice(0,160)}));
    const collisions=inventoryNameCollisions(rows);
    const setFocusStatus=text=>{focusStatus.textContent=text;focusStatus.hidden=!text;};
    const render=()=>{
      setFocusStatus('');body.replaceChildren();inventoryValues.clear();
      for(const row of rows.slice(offset,offset+size)){
        const li=elem('li','brain-inventory-entry');li.dataset.brainDeviceEntity=row.id;
        li.append(elem('strong','',row.name));
        appendInventoryIdentity(li,row,collisions);
        const accessibleName=inventoryAccessibleName(row,collisions);
        const value=elem('span','brain-inventory-value','Nicht verfügbar');li.append(value);inventoryValues.set(row.id,value);
        if(mapped.has(row.id)){
          const target=button(li,'Karteneintrag fokussieren',()=>{});target.onclick=event=>{
            const rowCurrent=()=>scopeCurrent()&&section.open&&target.isConnected&&scopedDevices.includes(device)&&scopedDevices.filter(item=>item.id===device.id).length===1&&device.entities.filter(id=>id===row.id).length===1&&scopedConcrete.has(row.id);
            if(!event?.isTrusted||!rowCurrent())return;
            setFocusStatus('');target.focus({preventScroll:true});
            const activeDoc=doc.activeElement,activeScope=scope.activeElement;
            const focusCurrent=()=>rowCurrent()&&doc.activeElement===activeDoc&&scope.activeElement===activeScope&&activeScope===target;
            const fallback=()=>{
              if(!focusCurrent())return;
              setFocusStatus(accessibleName+' · Karteneintrag derzeit nicht erreichbar. Namensliste bleibt verfügbar.');
              const entries=[...list.children].filter(node=>node.dataset.brainNodeEntity===row.id);
              if(entries.length===1){const entry=entries[0];index.open=true;const item=entry.querySelector('button:not([disabled])')??entry;item.tabIndex=item.tabIndex<0?0:item.tabIndex;item.focus({preventScroll:true});item.scrollIntoView({block:'nearest'});}
            };
            const pins=[...regions.children].filter(node=>node.matches('button.brain-region[data-brain-key]')&&node.dataset.brainKey===row.id&&!node.hasAttribute('data-brain-live-timer'));
            if(!hitAuthorized()||pins.length!==1||pins[0].disabled){fallback();return;}
            // Deliberate presentation only: the exact mapped point may be
            // clipped by the current camera. Never activate its semantic
            // click/zoom or choose another entity or obtain a new projection.
            const pin=pins[0],camera=scene,scopeAtStart=scene.scope,key=cameraScope,manual=scene.manualCameraRevision??0,pose={...scene.camera};
            const flightCurrent=()=>focusCurrent()&&hitAuthorized()&&scene===camera&&scene.scope===scopeAtStart&&cameraScope===key&&
              (scene.manualCameraRevision??0)===manual&&regions.contains(pin)&&pin.dataset.brainKey===row.id&&!pin.disabled;
            if(!scene.flyTo(row.id,{current:flightCurrent,onComplete:()=>{
              if(!flightCurrent())return;
              if(!hitVisible(pin)){scene.camera={...pose};scene.draw();fallback();return;}
              setFocusStatus(accessibleName+' · auf der Karte fokussiert.');
              // Focus/scroll can synthesize a legacy sensor hover. Use its
              // existing dismissal latch; a subsequent deliberate pin click
              // still opens exactly the ordinary history action.
              if(currentNodes.some(node=>node.key===row.id&&node.quick))dismissedQuickOwner=pin;
              restoreHitFocus(pin);pin.scrollIntoView({block:'nearest',inline:'nearest'});
            }}))fallback();
          };
          target.setAttribute('aria-label','Karteneintrag fokussieren: '+accessibleName);
        }else if(!embedded&&typeof onOffMapOriginal==='function'&&canOpenOffMapOriginal?.(device.id,row.id)===true){
          const target=button(li,'Originalentität öffnen',()=>{
            const rowCurrent=()=>current()&&target.isConnected&&device.entities.includes(row.id)&&scopedConcrete.has(row.id)&&!mapped.has(row.id);
            if(rowCurrent()&&canOpenOffMapOriginal?.(device.id,row.id)===true)onOffMapOriginal(device.id,row.id,target,rowCurrent);
          });
          target.setAttribute('aria-label','Originalentität öffnen: '+accessibleName);
        }else li.append(elem('small','','Nur Zustandsanzeige'));
        body.append(li);
      }
      position.textContent=(offset+1)+'–'+Math.min(offset+size,rows.length)+' von '+rows.length;
      previous.disabled=offset===0;next.disabled=offset+size>=rows.length;
      if(latestStates)updateInventory(latestStates);
    };
    const previous=button(nav,'Vorige Geräteentitäten',()=>{if(current()&&offset){offset-=size;render();if(previous.disabled)next.focus({preventScroll:true});}});
    nav.append(position);
    const next=button(nav,'Weitere Geräteentitäten',()=>{if(current()&&offset+size<rows.length){offset+=size;render();if(next.disabled)previous.focus({preventScroll:true});}});
    nav.hidden=rows.length<=size;section.append(focusStatus,body,nav);controls.append(section);render();
  }
  function updateInventory(states){
    const allowReported=typeof currentReportedAutomationScope==='function'&&
      [...inventoryValues.keys()].some(id=>id.startsWith('automation.')&&brainReportedAutomationCount(states,id)>0)&&currentReportedAutomationScope();
    // These are the current stock HA domain enums, not an inferred device
    // action or a capability grant. Climate State names the selected mode;
    // the separate hvac_action is deliberately not inferred from that mode.
    const vacuumActivity={docked:'An Ladestation',idle:'Inaktiv',cleaning:'Reinigt',paused:'Pausiert',returning:'Kehrt zurück',error:'Fehler'},
      climateMode={off:'Modus: Aus',heat:'Modus: Heizen',cool:'Modus: Kühlen',heat_cool:'Modus: Heizen/Kühlen',auto:'Modus: Automatik',dry:'Modus: Entfeuchten',fan_only:'Modus: Lüfter'};
    for(const [id,value] of inventoryValues){
      const sample=states&&Object.hasOwn(states,id)?states[id]:null,a=sample?.attributes;
      const valid=sample&&Object.hasOwn(sample,'entity_id')&&sample.entity_id===id&&a&&!a.restored&&!a.assumed_state;
      let text='Nicht verfügbar';
      if(valid){
        if(/^(light|switch)\./.test(id))text=brainLightReport(sample,id.startsWith('light.')).text||text;
        else if(/^(sensor|input_number)\./.test(id)){
          const raw=typeof sample.state==='string'?sample.state.trim():'',unit=a.unit_of_measurement;
          if(brainMetricValid(raw,unit)&&
            (unit==null||typeof unit==='string'&&/^[-+\p{L}\p{N}\p{Sc}°%‰·/^. *_]{1,16}$/u.test(unit)))
            text=metricText(Number(raw))+(unit?' '+unit:'');
        }else if(id.startsWith('vacuum.')||id.startsWith('climate.')){
          const labels=id.startsWith('vacuum.')?vacuumActivity:climateMode;
          if(typeof sample==='object'&&!Array.isArray(sample)&&Object.hasOwn(sample,'state')&&Object.hasOwn(sample,'attributes')&&typeof a==='object'&&!Array.isArray(a)&&
            ['restored','assumed_state'].every(key=>!(key in a)||Object.hasOwn(a,key)&&a[key]===false)&&
            typeof sample.state==='string'&&Object.hasOwn(labels,sample.state))text=labels[sample.state];
        }else if(allowReported&&id.startsWith('automation.')&&['on','off'].includes(sample.state)){
          const count=brainReportedAutomationCount(states,id);
          text=(sample.state==='on'?'Ein':'Aus')+(count>0?' · Regel läuft gemeldet · '+count+(count===1?' Durchlauf':' Durchläufe'):'');
        }else if(['on','off','idle','active','paused','playing','heat','cool'].includes(sample.state))
          text=({on:'Ein',off:'Aus',idle:'Inaktiv',active:'Aktiv',paused:'Pausiert',playing:'Wiedergabe',heat:'Heizen',cool:'Kühlen'})[sample.state];
      }
      if(value.textContent!==text)value.textContent=text;
    }
  }
  function syncEmbeddedZoneReturn(jump,anchor){
    const ordinary=anchor&&embeddedZoneControlTarget?.(anchor);
    const shared=!ordinary&&anchor&&embeddedZoneControlTarget?.(anchor,'shared-originals');
    jump.hidden=!ordinary&&!shared;jump.dataset.psEmbeddedZoneReturn=shared?'shared':'ordinary';
    jump.textContent=shared?'Zu gemeinsam genutzten Originalen':'Zur Zonensteuerung';
  }
  function drawLevel(focus,deferCameraPreview=false){
    checkGateways();
    if(denseWithdrawn)return;
    if(directDeviceSelectionRetired()||(denseProjection||scopedStandaloneInventory.size)&&!denseScopeCurrent(denseProjection)){withdrawDenseCoverage();return;}
    focusedStep=null;stepFocusButtons.clear();
    reset();list.dataset.scope='detail';
    title.textContent=selected?'Regelkarte: '+selected.name:selectedDevice?'Gerätekarte: '+selectedDevice.name:'Zonenkarte: '+zone.label;
    status.textContent='Habituszonen aus Home Assistant';
    if(!embedded)crumb(false,'Gesamtübersicht',()=>showOverview(true));
    crumb(!selected&&!selectedDevice,zone.label,selectedDevice?returnToDeviceZone:returnToRuleZone,zone.key);
    if(selectedDevice){
      crumb(true,selectedDevice.name,()=>{});
      mountDeviceReadings(controls,selectedDevice,8);
      mountDeviceEnergyReadings(controls,selectedDevice);
      if(/^[0-9a-f]{32}$/.test(selectedDevice.id)){
        const gateway=gatewayLabels.get(selectedDevice);
        gatewayNote=elem('p','brain-timer-note',gateway?'Verbindung laut Home Assistant über '+gateway+'.':unknownGateway);
        controls.append(gatewayNote);
      }
      for(const row of scopedCovers.filter(item=>selectedDevice.entities.includes(item.entity))){
        const report=elem('div','brain-cover-report');report.dataset.brainCover=row.entity;
        const value=elem('strong','','Nicht verfügbar');report.append(elem('span','',row.name+' · '),value);
        if(canOpenOriginalEntity?.(row.entity)!==true)report.append(elem('small','','Nur Zustandsanzeige'));
        controls.append(report);deviceStateRows.set(row.entity,value);
      }
      const mediaKeys=selectedDevice.entities.filter(id=>scopedPlayers.includes(id)).slice(0,4);
      showDeepMediaSiblings(controls,mediaKeys);
      for(const key of mediaKeys)showDeepMedia(controls,key);
      // The direct stock device choices are explicit, bounded by the
      // already admitted camera roster. Legacy preview limits stay the same.
      const cameraLimit=!embedded&&inlineEntityDetailsMode==='stock-direct'&&!cameraAdapter?16:4;
      for(const key of selectedDevice.entities.filter(id=>scopedCameras.includes(id)).slice(0,cameraLimit)){
        if(cameraOriginalNotice&&onOriginalEntity)
          {const detail=elem('div','brain-camera-original');controls.append(detail);
            originalButton(detail,key,'Kamera in Home Assistant öffnen');}
        else showDeepCamera(controls,key,deferCameraPreview===true);
      }

      const switchable=brainDeviceControlRows(selectedDevice,lights).slice(0,8);
      const availableControls=switchable.map(row=>({row,control:createDeviceControl?.(zone.key,row)})).filter(item=>item.control);
      // State presentation uses the already scoped members, not action admission.
      const reportRows=switchable;
      if(reportRows.length){
        const reports=elem('ul','brain-device-state-reports');
        reports.setAttribute('aria-label','Von Home Assistant gemeldeter Gerätezustand');
        reports.setAttribute('aria-live','polite');
        for(const row of reportRows){
          const item=elem('li',''), value=elem('strong','','Nicht verfügbar');
          item.append(elem('span','',row.name+' · '),value);reports.append(item);
          deviceStateRows.set(row.entity,value);
        }
        const summary=elem('div','brain-device-state-summary');
        summary.append(elem('small','','Aktueller Zustandsbericht von Home Assistant'),reports);
        mapActions.append(summary);
      }
      const actions=elem('div','ps-action-grid');
      for(const {control} of availableControls)actions.append(control);
      if(actions.childElementCount){
        const section=elem('section','brain-device-controls');
        section.setAttribute('aria-label','Gerätesteuerung im Brain');
        const controlHeading=elem('h3','','Gerätesteuerung im Brain');controlHeading.tabIndex=-1;
        section.append(controlHeading,actions);controls.append(section);
        button(mapActions,'Zur Gerätesteuerung',()=>{
          if(!controlHeading.isConnected)return;
          controlHeading.focus({preventScroll:true});controlHeading.scrollIntoView({block:'nearest'});
        });
      }
    }
    if(selected){
      crumb(true,selected.name,()=>{});appendConfiguredConditions(selected);
      if(ruleOperationText){const note=elem('p','brain-timer-note');note.dataset.brainRuleOperation='';note.hidden=true;controls.prepend(note);refreshRuleOperation();}
      if(selected.configured_next_time){
        const note=elem('p','brain-timer-note');note.dataset.brainConfiguredNextTime='';note.hidden=true;
        controls.prepend(note);updateConfiguredNextTime();
        if(configuredTimeSnapshotText){
          const snapshot=elem('p','brain-timer-note');snapshot.dataset.brainConfiguredTimeSnapshot='';snapshot.hidden=true;
          controls.prepend(snapshot);refreshConfiguredTimeSnapshot();
        }
      }
      if(!embedded&&mountRuleComparison){
        const binding=brainRuleDetailBinding(selected,inlineRuleParameters);
        if(binding){
          const slot=elem('section','brain-active-timers brain-inline-rule-comparison');
          slot.setAttribute('aria-label','Nachlaufvergleich im Brain');
          const heading=elem('h3','','Nachlaufvergleich im Brain');
          const original=elem('p','brain-timer-note','Original-Helfer: '+binding.name+' ('+binding.helper+')');
          slot.append(heading,original,elem('p','brain-timer-note','Vergleicht ausschließlich vorhandene Aufzeichnungen. Änderungen am Helfer bleiben im Automationseditor.'));
          controls.append(slot);
          ruleComparison=mountRuleComparison(zone.key,binding,slot)??null;
        }
      }
      if(!embedded){
        const configured=button(mapActions,'Auslöser, Bedingungen und Ziele',()=>showConditionPanel({showTargets:true,origin:configured}));
        configured.dataset.brainRuleConfig='';
        button(mapActions,'Gesamte Regel einpassen',()=>{scene?.frameScope(true);focusMapOrList(true);});
        mapActions.append(ruleReceiptNote);
      }
    }
    indexTitle.textContent=selected?'Regelschritte und Ziele als Liste':selectedDevice?'Entitäten und Regeln als Liste':'Sensoren und Regeln als Liste';
    instructions.textContent=selected?'Auslöser, konfigurierte Bedingungen, Regelschritte und Geräteziele dieser Automation. Ein belegter Regelweg bestätigt keine Gerätewirkung.':
      'Tippe für Details oder zoome auf ein Gerät oder eine Automation, um ihre Verbindungen zu sehen.';
    if(!embedded){
      // The previous detail can remain mounted while the next selected read is pending.
      const anchor=zone.key;
      const operate=button(controls,'Zone bedienen',()=>{
        if(!operate.isConnected||!controls.contains(operate)||zone?.key!==anchor)return;
        try{if(selectionScopeCurrent?.(anchor)!==true)return;}catch{return;}
        onSelect(anchor);
      });
    }else if(typeof embeddedZoneControlTarget==='function'){
      const anchor=zone.key;
      const jump=button(controls,'Zur Zonensteuerung',()=>{
        if(!jump.isConnected||jump.hidden||zone?.key!==anchor)return;
        const heading=embeddedZoneControlTarget(anchor,jump.dataset.psEmbeddedZoneReturn==='shared'?'shared-originals':null);
        if(!heading?.isConnected||!heading.getClientRects().length){syncEmbeddedZoneReturn(jump,anchor);return;}
        heading.tabIndex=-1;heading.focus({preventScroll:true});
        heading.scrollIntoView({block:'start',inline:'nearest'});
      });
      jump.dataset.psEmbeddedZoneControl='';
      syncEmbeddedZoneReturn(jump,anchor);
    }
    if(!embedded&&!selected&&!selectedDevice&&typeof onOpenMotionRoutes==='function'){
      const anchor=zone.key;
      const routes=button(mapActions,'Übergabe / Wegkarte prüfen',()=>{
        if(routes.isConnected&&current())onOpenMotionRoutes(anchor,routes,current);
      });
      routes.dataset.psBrainMotionAnchor=anchor;
      const current=()=>zone?.key===anchor&&!selected&&!selectedDevice&&!selectedSensor;
      routes.setAttribute('aria-description','Historische Sensorfolgen dieser Zone prüfen. Keine aktive Übergabe.');
    }
    if(!embedded&&selected&&onRuleParameter){
      // Use the exact same scoped binding as the individual step links.
      const options=[];
      for(const path of new Set((selected.steps??[]).map(step=>step.path))){
        const row=exactAfterrun(path);
        if(row)options.push({row,path});
      }
      if(options.length===1){
        const {row,path}=options[0],anchor=zone.key,rule=selected;
        const shortcut=button(mapActions,'Zum Nachlaufregler · '+row.minutes+' Min.',()=>
          openAfterrunShortcut(anchor,rule,row,path,shortcut));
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
        const device=elem('details','brain-scoped-device');device.dataset.brainSearchDevice=row.id;
        const summary=elem('summary','',row.name);
        device.append(summary);
        mountDeviceReadings(summary,row,3);
        mountDeviceEnergyReadings(summary,row);
        const zoom=(fromList=false)=>{
          if(deviceListFocus)finishDeviceListFocus(deviceListFocus.row===row);
          clearSceneSearchCard();selectedDevice=row;deviceOpenedFromList=fromList;drawLevel(true);};
        // Only a current admitted registry device may be drilled by plain
        // wheel. Standalone/legacy cards, dense groups and camera-bearing
        // devices remain deliberate existing click/keyboard/pinch choices.
        const wheelZone=zone,wheelDevice=row.id,wheelMembers=row.entities.join(',');
        const wheelCurrent=()=>{
          try{return !embedded&&!denseWithdrawn&&hitAuthorized()&&denseScopeCurrent()&&
            zone===wheelZone&&!selected&&!selectedDevice&&!selectedSensor&&
            cameraScope==='zone:'+wheelZone.key&&view.dataset.brainLevel==='zone'&&
            !stage.hasAttribute('data-brain-coverage-map')&&inventoryCoverage.deviceScopeIncomplete===false&&
            row.id===wheelDevice&&typeof row.id==='string'&&/^[0-9a-f]{32}$/.test(row.id)&&
            scopedDevices.includes(row)&&scopedDevices.filter(item=>item.id===row.id).length===1&&
            row.entities.length>0&&row.reportedEntityTotal===row.entities.length&&row.entities.join(',')===wheelMembers&&
            row.entities.every(id=>scopedConcrete.has(id)&&!id.startsWith('camera.')&&!scopedCameras.includes(id));}
          catch{return false;}
        };
        const open=()=>{devices.open=device.open=true;summary.focus({preventScroll:true});summary.scrollIntoView({block:'nearest'});};
        deviceNodes.push({key:'device:'+row.id,kind:'device',label:row.name,zoom,open,wheelCurrent,
          focusList:origin=>focusDeviceList(origin,row,devices,device,summary,deviceSummary,entry),
          deviceEntity:row.entities.length===1?row.entities[0]:null});
        const entry=button(device,'Gerät im Brain öffnen',()=>zoom(true));
        entry.onclick=event=>{if(!view.isConnected)return;zoom(true);
          if(event.isTrusted&&!row.entities.some(id=>scopedCameras.includes(id)))focusDeepArrival(null,row);};
        deviceReturns.set(row.id,()=>{devices.open=device.open=true;entry.focus();});
        const entries=elem('ul','');
        for(const entity of row.entities){
          const item=elem('li','');
          const label=memberName?.(entity)||entity;
          if(entity.startsWith('cover.')){
            if(!embedded&&inlineEntityDetailsMode==='stock-direct'||embedded&&inlineEntityDetailsMode==='stock-direct-mini'){
              if(psStockCoverDetails(entity,inlineEntityDetailsMode,embedded,scopedConcrete,canEntityDetails))originalButton(item,entity,label,label);
              else item.textContent=label;
            }else{
              const cover=scopedCovers.find(row=>row.entity===entity);
              item.textContent=label+' · ';const value=elem('span','','Nicht verfügbar');item.append(value);
              if(cover){deviceStateRows.set(entity,value);if(canOpenOriginalEntity?.(entity)===true)originalButton(item,entity,'Originalentität öffnen',label);}
            }
          }else if(onOriginalEntity)originalButton(item,entity,label,label);
          else item.textContent=label;
          entries.append(item);
        }
        device.append(entries);devices.append(device);
      }
      controls.append(devices);
    }
    // Only the existing scoped rule→target→zone projection is admissible.
    // Group configured outgoing relations locally; never turn them into a
    // reciprocal, current execution, historical or manual connection.
    const related=new Map();
    for(const rule of selected?[selected]:rules){
      if(!/^automation\.[a-z0-9_]+$/.test(rule.entity))continue;
      for(const entity of rule.targets??[]){
        if(typeof entity!=='string'||!/^([a-z0-9_]+)\.[a-z0-9_]+$/.test(entity))continue;
        const targetZone=destination(rule,entity);
        if(!targetZone)continue;
        let group=related.get(targetZone.key);
        if(!group){group={zone:targetZone,pairs:new Map()};related.set(targetZone.key,group);}
        group.pairs.set(JSON.stringify([rule.entity,entity]),{rule,entity});
      }
    }
    if(related.size){
      const cross=elem('section','brain-related-zones');
      cross.setAttribute('aria-label','Konfigurierte Zielzonen');
      cross.append(elem('h3','','Andere Zielzonen'),elem('p','','Ausgehende, konfigurierte Regelziele dieser '+
        (selected?'Regel.':'Zone.')+' Keine Aussage über Rückrichtung, Laufspur oder Geräteaktion.'));
      const sourceZone=zone,sourceSelected=selected,sourceRules=rules;
      const current=()=>{try{return cross.isConnected&&view.isConnected&&zone===sourceZone&&selected===sourceSelected&&rules===sourceRules&&
        selectionScopeCurrent?.(sourceZone.key)===true;}catch{return false;}};
      const ordered=[...related.values()].sort((a,b)=>a.zone.label.localeCompare(b.zone.label,'de')||a.zone.key.localeCompare(b.zone.key));
      const groupBody=elem('div','brain-target-groups'),groupNav=elem('nav','brain-target-group-nav');groupNav.setAttribute('aria-label','Zielzonen blättern');
      const groupPosition=elem('span','');groupPosition.dataset.brainTargetZonePosition='';groupPosition.setAttribute('role','status');
      const groupLimit=12;let groupOffset=0,firstGroupSummary=null;
      const renderGroups=()=>{
        if(!current())return;groupBody.replaceChildren();firstGroupSummary=null;
        for(const group of ordered.slice(groupOffset,groupOffset+groupLimit)){
          const {zone:targetZone,pairs}=group;
          const rows=[...pairs.values()].sort((a,b)=>a.rule.name.localeCompare(b.rule.name,'de')||
            a.rule.entity.localeCompare(b.rule.entity)||a.entity.localeCompare(b.entity));
          const disclosure=elem('details','brain-target-group'),summary=elem('summary','',targetZone.label+' · '+rows.length+
            (rows.length===1?' Regelziel':' Regelziele'));
          disclosure.dataset.brainTargetZone=targetZone.key;
          disclosure.append(summary);groupBody.append(disclosure);firstGroupSummary??=summary;
          const groupCurrent=()=>current()&&disclosure.isConnected;
          const body=elem('div','brain-target-group-body');disclosure.append(body);
          const list=elem('ul','brain-target-group-rows'),position=elem('p','brain-target-group-position');
          const nav=elem('div','brain-target-group-nav');
          const pageSize=16;let offset=0,rendered=false;
          const render=()=>{
            if(!groupCurrent())return;list.replaceChildren();
            for(const {rule,entity} of rows.slice(offset,offset+pageSize)){
              const item=elem('li','brain-target-group-pair');
              item.dataset.brainTargetRule=rule.entity;item.dataset.brainTargetEntity=entity;
              const name=memberName?.(entity)||entity;
              item.append(elem('strong','',rule.name),elem('small','',rule.entity),
                elem('span','','→ '+name),...(name!==entity?[elem('small','',entity)]:[]));
              list.append(item);
            }
            position.textContent=(offset+1)+'–'+Math.min(rows.length,offset+pageSize)+' von '+rows.length+' konfigurierten Regelzielen';
            previous.disabled=offset===0;next.disabled=offset+pageSize>=rows.length;
          };
          const previous=button(nav,'Vorige Regelziele',()=>{if(groupCurrent()&&offset>0){offset=Math.max(0,offset-pageSize);render();if(previous.disabled)summary.focus({preventScroll:true});}}),
            next=button(nav,'Weitere Regelziele',()=>{if(groupCurrent()&&offset+pageSize<rows.length){offset+=pageSize;render();if(next.disabled)summary.focus({preventScroll:true});}});
          nav.hidden=rows.length<=pageSize;
          disclosure.addEventListener('toggle',()=>{
            if(groupCurrent()&&disclosure.open&&!rendered){rendered=true;
              const jump=button(body,'Zielzone '+targetZone.label+' öffnen',()=>{
                if(!groupCurrent()||!jump.isConnected)return;
                if(rows.some(({rule,entity})=>(sourceSelected?rule===sourceSelected:sourceRules.includes(rule))&&
                  rule.targets?.includes(entity)&&destination(rule,entity)===targetZone))onDrill(targetZone.key);
              });
              body.append(position,list,nav);render();
            }
          });
        }
        groupPosition.textContent=(groupOffset+1)+'–'+Math.min(ordered.length,groupOffset+groupLimit)+' von '+ordered.length+' Zielzonen';
        groupPrevious.disabled=groupOffset===0;groupNext.disabled=groupOffset+groupLimit>=ordered.length;
      };
      const groupPrevious=button(groupNav,'Vorige Zielzonen',()=>{if(current()&&groupPrevious.isConnected&&groupOffset>0){groupOffset=Math.max(0,groupOffset-groupLimit);renderGroups();if(groupPrevious.disabled)firstGroupSummary?.focus({preventScroll:true});}});
      groupNav.append(groupPosition);
      const groupNext=button(groupNav,'Weitere Zielzonen',()=>{if(current()&&groupNext.isConnected&&groupOffset+groupLimit<ordered.length){groupOffset+=groupLimit;renderGroups();if(groupNext.disabled)firstGroupSummary?.focus({preventScroll:true});}});
      groupNav.hidden=ordered.length<=groupLimit;cross.append(groupBody,groupNav);controls.append(cross);renderGroups();
    }
    const fullZone=!embedded&&!selected&&!selectedDevice?completeZoneGraph(deviceNodes):null;
    if(!selected&&!selectedDevice&&!selectedSensor&&!fullZone&&denseReady&&inventoryCoverage.denseScopeWatched!==false&&denseScopeCurrent()){
      denseReady=false;denseProjection=brainDenseCoverageProjection({anchor:zone.key,entities:inventoryIds(),rules,coverage:inventoryCoverage});
    }
    const denseAvailable=!selected&&!selectedDevice&&!selectedSensor&&!fullZone&&denseScopeCurrent(denseProjection)&&!!denseProjection?.knownEntityCount;
    const denseBuilt=denseAvailable&&denseMode?denseMap(denseProjection,denseMode):null;
    const whole=!!fullZone&&!preferCompactZoneMap;
    if(denseBuilt){
      stage.dataset.brainCoverageMap=denseBuilt.coveragePage?'page':'groups';stage.setAttribute('data-brain-complete-map','');
      mountDenseControls(denseProjection,denseMode,denseBuilt.coveragePage);
    }
    if(fullZone){
      stage.toggleAttribute('data-brain-complete-map',whole);
      const switchMap=button(mapActions,whole?'Kompakten Ausschnitt anzeigen':'Alle zugeordneten Kartenpunkte anzeigen',()=>{
        preferCompactZoneMap=whole;drawLevel(false);mapActions.querySelector('[data-brain-map-density-toggle]')?.focus({preventScroll:true});
      });switchMap.dataset.brainMapDensityToggle='';
    }else if(denseAvailable){
      const projection=denseProjection,mode=denseMode;
      const switchMap=button(mapActions,denseBuilt?'Kompakten Ausschnitt anzeigen':'Alle geladenen Entitäten anzeigen',()=>{
        if(switchMap.isConnected&&changeDenseMode(projection,mode,denseBuilt?null:{group:null,page:0,relationPage:0},false))
          mapActions.querySelector('[data-brain-map-density-toggle]')?.focus({preventScroll:true});
      });switchMap.dataset.brainMapDensityToggle='';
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
    }else if(!selectedDevice&&!whole&&!denseBuilt){
      mountPager('rules','Automationen',rules.length,4,page,
        ['Vorige Automationen','Weitere Automationen'],next=>{page=next;});
      mountPager('sensors','Sensoren',sensors.length,6,sensorPage,
        ['Vorige Sensoren','Weitere Sensoren'],next=>{sensorPage=next;});
      mountPager('lights','Zugeordnete Leuchten und Schalter',lights.length,4,lightPage,
        ['Vorige Geräte','Weitere Geräte'],next=>{lightPage=next;});
    }
    if(!selected&&!selectedDevice)focusInventorySearch=mountCompleteInventory(whole,denseBuilt?denseProjection:null)??null;
    if(!selected&&!selectedDevice&&!selectedSensor&&passiveTimerSnapshot)mountPassiveTimers();
    if(!embedded&&!selected&&!selectedDevice&&!denseBuilt){
      const note=whole?fullZone.nodes.length+' Kartenpunkte · '+(inventoryCoverage.topologyUnavailable?
        'Regelstruktur nicht verfügbar; konfigurierte Beziehungen nicht bestimmbar.':
        fullZone.links.length+' konfigurierte Beziehungen innerhalb dieser Zone. Beziehungen zu anderen Zonen und vollständige Bedingungen sind in den Regelkarten erreichbar. Konfiguration allein belegt keine Ausführung.'):
        'Begrenzter Kartenausschnitt. Alle bestätigten Namen bleiben im Entitätenindex sichtbar.';
      mapActions.append(elem('p','brain-map-rule-note',note));
    }
    if(!rules.length&&!denseBuilt)instructions.textContent=inventoryCoverage.topologyUnavailable?'Regelstruktur nicht verfügbar. Lesbare Entitäten bleiben sichtbar.':'Keine bestätigte Automationszuordnung. Zugeordnete Sensoren bleiben sichtbar.';
    const ownedIds=new Set(selectedDevice?.entities??[]);
    const relations=selectedDevice?brainDeviceRuleRelations(rules,ownedIds):null;
    if(relations){
      const device=selectedDevice,anchor=zone.key,section=elem('section','brain-active-timers brain-device-rule-index');
      const incomplete=inventoryCoverage.topologyUnavailable||rules.some(rule=>rule.incomplete===true||rule.conditions_incomplete===true);
      section.append(elem('h3','',incomplete?'Zugeordnete Automationen · '+relations.length+' bestätigt · Gesamtumfang unbekannt':'Zugeordnete Automationen · '+relations.length),
        elem('p','brain-timer-note',inventoryCoverage.topologyUnavailable?'Regelstruktur nicht verfügbar; vollständige Beziehungen nicht bestimmbar.':
          'Konfigurierte Beziehungen, kein Nachweis einer Ausführung. Die Karte zeigt einen begrenzten räumlichen Ausschnitt (höchstens acht Automationen); alle bestätigten Regelzuordnungen sind hier direkt erreichbar.'+(incomplete?' Nicht alle Beziehungen sind aufgelöst.':'')));
      const entries=elem('ul','brain-condition-list');
      for(const row of relations){
        const li=elem('li',''),link=button(li,row.rule.name||row.rule.entity,()=>{
          if(link.isConnected&&selectedDevice===device&&zone?.key===anchor&&rules.includes(row.rule))showRule(row.rule);
        });
        link.dataset.brainDeviceRule=row.rule.entity;
        const roles=[['Auslöser',row.sources],['Bedingung',row.conditions],['Bedingungsgrenzwert',row.thresholds],['Ziel',row.targets]]
          .filter(([,ids])=>ids.length).map(([label,ids])=>label+': '+ids.map(id=>scopedNames.get(id)||memberName(id)).join(', '));
        li.append(elem('span','',' · '+roles.join(' · ')));entries.append(li);
      }
      section.append(entries);controls.append(section);
    }
    const relevant=relations?.map(row=>row.rule);
    let built=denseBuilt??(whole?fullZone:graph(selected?[selected]:relevant??rules.slice(page*4,page*4+4),!!selected,
      selected?[]:sensors.slice(sensorPage*6,sensorPage*6+6),selected?[]:lights.slice(lightPage*4,lightPage*4+4),deviceNodes,selectedDevice?ownedIds:null));
    if(selectedDevice){
      instructions.textContent='Entitäten dieses Geräts und ihre direkten Regelverbindungen. Nur markierte Pfade wurden beobachtet.';
      const nodes=built.nodes;
      for(const entity of selectedDevice.entities.slice(0,32)){
        if(!nodes.some(node=>node.key===entity))nodes.push({key:entity,
          label:memberName?.(entity)||entity,kind:/^(sensor|binary_sensor)\./.test(entity)?'input':'output'});
      }
    }
    if(!selected&&!selectedDevice&&!whole&&!denseBuilt){
      const ids=new Set(built.nodes.map(node=>node.key));
      for(const key of scopedPlayers.slice(0,8)){
        if(!ids.has(key))built.nodes.push({key,kind:'output',label:memberName(key)});
      }
    }
    if(manual?.targets.size&&!selected&&!denseBuilt){
      if(!built.nodes.some(node=>node.key===manual.helper))built.nodes.push({
        key:manual.helper,label:'Manueller Modus',kind:'input'
      });
      manualStatus.hidden=true;
      controls.append(manualStatus);
    }
    const omitted=Object.entries({input:'Eingänge',condition:'Bedingungen',rule:'Automationen',branch:'Regelschritte',helper:'Helfer',output:'Ziele',device:'Geräte'})
      .filter(([kind])=>built.omitted[kind]>0).map(([kind,label])=>label+': '+built.omitted[kind]);
    if(omitted.length){
      densityNote.textContent='Ausschnitt: In dieser Ansicht zusätzlich vorhanden, aber nicht eingezeichnet. '+omitted.join(' · ')+'.';
      densityNote.hidden=false;
    }
    let manualAccess=null;
    if(manual?.targets.size&&built.nodes.some(node=>node.key===manual.helper)){
      const slot=elem('div','brain-manual-helper-slot'),message=elem('p','brain-manual-helper-status');message.setAttribute('role','status');
      message.textContent=manual.projection.control&&onManualMode?'Nur vorhandenen Helfer öffnen.':'Nur Zustandsanzeige.';
      controls.append(message,slot);manualAccess={slot,message};
    }
    links=built.links;configurationLinks=built.configurationLinks;traceTargets=built.traceTargets;timerKeys=built.timerKeys;currentNodes=built.nodes.map(node=>{
      if(manual&&node.key===manual.helper){
        const mapping=manual,access=manualAccess,anchor=zone?.key;
        return {...node,label:'Manueller Modus',original:false,open:access&&mapping.projection.control&&onManualMode?origin=>
          onManualMode(anchor,mapping.projection,origin,access.slot,access.message,()=>manual===mapping&&zone?.key===anchor&&view.isConnected):null};
      }
      const owned=node.kind==='input'&&sensors.find(item=>item.entity===node.key);
      const mini=embedded&&inlineEntityDetailsMode==='stock-direct-mini';
      // Mini cameras navigate to the already mounted Zone card only.
      const camera=mini&&node.kind==='output'&&/^camera\.[a-z0-9_]{1,192}$/.test(node.key)&&
        scopedConcrete.has(node.key)&&typeof canFocusMiniCamera==='function'&&canFocusMiniCamera(node.key)===true;
      const control=mini&&node.kind==='output'&&
        (/^(?:light|switch)\.[a-z0-9_]+$/.test(node.key)||camera)&&scopedConcrete.has(node.key);
      if(mini&&(control||owned&&typeof onSensorDetail!=='function')){
        // Mini only navigates. The mounted zone card owns all actions and history.
        if(typeof onSelect!=='function'||typeof selectionScopeCurrent!=='function')return {...node,original:false,open:null};
        const anchor=zone.key,misplaced=new WeakSet(),card={...node,original:false,
          cardAction:camera?'Kamerakarte öffnen':control?'Gerätekarte öffnen':'Sensorkarte öffnen',open:(origin,event,inSlot)=>{
          if(event?.type!=='click'||event.currentTarget!==origin||!(event.isTrusted===true||chosenHitMarker===origin))return;
          const mounted=()=>{
            if(event.currentTarget!==origin||misplaced.has(origin))return false;
            if(!origin.isConnected||!view.contains(origin)||typeof inSlot!=='function'||inSlot()!==true){
              misplaced.add(origin);return false;
            }
            return zone?.key===anchor&&currentNodes.includes(card);
          };
          // Only the registered pin/list slot from this draw can focus the
          // existing card. Observed displacement spends that exact opener.
          if(mounted()&&selectionScopeCurrent(anchor)===true&&mounted()){
            if(control)onSelect(anchor,node.key,mounted);
            else onSelect(anchor,owned.entity);
          }
        }};
        return card;
      }
      const helper=/^(input_boolean|input_number)\.[a-z0-9_]{1,128}$/.test(node.key);
      const original=!!onOriginalEntity&&scopedConcrete.has(node.key)&&
        (helper?!embedded&&!selected&&!node.binding&&(canEntityDetails?.(node.key)===true||canOpenOriginalEntity?.(node.key)===true):
          !['rule','branch','device','condition','helper'].includes(node.kind)&&(!node.key.startsWith('cover.')||canOpenOriginalEntity?.(node.key)===true||
            psStockCoverDetails(node.key,inlineEntityDetailsMode,embedded,scopedConcrete,canEntityDetails)))&&
        (!selectedDevice||ownedIds.has(node.key))&&(!node.coveragePage||
          canEntityDetails?.(node.key)===true||canOpenOriginalEntity?.(node.key)===true||
          !!cameraAdapter&&scopedCameras.includes(node.key));
      return {...node,original,...(owned?{quick:owned,open:()=>showSensor(owned)}:{})};
    });
    const deviceOriginal=!embedded&&selectedDevice?.entities.length===1?
      currentNodes.find(node=>node.key===selectedDevice.entities[0]&&node.original&&!node.key.startsWith('camera.')):null;
    if(deviceOriginal){
      const target=originalButton(mapActions,deviceOriginal.key,'Original in Home Assistant öffnen',
        memberName?.(deviceOriginal.key)||deviceOriginal.label);
      target.classList.add('brain-device-original');
    }else if(!embedded&&selectedDevice?.entities.length>1){
      // Count the existing enabled Original actions, not local PilotSuite
      // details or camera previews. Stock-only details are the actual Original.
      const count=new Set(currentNodes.filter(node=>node.original&&
        !(cameraAdapter&&scopedCameras.includes(node.key))&&
        (canOpenOriginalEntity?.(node.key)!==false||
          stockOriginalOnly&&canEntityDetails?.(node.key)===true)).map(node=>node.key)).size;
      if(count>0)button(mapActions,count===1?'1 Originalentität anzeigen':count+' Originalentitäten anzeigen',()=>{
        if(!indexTitle.isConnected||index.hidden)return;
        index.open=true;indexTitle.focus({preventScroll:true});indexTitle.scrollIntoView({block:'nearest'});
      });
    }
    if(!embedded&&!mapFailed&&!denseBuilt)instructions.textContent+=selected?
      ' Zoom ändert nur den Kartenausschnitt. Über den Zonennamen kommst du zurück zur Zone.':
      ' Trackpad: Beim Aufziehen an einem fokussierten Zonen- oder Gerätepunkt geht es eine Ebene tiefer; beim Zuziehen zurück.';
    if(selected?.incomplete||selected?.conditions_incomplete)instructions.textContent+=' Dynamische, komplexe oder nicht lesbare Teile bleiben offen.';
    if(selected&&!embedded){
      const graphNote=links.length?'Benannte Karte der bestätigten Konfiguration. Gepunktete Beziehungen zu Bedingungen und Helfern sind keine bestätigte Ausführung.':
        'Für diese Regel sind keine konkreten Kartenverbindungen verfügbar. Konfiguration und vorhandene Helfer bleiben unten erreichbar.';
      mapActions.append(elem('p','brain-map-rule-note',graphNote));
    }
    if(currentNodes.length){
      for(const [ordinal,node] of currentNodes.entries()){
        const pin=marker(node,ordinal);
        const li=elem('li','');li.dataset.brainNodeEntity=node.key;
        const text=node.coverageGroup?'Gruppe · '+node.label:(ordinal+1)+' · '+({input:'Eingang',condition:'Bedingung',rule:'Automation',branch:'Zweig',helper:node.configuredReference===true?'Konfiguriert':'Original-Helfer',output:'Ziel',device:'Gerät'}[node.kind])+' · '+node.label;
        if(node.coverageGroup){
          pin.dataset.brainCoverageGroup=node.coverageGroup.key;pin.setAttribute('aria-label',node.label+' · Gruppe öffnen');
          const caption=elem('span','brain-coverage-caption');caption.setAttribute('aria-hidden','true');
          caption.append(elem('span','',node.coverageGroup.label),elem('strong','',node.coverageGroup.count+' Entitäten'));pin.append(caption);
        }else if(whole||denseBuilt||selected&&(!embedded||node.kind==='helper')){
          const caption=elem('span','brain-rule-node-caption');caption.setAttribute('aria-hidden','true');
          if(node.kind==='rule')caption.append(elem('span','brain-rule-node-caption-label',node.pathLabel||node.label));
          else caption.textContent=node.pathLabel||node.label;
          pin.append(caption);if(node.pathLabel)pin.title=node.label+' · '+node.pathLabel;
        }
        if(node.coveragePage){
          pin.dataset.brainCoverageRole=node.coveragePrimary?'primary':'context';
          pin.setAttribute('aria-description',(node.coveragePrimary?'Entität dieser Gruppe':'Verknüpfte Entität')+' · '+node.key);
          li.dataset.brainCoverageRole=pin.dataset.brainCoverageRole;
        }
        if(node.original){
          if(node===deviceOriginal)li.append(elem('span','',text));
          else originalButton(li,node.key,text,text);
          if(node.quick){
            const launch=button(li,'Verlauf',()=>showSensor(node.quick,true));
            launch.dataset.brainSensorHistoryLaunch=node.key;
            if(typeof prepareSensorHistory==='function')launch.onclick=event=>launchSensorHistory(node.quick,launch,event);
            launch.setAttribute('aria-label','Verlauf: '+node.label);
          }
        }else if(node.kind==='rule'&&node.open&&!selected&&!selectedDevice&&!embedded){
          const open=button(li,text,()=>{
            ruleListReturn={anchor:zone.key,rule:node.key};
            node.open();
          });
          open.onclick=event=>{if(!view.isConnected)return;
            const anchor=zone.key,rule=rules.find(row=>row.entity===node.key);
            ruleListReturn={anchor,rule:node.key};node.open();
            if(event.isTrusted&&rule)focusDeepArrival(rule);
          };
          open.dataset.brainConfiguredRule=node.key;
        }else if(node.open){
          const entry=button(li,text,()=>node.quick?showSensor(node.quick,true):node.open(entry));
          if(node.targetZone&&!embedded&&!node.quick)entry.onclick=event=>{
            if(view.isConnected)node.open(entry,event.isTrusted);
          };
          if(node.cardAction){entry.textContent=text+' · '+node.cardAction;entry.onclick=event=>node.open(entry,event,()=>entry.parentNode===li&&li.parentNode===list&&list.parentNode===index&&index.parentNode===view);}
          if(node.quick){entry.dataset.brainSensorHistoryLaunch=node.key;
            if(typeof prepareSensorHistory==='function')entry.onclick=event=>launchSensorHistory(node.quick,entry,event);
          }
          if(node.binding)entry.dataset.brainHelperEntry=node.key;
        }else li.textContent=text;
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
        // Register actual State for admitted device inputs as well as the
        // existing output presentation. Edges and node role stay unchanged.
        if(node.kind==='output'&&/^(?:light|switch)\.[a-z0-9_]+$/.test(node.key)||
           node.kind==='input'&&/^(?:light|switch)\.[a-z0-9_]+$/.test(node.key)&&scopedConcrete.has(node.key)){
          const dimmable=node.key.startsWith('light.');
          if(dimmable)pin.classList.add('brain-light-pin');
          const badge=elem('span','brain-light-badge');badge.setAttribute('aria-hidden','true');badge.hidden=true;
          pin.append(badge);
          const value=elem('span','brain-light-value');value.hidden=true;
          li.append(value);lightRows.set(node.key,{pin,badge,value,label:node.cardAction?node.label+': '+node.cardAction:node.label,dimmable,inputScoped:node.kind==='input'});
        }
        if(node.original&&node.kind==='input'&&node.key.startsWith('sensor.')){
          const badge=elem('span','brain-sensor-value');badge.hidden=true;
          badge.setAttribute('aria-hidden','true');pin.append(badge);
          numericPins.set(node.key,{pin,badge,label:node.label,expectedUnit:node.quick?.unit});
        }
        if(node.deviceEntity)deviceGlyphPins.set(pin,node.deviceEntity);
        else if(node.original&&/^(climate|vacuum|fan|binary_sensor|cover)\./.test(node.key))deviceGlyphPins.set(pin,node.key);
        if(scopedCameras.includes(node.key))pin.dataset.nodeGlyph='camera';
        if(scopedPlayers.includes(node.key)){
          pin.dataset.nodeGlyph='media';
          const value=elem('span','brain-device-readings');value.hidden=true;li.append(value);
          mediaRows.set(node.key,{pin,value,label:node.label});
        }
        if(node.kind==='branch'){
          li.dataset.brainListStep=node.key;
          if(node.pathLabel)li.append(elem('span','brain-configured-step-label',node.pathLabel));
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
            if(node.pathLabel)toggle.setAttribute('aria-description',node.pathLabel);
            toggle.dataset.brainStepFocus=node.key;
            stepFocusButtons.set(node.key,toggle);
          }
          const path=node.key.slice('branch:'.length);
          const row=exactAfterrun(path);
          if(row){
            const anchor=zone.key,rule=selected;
            const open=button(li,'Nachlauf · '+row.minutes+' Min. im Editor öffnen',()=>
              openAfterrunShortcut(anchor,rule,row,path,open));
            open.dataset.brainHelper=row.entity;
          }

          const note=elem('strong','brain-step-proof');note.hidden=true;
          li.append(note);stepProofLabels.set(node.key,note);
        }
        if(node.coverageCurrent)for(const action of li.querySelectorAll('button')){
          const click=action.onclick;action.onclick=event=>{if(action.isConnected&&li.isConnected&&node.coverageCurrent())click?.(event);};
        }
        list.append(li);
      }
    }
    if(selectedDevice)mountLargeDeviceInventory(selectedDevice);
    tagToggle.hidden=!tagDisplays.length;renderTagVisibility();
    if(!embedded&&(selected||list.querySelector('[data-brain-configured-rule]'))){
      if(!selected)button(mapActions,'Regeln dieser Zone anzeigen',()=>revealRuleList());
      mapActions.append(elem('p','brain-map-rule-note',
        'Grau gestrichelt: konfiguriert. Gedämpft gestrichelt: historische Regelspur. Grün durchgehend: neu bestätigt. Türkis gemustert: belegter, laufender Pfad.'));
    }
    // A rule is a leaf: zoom its graph without discarding the editor selection.
    // The existing zone crumb and editor return control handle navigation.
    const coverageMode=denseBuilt?denseMode:null,projection=denseBuilt?denseProjection:null;
    const goUp=coverageMode?()=>changeDenseMode(projection,coverageMode,coverageMode.group===null?null:{group:null,page:0,relationPage:0}):
      selectedDevice?returnToDeviceZone:selected||embedded?null:()=>showOverview(true);
    const key=coverageMode?'coverage:'+zone.key+'|'+(coverageMode.group===null?'groups':coverageMode.group+'|'+coverageMode.page+'|'+coverageMode.relationPage):
      selected?'rule:'+zone.key+'|'+selected.entity:selectedDevice?'device:'+zone.key+'|'+selectedDevice.id:'zone:'+zone.key;
    setCameraScope(key,false,goUp);
    restoreMiniAnatomy();
    highlight();
    if(latestStates)updateSensors(latestStates);
    refreshSearch();focusMapOrList(focus);
  }
  regions.style.cssText='position:absolute;inset:0;pointer-events:none';
  let css='.brain-figure{position:relative;height:clamp(250px,60vw,430px);background:#101e32;border-radius:1rem;overflow:hidden;touch-action:none;margin:.7rem 0}.brain-drawing{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.brain-panel .brain-region{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;min-width:44px;min-height:44px;margin:0;padding:0;background:transparent;color:transparent;font-size:0;box-shadow:none}.brain-region:after{content:attr(data-brain-marker);position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);border:1px solid #c6e5ff;border-radius:50%;height:22px;width:22px;display:grid;place-items:center;background:#284464;color:white;font-size:.72rem}.brain-cortex{fill:#294361;fill-opacity:.82;stroke:#8daccc;stroke-width:1.55}.brain-cortex-rim{fill:#294361;stroke:#7594b3;stroke-width:.7}.brain-cerebellum{fill:#182b45;stroke:#7897b8}.brain-fold{fill:none;stroke:#7897b8;stroke-opacity:.65}.native-brain-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.25rem;list-style:none;padding:0}.native-brain-list button{font-size:.9rem;padding:.45rem .6rem;margin:0;min-height:44px}';
  css+='.brain-panel .brain-region[data-brain-coverage-group]:after{display:none}.brain-coverage-caption{position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);width:calc(100% - 6px);max-width:116px;box-sizing:border-box;display:grid;place-items:center;gap:.08rem;padding:.18rem .12rem;border:1px solid #c6e5ff;border-radius:.42rem;background:#284464;color:#f5fbff;font-size:.68rem;line-height:1.04;white-space:normal;overflow-wrap:anywhere;pointer-events:none}.brain-coverage-caption strong{font-size:.72rem;white-space:nowrap}.brain-panel .brain-region[data-brain-coverage-role=context]:after{border-style:dashed}';
  css+='.brain-coverage-relations{min-width:0;max-width:100%;flex-basis:100%;margin:.35rem 0;overflow-wrap:anywhere}.brain-coverage-relations>summary{min-height:44px;align-content:center;font-weight:650}.brain-coverage-relation-rows{display:grid;gap:.3rem;margin:.25rem 0;padding-inline-start:1.2rem}.brain-coverage-relation-row{min-width:0;overflow-wrap:anywhere}.brain-coverage-relation-roles{display:block;color:var(--secondary-text-color,#436168);font-size:.85rem}';
  css+='.brain-complete-inventory{min-width:0;max-width:100%;margin:.7rem 0;overflow-wrap:anywhere}.brain-complete-inventory>summary{min-height:44px;align-content:center;font-weight:650}.brain-inventory-counts{font-size:.85rem;color:var(--secondary-text-color,#436168)}.brain-inventory-topics{display:flex;flex-wrap:wrap;gap:.35rem;align-items:center;margin:.45rem 0}.brain-inventory-topics button{min-height:44px;max-width:100%;margin:0;white-space:normal;overflow-wrap:anywhere}.brain-inventory-group h4:focus-visible{outline:2px solid var(--primary-color,#007e87);outline-offset:3px}.brain-inventory-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));align-items:start;gap:.45rem;list-style:none;padding:0}.brain-inventory-entry{min-width:0;max-width:100%;padding:.4rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.5rem}.brain-inventory-entry button{min-height:44px;max-width:100%;margin:0;text-align:start;white-space:normal;overflow-wrap:anywhere}.brain-inventory-identity{display:block;color:var(--secondary-text-color,#436168);font-size:.75rem;line-height:1.35;overflow-wrap:anywhere}.brain-inventory-value{display:block;color:var(--secondary-text-color,#436168);font-variant-numeric:tabular-nums}.brain-inventory-nav{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem}.brain-inventory-nav button{min-height:44px;margin:0}';
  css+='.brain-verified-edge{fill:none;stroke:#77f4a1;stroke-width:3}.brain-verified-history{stroke:#a8c9b5;stroke-width:2.5;stroke-dasharray:6 3}.brain-verified-input{fill:#63b7ff;stroke:#e1f4ff;stroke-width:1.5}.brain-verified-rule{fill:#77f4a1;stroke:#dcffe7;stroke-width:1.5}.brain-verified-live{filter:drop-shadow(0 0 6px #75efaa)}@media(prefers-reduced-motion:no-preference){.brain-verified-live.brain-verified-edge,.brain-verified-live .brain-verified-edge{animation:ps-confirmed-pulse 1.15s ease-out 3}@keyframes ps-confirmed-pulse{0%,100%{opacity:1}50%{opacity:.55}}}';
  css+='.brain-configured-edge{fill:none;stroke:#b1bfdb;stroke-width:1.75;stroke-dasharray:3 2}.brain-configured-rule,.brain-configured-input,.brain-configured-output{fill:#4c6088;stroke:#dbe5ff;stroke-width:1.25}';
  css+='.brain-quick-history:not([hidden]){display:block;position:absolute;z-index:220;inset:auto .4rem .4rem;pointer-events:none;padding:.45rem .7rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.6rem;background:var(--card-background-color,#fff);max-width:28rem}.brain-quick-history[data-pinned]{pointer-events:auto;box-sizing:border-box;max-height:calc(100% - .8rem);overflow:auto;overscroll-behavior:contain;touch-action:pan-y}.brain-quick-history[data-pinned] .brain-quick-history-heading{position:sticky;top:0;z-index:1;background:var(--card-background-color,#fff)}.brain-quick-history p{margin:.25rem 0}.brain-quick-history svg{max-height:8rem}';
  css+='.brain-quick-history[data-quick-peek]:not([data-pinned]){box-sizing:border-box;inset:auto;left:var(--ps-peek-x);top:var(--ps-peek-y);width:var(--ps-peek-width);max-width:none;overflow-wrap:anywhere;visibility:hidden}.brain-quick-history[data-quick-peek=ready]:not([data-pinned]){visibility:visible}';
  css+='.brain-quick-history-heading{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.45rem;min-width:0}.brain-quick-history-heading strong{min-width:0;overflow-wrap:anywhere}.brain-quick-history-actions{display:flex;gap:.25rem;flex-wrap:wrap;min-width:0}.brain-quick-history-entity:not([hidden]),.brain-quick-history-close:not([hidden]),.brain-quick-history-expand:not([hidden]){flex:none;min-height:44px;padding:.3rem .5rem;max-width:100%;margin:0}.brain-quick-history-entity:focus-visible,.brain-quick-history-close:focus-visible,.brain-quick-history-expand:focus-visible{outline:2px solid currentColor;outline-offset:2px}.brain-quick-history[data-pinned][data-expanded]{inset:auto .4rem .4rem;max-width:none}.brain-quick-history[data-pinned][data-expanded] svg{max-height:16rem;width:100%}';
  css+='.brain-quick-history .brain-quick-history-waiting{color:var(--secondary-text-color,#436168);font-size:inherit;font-weight:550;line-height:inherit;overflow-wrap:anywhere}.brain-quick-history .brain-quick-history-waiting:before{content:"";display:inline-block;box-sizing:border-box;width:.42rem;height:.42rem;margin-inline-end:.4rem;border:1px solid currentColor;border-radius:50%;vertical-align:.12em}';
  css+='.brain-figure[data-brain-surface-hover=true]{cursor:pointer}';
  css+='.brain-panel[data-brain-layout=primary]{min-width:0;max-width:100%}.brain-panel[data-brain-layout=primary] .brain-figure{min-height:clamp(320px,68vh,720px);min-height:clamp(320px,68svh,720px);width:100%;box-sizing:border-box}.brain-panel[data-brain-layout=primary] .brain-selection-controls,.brain-panel[data-brain-layout=primary] .brain-selection-detail{min-width:0;max-width:100%;overflow-wrap:anywhere}@media(max-width:600px){.brain-panel[data-brain-layout=primary] .brain-figure{min-height:clamp(300px,54vh,480px);min-height:clamp(300px,54svh,480px)}}';
  css+='@media(prefers-reduced-motion:no-preference){.brain-semantic-arrival .brain-objects{animation:ps-brain-arrival .2s ease-out both}@keyframes ps-brain-arrival{from{opacity:.42}to{opacity:1}}}';
  css+='.brain-manual-path{fill:none;stroke:#ffd187;stroke-width:2.5;stroke-dasharray:2 4;pointer-events:none}';
  css+='.brain-sensor-value{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,42%);white-space:nowrap;pointer-events:none;padding:.13rem .29rem;border:1px solid #87bddd;border-radius:.32rem;background:#12243c;color:#f5fbff;font-size:.73rem;font-weight:720;line-height:1.15;font-variant-numeric:tabular-nums}';
  css+='.brain-panel[data-brain-layout=mini] .brain-figure[data-brain-mini-viewport]{min-height:clamp(340px,64vh,600px);min-height:clamp(340px,64svh,600px);width:100%;box-sizing:border-box}@media(max-width:600px){.brain-panel[data-brain-layout=mini] .brain-figure[data-brain-mini-viewport]{min-height:clamp(320px,58vh,500px);min-height:clamp(320px,58svh,500px)}}';
  css+='.brain-panel .brain-region-spatial[data-brain-zone-name]{border:0}.brain-panel .brain-region-spatial[data-brain-zone-name]:after{content:attr(data-brain-zone-name);width:100%;height:auto;min-height:22px;box-sizing:border-box;border-radius:.44rem;padding:.2rem .25rem;font-size:.73rem;font-weight:650;line-height:1.15;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center;pointer-events:none}@media(max-width:600px){.brain-panel .brain-region-spatial[data-brain-zone-name]:after{font-size:.67rem}}';
  css+='.brain-anatomy-underlay{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.brain-figure[data-anatomy-underlay] .brain-anatomy{visibility:hidden}.brain-anatomy-status{font-size:.84rem;overflow-wrap:anywhere;flex-basis:100%}';
  css+='.brain-zone-hull{fill-opacity:.69;stroke:#bad6ed85;stroke-width:1.35;pointer-events:none}.brain-zone-hull.is-focused{fill-opacity:.82;stroke:#d9f4ff;stroke-width:2}.brain-figure[data-anatomy-underlay][data-anatomy-fully-bound] .brain-zone-hull{fill-opacity:0;stroke-opacity:0}.brain-figure[data-anatomy-underlay][data-anatomy-fully-bound] .brain-zone-hull.is-focused{stroke-opacity:1;stroke-dasharray:4 4}.brain-zone-focus{position:absolute;inset:auto .4rem .3rem;z-index:210;pointer-events:none;margin:0;padding:.24rem .4rem;max-width:max-content;border-radius:.35rem;background:#102234ed;color:#f8feff;font-weight:650;overflow-wrap:anywhere}';
  css+='.native-brain-crumbs{display:flex;flex-wrap:wrap;gap:.35rem}.native-brain-crumbs button{margin:0;padding:.4rem .7rem}.native-brain-crumbs [aria-current]{background:#12665d;color:white}.brain-panel .brain-region[data-node-type="rule"]:after{background:#54467e}.brain-panel .brain-region[data-node-type="branch"]:after{background:#564976}.brain-panel .brain-region[data-node-type="output"]:after{background:#415c53}.brain-panel .brain-region:focus-visible:after{outline:2px solid #fff;outline-offset:3px}';
  css+='.brain-hit-choice:not([hidden]){position:absolute;z-index:2000;box-sizing:border-box;width:min(280px,calc(100% - 8px));max-height:min(260px,calc(100% - 8px));overflow:auto;display:grid;gap:.35rem;padding:.5rem;border:1px solid var(--divider-color,#9baeb9);border-radius:.5rem;background:var(--card-background-color,#17243b);color:var(--primary-text-color,#fff);box-shadow:0 4px 16px #0005}.brain-hit-choice h4{margin:0;font-size:.95rem}.brain-hit-choice button{min-height:44px;min-width:0;text-align:left;overflow-wrap:anywhere;white-space:normal}.brain-hit-choice small{display:block;font-size:.7rem;overflow-wrap:anywhere}.brain-hit-choice[hidden]{display:none!important}';
  css+='.brain-rule-association{fill:none;stroke:#e6c6ff;stroke-width:1.75;stroke-dasharray:1.5 4;pointer-events:none}.brain-panel .brain-region[data-node-glyph="condition"]:after{content:"◇";border-radius:.3rem;background:#504068;color:#f3e4ff}.brain-panel .brain-region[data-node-glyph="helper"]:after{content:"≋";border-radius:.3rem;background:#285e6b;color:#e5ffff}.brain-rule-node-caption{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,100%);pointer-events:none;max-width:clamp(64px,12vw,145px);width:max-content;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-radius:.25rem;padding:.1rem .24rem;background:#142039e8;color:#f5fbff;font-size:.68rem;font-weight:650;line-height:1.2}.brain-panel[data-brain-level=rule] .brain-region{overflow:visible}@media(max-width:600px){.brain-rule-node-caption{max-width:84px;font-size:.64rem}}';
  // The same finite sensor evidence and legend remain in both motion
  // preferences. Reduced motion uses a quiet dashed, non-colour-only cue.
  // CSS responds immediately to OS preference changes, without any redraw.
  css+='@media(prefers-reduced-motion:no-preference){.brain-live-input-pulse{fill:#63b7ff;stroke:#e1f4ff;stroke-width:3;filter:drop-shadow(0 0 7px #63b7ff)}.brain-panel .brain-region-live-input:after{background:#63b7ff;color:#081d37;box-shadow:0 0 14px 4px #63b7ff}}';
  css+='@media(prefers-reduced-motion:reduce){.brain-live-input-pulse{fill:none;stroke:#e1f4ff;stroke-width:2.5;stroke-dasharray:3 2;filter:none;animation:none}.brain-panel .brain-region-live-input:after{border:2px dashed #e1f4ff;box-shadow:none;animation:none}.brain-panel .brain-legend-pulse .brain-legend-sample::before{box-sizing:border-box;background:transparent;border:1px dashed currentColor}}';
  css+='.brain-history-period{display:flex;flex-wrap:wrap;align-items:center;gap:.45rem;margin:.5rem 0}.brain-history-period select{min-height:44px;max-width:100%;font:inherit;color:var(--primary-text-color,#182c32);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:.55rem;padding:.3rem .55rem}';
  css+='.brain-panel[data-brain-level="sensor"] .brain-sensor-history-heading{min-width:0;max-width:100%;overflow-wrap:anywhere;scroll-margin-block-start:1rem}.brain-panel[data-brain-level="sensor"] .brain-sensor-history-heading:focus-visible{outline:2px solid var(--primary-color,#006c61);outline-offset:.15rem;border-radius:.28rem;background:var(--secondary-background-color,#eef4f7)}';
  css+='.brain-quick-history[data-pinned] .brain-history-period[data-ps-quick-period]{gap:.2rem .55rem;margin:.28rem 0 .4rem;color:var(--secondary-text-color,#436168);font-size:.83rem;font-weight:650;line-height:1.3}.brain-quick-history[data-pinned] .brain-history-period[data-ps-quick-period]>select{box-sizing:border-box;min-height:44px;min-width:44px;max-width:100%;margin:0;padding:.3rem .55rem;color:var(--primary-text-color,#182c32);background:var(--card-background-color,#fff);font-size:max(16px,1em);font-weight:550;line-height:1.2}.brain-quick-history[data-pinned] .brain-history-period[data-ps-quick-period]>select:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='.brain-panel [hidden]{display:none!important}.brain-step-proof{display:block;color:var(--primary-text-color,#182c32);font-size:.85rem}';
  css+='.brain-panel .brain-region[data-node-glyph="sensor"]:after{content:"◉";border-radius:50%;font-size:.92rem}.brain-panel .brain-region[data-node-glyph="rule"]:after{content:"↳";border-radius:.28rem;font-size:.95rem;font-weight:750}.brain-panel .brain-region[data-node-glyph="timer"]:after{content:"◷";border-radius:.3rem;font-size:1.04rem;background:#504068}.brain-panel .brain-region[data-node-glyph="switch"]:after{content:"⏻";border-radius:.32rem;font-size:.97rem;font-weight:650}';
  css+='.brain-panel .brain-light-pin:after{content:"💡";font-size:.85rem;border-radius:.39rem;width:22px;height:24px}.brain-light-badge{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,50%);white-space:nowrap;line-height:1.15;padding:.15rem .26rem;font-size:.7rem;font-weight:700;border-radius:.3rem;color:#fff;background:#18273e;border:1px solid #c6e5ff}.brain-panel .brain-region[data-light-state="on"]:after{background:#ffbb70;color:#172131;border-color:#ffe9ce;box-shadow:0 0 0 2px #172131,0 0 0 4px #ffbb70}.brain-light-value{margin-inline-start:.35em;font-weight:650}';
  css+='.brain-panel .brain-region[data-node-glyph="temperature"]:after{content:"🌡︎";border-radius:.32rem}.brain-panel .brain-region[data-node-glyph="illuminance"]:after{content:"☀";border-radius:50%}.brain-panel .brain-region[data-node-glyph="light"]:after{content:"💡︎";border-radius:50%}';
  css+=['device','humidity','power','energy','carbon_dioxide','presence','opening','climate','vacuum','cover','coverage'].map(kind=>`.brain-panel .brain-region[data-node-glyph="${kind}"]:after{content:${JSON.stringify(PS_ENTITY_GLYPHS[kind])};border-radius:.32rem;font-size:${kind==='carbon_dioxide'?'.7rem':'.95rem'}}`).join('');
  css+='.brain-panel .brain-region[data-node-glyph="outlet"]:after{content:"🔌︎";border-radius:.32rem;font-size:.95rem}.brain-panel .brain-region[data-node-glyph="camera"]:after{content:"📷︎";border-radius:.32rem;font-size:.95rem}.brain-panel .brain-region[data-node-glyph="fan"]:after{content:"🌀︎";border-radius:.32rem;font-size:.95rem}';
  css+='.brain-region:is([data-node-glyph="switch"],[data-node-glyph="outlet"])>.brain-light-badge{box-sizing:border-box;min-width:2.05rem;text-align:center;padding:.15rem .3rem;font-size:.73rem;font-weight:750;line-height:1.15;background:#243550;color:#f5f8ff;border-color:#cdd8ec}.brain-region[data-switch-state="off"]>.brain-light-badge{border-style:dashed}';
  css+='.brain-device-state-reports{display:flex;flex-wrap:wrap;gap:.35rem .7rem;padding:0;list-style:none;margin:.25rem 0}.brain-device-state-reports li{min-width:0;max-width:100%;overflow-wrap:anywhere;border-inline-start:3px solid var(--primary-color,#53afd0);padding-inline-start:.5rem}';
  css+='.brain-active-path-cue:not([hidden]){display:block;max-width:100%;margin:.35rem 0;padding:.4rem .65rem;min-height:44px;text-align:start;overflow-wrap:anywhere;border-inline-start:4px solid #188c91}.brain-active-path-cue:focus-visible{outline:2px solid currentColor;outline-offset:2px}.brain-completed-run-cue:not([hidden]){display:block;max-width:100%;margin:.35rem 0;padding:.4rem .65rem;min-height:44px;text-align:start;white-space:normal;overflow-wrap:anywhere;border-inline-start:4px solid #27875e}.brain-completed-run-cue[data-proof="historical"]{border-inline-start-color:var(--secondary-text-color,#637a84)}.brain-completed-run-cue:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='@media(prefers-reduced-motion:no-preference){.brain-running-path{animation:ps-brain-current-edge-pulse 1.4s linear infinite}.brain-current-effect-path{animation:ps-brain-current-edge-pulse 1.4s linear infinite}.brain-stock-wait-read-path{animation:ps-brain-current-edge-pulse 1.4s linear infinite}@keyframes ps-brain-current-edge-pulse{from{stroke-dashoffset:21px}to{stroke-dashoffset:0px}}}';
  css+='.brain-reported-running-badge{position:absolute;right:-.2rem;top:-.28rem;z-index:3;pointer-events:none;padding:.13rem .28rem;border:1px solid #f6cb83;border-radius:.28rem;background:#3a2a12;color:#ffe4ad;font-size:.68rem;font-weight:700;line-height:1.15;white-space:nowrap}.brain-reported-running-notice:not([hidden]){display:inline-block;margin:.15rem .25rem;padding:.1rem .35rem;border:1px solid #c59242;border-radius:.3rem;color:var(--primary-text-color,#182c32);font-size:.8rem}';
  css+='.brain-stock-wait-read-path{stroke:#73eced;fill:none;stroke-width:4.6;stroke-linecap:round;stroke-dasharray:13 3 2 3}.brain-stock-wait-condition-false{stroke:#f6cb83;fill:none;stroke-width:3;stroke-linecap:round;stroke-dasharray:3 4}.brain-legend-stock-wait .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#73eced 0 10px,transparent 10px 12px,#73eced 12px 14px,transparent 14px 16px)}.brain-legend-stock-wait-false .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#f6cb83 0 3px,transparent 3px 7px)}';
  css+='.brain-running-path{stroke:#73eced;fill:none;stroke-width:4.6;stroke-linecap:round;stroke-dasharray:13 3 2 3}.brain-current-effect-path{stroke:#73eced;fill:none;stroke-width:4.6;stroke-linecap:round;stroke-dasharray:13 3 2 3}.brain-active-paths{border-inline-start:4px solid #188c91;overflow-wrap:anywhere}.brain-active-path-row + .brain-active-path-row{border-block-start:1px solid var(--divider-color,#9baeb9);margin-block-start:.7rem;padding-block-start:.65rem}.brain-active-paths .brain-active-path-identity{color:var(--secondary-text-color,#436168);font-size:.84rem;margin:0 0 .4rem}.brain-active-path-identity strong{color:var(--primary-text-color,#182c32)}.brain-live-path-number{position:absolute;inset:auto auto 0 50%;transform:translate(-50%,42%);pointer-events:none;padding:.13rem .29rem;border:1px solid #73eced;border-radius:.28rem;background:#132d40;color:#a8ffff;font-size:.72rem;font-weight:750;line-height:1;white-space:nowrap;z-index:2}.brain-active-path-roles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,7.3rem),1fr));gap:.45rem .7rem;margin:0}.brain-active-path-roles>div{min-width:0}.brain-active-path-roles dt,.brain-active-paths .brain-active-path-expiry{color:var(--secondary-text-color,#436168);font-size:.82rem;line-height:1.35}.brain-active-path-roles dd{margin:0;font-weight:650;line-height:1.3;overflow-wrap:anywhere}.brain-active-paths .brain-active-path-expiry{margin:.5rem 0 0}.brain-active-path-expiry time{font-variant-numeric:tabular-nums}.brain-active-path-waiting{display:inline-block;border:1px solid var(--divider-color,#9baeb9);border-radius:.32rem;padding:.04rem .3rem;color:var(--primary-text-color,#182c32);background:var(--secondary-background-color,#eef4f7);font-weight:700;line-height:1.28}.brain-legend-active-path .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#73eced 0 10px,transparent 10px 12px,#73eced 12px 14px,transparent 14px 16px)}.brain-legend-stock-effect .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#73eced 0 10px,transparent 10px 12px,#73eced 12px 14px,transparent 14px 16px)}';
  css+='.brain-rule-node-caption:has(>.brain-rule-node-caption-label),.brain-rule-node-caption:has(>.brain-live-path-number){display:flex;align-items:center;gap:.22rem}.brain-rule-node-caption>.brain-rule-node-caption-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.brain-rule-node-caption>.brain-live-path-number{position:static;transform:none;pointer-events:none;flex:none;box-sizing:border-box;max-width:60%;overflow:hidden;text-overflow:ellipsis;font-size:inherit;line-height:inherit;padding:0 .18rem;border:0;box-shadow:inset 0 0 0 1px #73eced}';
  css+='.brain-active-path-shared-timer{font-weight:700;overflow-wrap:anywhere}';
  css+='.brain-active-path-output-step{display:inline-block;margin-inline-start:.18rem;color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:650;line-height:1.28;white-space:nowrap}';
  css+='.brain-active-path-roles :is(.brain-path-rule-jump,.brain-active-path-output-jump){display:inline-block;box-sizing:border-box;min-width:44px;min-height:44px;max-width:100%;margin:0;padding:.1rem .24rem .1rem 0;border:0;border-radius:.32rem;background:transparent;color:var(--primary-text-color,#182c32);font:inherit;text-align:start;text-decoration:underline;text-underline-offset:.18em;white-space:normal;overflow-wrap:anywhere;box-shadow:none}.brain-active-path-roles :is(.brain-path-rule-jump,.brain-active-path-output-jump):hover{background:var(--secondary-background-color,#eef4f7);text-decoration-thickness:2px}.brain-active-path-roles :is(.brain-path-rule-jump,.brain-active-path-output-jump):focus-visible{outline:2px solid currentColor;outline-offset:-2px}';
  css+='.brain-active-path-roles .brain-active-path-output-jump{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin-inline-start:.18rem;padding:.1rem .23rem;font-size:.77rem;line-height:1.2;font-weight:650}';
  css+='.brain-active-path-branch-cue,.brain-active-path-exact-step{display:inline-block;max-width:100%;margin-inline-start:.12rem;color:var(--secondary-text-color,#436168);font-size:.77rem;font-weight:550;line-height:1.28;white-space:normal;overflow-wrap:anywhere}';
  css+='.brain-verified-lane{border-inline-start:4px solid #27875e;overflow-wrap:anywhere}.brain-verified-lane li+li{margin-block-start:.45rem}';
  css+='.brain-condition-marker{position:absolute;inset:calc(50% - 19px) auto auto calc(50% + 6px);z-index:1;display:grid;place-items:center;min-width:16px;height:16px;padding:0 .14rem;border:1px solid #d5deef;border-radius:.28rem;background:#253854;color:#fff;font-size:.81rem;font-weight:750;line-height:1}.brain-condition-map:focus-visible{outline:2px solid currentColor;outline-offset:2px}';
  css+='.brain-condition-map{border-inline-start:4px solid #6f7691;overflow-wrap:anywhere}.brain-condition-map .brain-condition-list{list-style-type:disc;margin:.25rem 0 .6rem;padding-inline-start:1.35rem}.brain-condition-list li+li{margin-block-start:.25rem}.brain-condition-map .brain-condition-scope{font-weight:650}';
  css+='.brain-timer-active{fill:none;stroke:#e6b5ff;stroke-width:3;stroke-dasharray:9 4}.brain-active-timers{padding:.75rem;border-radius:var(--ps-radius-panel,1rem);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);margin:.7rem 0}.brain-active-timers h3,.brain-active-timers p{margin:0 0 .4rem}.brain-active-timers ul{list-style:none;padding:0;margin:0}.brain-active-timers button{margin:.25rem .4rem .1rem 0}';
  css+='.brain-active-timer{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:.15rem;overflow-wrap:anywhere}.brain-active-timer+.brain-active-timer{border-block-start:1px solid var(--divider-color,#9baeb9);margin-block-start:.65rem;padding-block-start:.65rem}.brain-active-timers .brain-timer-note{color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.4;margin-block-end:.65rem}.brain-timer-end{color:var(--secondary-text-color,#436168);font-size:.875rem}.brain-timer-end time{font-variant-numeric:tabular-nums;font-weight:650}.brain-timer-shortcuts{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.25rem}.brain-active-timers .brain-timer-shortcuts button{min-height:44px;margin:0;text-align:start;white-space:normal;overflow-wrap:anywhere;max-width:100%}@media(max-width:540px){.brain-timer-shortcuts{display:grid;grid-template-columns:minmax(0,1fr)}}';
  css+='.brain-timer-countdown{font-variant-numeric:tabular-nums;font-weight:650;overflow-wrap:anywhere}';
  css+='.brain-active-timer+.brain-active-timer{margin-top:.65rem;padding-top:.65rem;border-top:1px solid var(--divider-color,#9baeb9)}.brain-active-timer .brain-timer-association{margin:.25rem 0 0;color:var(--secondary-text-color,#436168);font-size:.85rem}';
  css+='.brain-panel .brain-region[data-node-glyph="media"]:after{content:"🔊︎";border-radius:8px;background:#54467e}.brain-panel .brain-region[data-node-glyph="media"][data-media-active]:after{background:#5b3b76;border-color:#f5dcff;box-shadow:0 0 0 3px #d6a5ff55}';
  css+='.brain-device-readings:not([hidden]){display:block;color:var(--secondary-text-color,#436168);font-size:.875rem;line-height:1.35;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;margin:.2rem 0 .45rem}.brain-scoped-device>summary{min-height:44px;align-content:center;overflow-wrap:anywhere}.brain-device-energy:not([hidden]){display:grid;gap:.22rem}.brain-energy-reading{display:flex;flex-wrap:wrap;gap:.1rem .42rem;min-width:0}.brain-energy-label{min-width:0}.brain-energy-value{white-space:nowrap;font-weight:650}';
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
    .brain-legend-status{margin:0;color:var(--secondary-text-color,#436168)}
    .brain-legend-help{margin-top:.3rem}
    .brain-legend-help summary{min-height:44px;align-content:center;cursor:pointer;font-weight:650}
    .brain-legend-help p{margin:.1rem 0 .45rem;line-height:1.4;color:var(--secondary-text-color,#436168)}
    @media(max-width:365px){.brain-legend-list{gap:.3rem .6rem}.brain-legend-sample{width:26px}}
    .brain-legend-sample{display:grid;place-items:center;flex:none;width:29px;height:20px;border-radius:.3rem;background:#101e32}
    .brain-legend-sample::before{content:'';width:23px;height:3px;border-radius:1px;background:#77f4a1}
    .brain-legend-overview-current .brain-legend-sample{background:var(--card-background-color,#fff)}
    .brain-legend-overview-current .brain-legend-sample::before{box-sizing:border-box;width:12px;height:12px;border:2px solid var(--primary-color,#008fa0);border-radius:50%;background:none}
    .brain-legend-configured .brain-legend-sample::before{height:2px;background:repeating-linear-gradient(90deg,#b1bfdb 0 3px,transparent 3px 5px)}
    .brain-legend-association .brain-legend-sample::before{height:2px;background:repeating-linear-gradient(90deg,#e6c6ff 0 1.5px,transparent 1.5px 5.5px)}
    .brain-legend-verified-history .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#a8c9b5 0 6px,transparent 6px 9px)}
    .brain-legend-pulse .brain-legend-sample::before{width:8px;height:8px;border-radius:50%;background:#63b7ff}
    .brain-legend-timer .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#e6b5ff 0 9px,transparent 9px 13px)}
    .brain-legend-target .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#ffd187 0 7px,transparent 7px 10px,#ffd187 10px 11px,transparent 11px 14px)}
    .brain-legend-manual .brain-legend-sample::before{background:repeating-linear-gradient(90deg,#ffd187 0 2px,transparent 2px 6px)}
    .brain-index{border-top:1px solid var(--divider-color,#8da4bc);margin-top:.7rem;padding-top:.45rem}
    .brain-index summary{min-height:44px;cursor:pointer;line-height:44px}
    .brain-target-group{min-width:0;margin:.35rem 0;border:1px solid var(--divider-color,#8da4bc);border-radius:.65rem;background:var(--card-background-color,#fff)}
    .brain-target-group summary{min-height:44px;padding:.2rem .55rem;align-content:center;cursor:pointer;font-weight:650;overflow-wrap:anywhere}
    .brain-target-group-body{padding:.35rem .55rem;min-width:0}.brain-target-group-rows{padding:0;list-style:none;margin:.4rem 0}
    .brain-target-group-pair{display:grid;grid-template-columns:minmax(0,1fr);gap:.15rem;padding:.4rem 0;border-top:1px solid var(--divider-color,#8da4bc);overflow-wrap:anywhere}
    .brain-target-group-pair small,.brain-target-group-position{color:var(--secondary-text-color,#436168);font-size:.82rem}
    .brain-target-group-nav:not([hidden]){display:flex;flex-wrap:wrap;gap:.45rem}.brain-related-zones>nav.brain-target-group-nav button{min-height:44px;max-width:100%;margin:0;white-space:normal;overflow-wrap:anywhere}.brain-target-group button{min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere}
    .brain-overview-index-jump{min-height:44px;max-width:100%;margin:.15rem 0;white-space:normal}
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
    .brain-figure:not([data-anatomy-underlay]) .brain-zone-hull[data-overview-current-proof]{stroke-dasharray:4 3}
    .brain-figure:not([data-anatomy-underlay]) .brain-zone-hull[data-overview-current-proof]:not([data-presence=on]):not(.is-focused){stroke:#73eced;stroke-width:2.25}
    @media(prefers-reduced-motion:no-preference){
      .brain-region[data-presence-arrival]:after{animation:ps-zone-arrival 1s ease-out 1}
      @keyframes ps-zone-arrival{0%{box-shadow:0 0 0 2px #a6eaf5}45%{box-shadow:0 0 0 6px #a6eaf577}100%{box-shadow:0 0 0 2px #a6eaf5}}
    }
    .brain-region[data-zone-presence=unknown]:after{border-style:dashed;border-color:#ffe0a6}
    .brain-zone-observed-activity:not([hidden]){position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);width:calc(100% + 6px);height:30px;box-sizing:border-box;border:2px solid #ffd080;border-radius:.65rem;pointer-events:none;animation:ps-zone-observed-activity-static 1s steps(1,end) 1}
    .brain-overview-observed-activity{font-size:.81rem;color:var(--secondary-text-color,#436168)}
    @keyframes ps-zone-observed-activity-static{from{opacity:1}to{opacity:0}}
    @media(prefers-reduced-motion:no-preference){.brain-zone-observed-activity:not([hidden]){animation:ps-zone-observed-activity 1s ease-out 1}@keyframes ps-zone-observed-activity{0%{opacity:1;box-shadow:0 0 0 0 #ffd080}45%{opacity:.9;box-shadow:0 0 0 5px #ffd08066}100%{opacity:0;box-shadow:none}}}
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
    .brain-search-results{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.3rem;max-height:17rem;overflow:auto;margin:.45rem 0}
    .brain-search-results button{display:grid;gap:.2rem;text-align:start;width:100%;margin:0;min-height:44px;box-sizing:border-box;overflow-wrap:anywhere}
    .brain-search-results button span{font-size:.76rem;font-weight:500;overflow-wrap:anywhere}
    .brain-panel .brain-region[data-brain-search-hit]:before{content:'';position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);width:38px;height:38px;border:3px solid #fff;outline:2px solid #183b5d;border-radius:50%;pointer-events:none}
    .brain-zone-search p{color:var(--secondary-text-color,#436168);margin:.35rem 0;font-size:.85rem}
    .brain-assistant{border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,18px);background:var(--card-background-color,#fff);padding:.8rem;margin:.75rem 0;min-width:0;overflow-wrap:anywhere;}
    .brain-assistant h3{margin:0 0 .4rem}.brain-assistant button{min-height:44px;max-width:100%;white-space:normal;margin-block:.2rem;}
    .brain-assistant input,.brain-assistant textarea,.brain-assistant select{box-sizing:border-box;width:100%;min-width:0;min-height:44px;font:inherit;color:var(--primary-text-color,#153135);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#9baeb9);border-radius:.5rem;padding:.45rem;}
    .brain-assistant label{display:grid;gap:.25rem;min-width:0;}.brain-assistant p{margin:.45rem 0;}.brain-assistant [hidden]{display:none!important;}

    .brain-overview-zone{display:flex;flex-direction:column;gap:.35rem;border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-panel,1rem);padding:.55rem .65rem;background:var(--card-background-color,#fff)}
    .brain-overview-name{font-weight:var(--ps-weight-heading,750);overflow-wrap:anywhere}
    .brain-overview-swatch{display:inline-block;width:1em;height:1em;margin-inline-end:.42rem;vertical-align:-.1em;background:#142338;border-radius:50%}
    .brain-overview-current-path{font-size:.81rem;color:var(--secondary-text-color,#436168)}
    .brain-overview-current-path[data-proof=active]{color:var(--primary-color,#008fa0);font-weight:600}
    [data-overview-current-path]{outline:2px solid var(--primary-color,#008fa0);outline-offset:3px}
    .brain-panel .brain-region[data-node-type="rule"]:has(>.brain-live-path-number,>.brain-rule-node-caption>.brain-live-path-number){outline:2px solid var(--primary-color,#008fa0);outline-offset:3px}
    /* Repeat only while the existing current proof is mapped. No animation
       from a timer state, configured edge or historical run alone. */
    @media(prefers-reduced-motion:no-preference){
      .brain-panel .brain-region[data-overview-current-path],
      .brain-panel .brain-region[data-node-type="rule"]:has(>.brain-live-path-number,>.brain-rule-node-caption>.brain-live-path-number){animation:ps-brain-current-proof-pulse 1.8s ease-in-out infinite}
      @keyframes ps-brain-current-proof-pulse{0%,100%{outline-offset:3px}50%{outline-offset:6px}}
    }
    .brain-overview-presence{color:var(--secondary-text-color,#436168);font-size:.84rem}
    .brain-overview-actions{display:flex;gap:.3rem;flex-wrap:wrap;margin-top:auto}
    .brain-overview-reveal-status{flex-basis:100%;font-size:.8rem;color:var(--secondary-text-color,#436168)}

  `;
  try{
    if(!('adoptedStyleSheets' in scope))throw Error('Constructible stylesheets unavailable');
    sheet=new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync(css);
    scope.adoptedStyleSheets=[...scope.adoptedStyleSheets,sheet];
  }catch{sheet=null;}
  stage.append(svg,regions,quickHistory,hitChooser);
  view.append(title,status,mapNotice,crumbs,zoneSearch);
  // Mini opens directly on the same anatomical segment. Keep critical live
  // cues before the canvas and move longer reading/help content below it.
  view.append(...(embedded?[activeCue,stage,camera,instructions,mapActions,densityNote]:
    [instructions,mapActions,activeCue,completedRunCue,densityNote,stage,camera]));
  view.append(assistantSlot,legend,activeLane,verifiedLane,activity,timerFeedback,controls,sceneSearchSlot,index,detail);
  host.replaceChildren(view);
  if(clean.length){
    try{
      if(!sheet)throw Error('Brain stylesheet unavailable');
      const renderer=new BrainScene(view,regions,failMap);
      if(mapFailed)renderer.destroy();else{
        scene=renderer;
        if(!embedded&&!observePaths&&typeof readOverviewRulePair==='function')renderer.readOverviewRulePair=readOverviewRulePair;
        renderer.onAmbiguousPointerHit=offerHitChoice;renderer.onHitGeometryChanged=()=>{checkHitChoice();presenceArrival.prune();refreshLegend();if(nativeQuickPeek&&!quickPinned&&quickOwner)syncQuickPeek();};
        renderer.closeInlineDetail=()=>{
          for(const entry of deepCameras.values())if(entry.returnToStill?.())return true;
          if(zone&&closeDirectCamera?.(view,zone.key)===true)return true;
          if(!quickOwner)return false;
          dismissQuick();return true;
        };
      }
    }catch{failMap();}
    showOverview();
  }else{stage.hidden=camera.hidden=legend.hidden=true;status.textContent='Keine bestätigten Habituszonen.';}
  // Only display names of the already mounted anchors. Preserve the same
  // camera, marker buttons, swatches, active detail, presence and rule paths.
  function updateZoneLabels(names){
    if(!view.isConnected||names?.size!==clean.length||!clean.every(row=>{
      const name=names.get(row.key);return typeof name==='string'&&name.trim()&&name.length<=320;
    }))return;
    let changed=false;
    for(const row of clean){
      const name=names.get(row.key),prior=row.label;
      if(name===prior)continue;
      changed=true;row.label=name;
      const entry=overviewRows.get(row.key);
      if(entry){
        entry.label=name;entry.searchName=searchKey(name)+' '+brainSearchRomanized(name);
        entry.renameZone(name);
      }
      if(zone===row){
        if(zoneCrumb?.isConnected)zoneCrumb.nodeValue=name;
        if(title.textContent==='Zonenkarte: '+prior)title.textContent='Zonenkarte: '+name;
      }
    }
    if(changed)refreshSearch();
  }
  function clearObservedOverviewActivity(){presenceArrival.clearObserved();}
  function showObservedOverviewActivity(anchors,isCurrent){
    if(embedded||observePaths||typeof isCurrent!=='function'||!Array.isArray(anchors)||!Object.isFrozen(anchors)||
       anchors.length>13||Reflect.ownKeys(anchors).length!==anchors.length+1||new Set(anchors).size!==anchors.length||anchors.some(key=>typeof key!=='string'||!overviewRows.has(key)))return;
    const owner=scene,scope=owner?.scope;
    const current=()=>{try{return !mapFailed&&view.isConnected&&view.parentElement===host&&stage.isConnected&&stage.parentElement===view&&
      !view.hidden&&!stage.hidden&&view.dataset.brainLevel==='overview'&&scene===owner&&owner?.scope===scope&&scope?.spatialOverview===true&&
      isCurrent()===true;}catch{return false;}};
    if(!current())return;
    for(const key of anchors){
      const entry=overviewRows.get(key);
      if(!entry.pin.isConnected||entry.pin.hidden||!regions.contains(entry.pin)||!entry.row.isConnected||entry.row.parentNode!==list||!view.contains(list))continue;
      if(!entry.observedMarker){
        const marker=elem('span','brain-zone-observed-activity'),notice=elem('span','brain-overview-observed-activity',
          'Neu beobachtete Zustandsänderung · keine Regelverbindung bestätigt');
        marker.hidden=notice.hidden=true;marker.setAttribute('aria-hidden','true');
        entry.pin.append(marker);entry.row.append(notice);entry.observedMarker=marker;entry.observedNotice=notice;
      }
      presenceArrival.observed(entry.pin,entry.observedMarker,entry.observedNotice,entry.row,()=>
        overviewRows.get(key)===entry&&regions.contains(entry.pin)&&entry.row.parentNode===list&&view.contains(list)&&current());
    }
  }
  function currentReportedAutomationScope(){
    if(typeof reportedAutomationScopeCurrent!=='function'||embedded||observePaths||inlineEntityDetailsMode!=='stock-direct')return false;
    const basis=()=>!doc.hidden&&doc.visibilityState!=='hidden'&&!view.hidden&&view.isConnected&&view.parentElement===host;
    try{return basis()&&reportedAutomationScopeCurrent()===true&&basis();}catch{return false;}
  }
  function retireReportedRunningNode(node){
    if(!reportedRunningNodes.delete(node))return;
    node.hidden=true;if(node.textContent)node.textContent='';
  }
  function clearReportedRunning(){
    for(const node of reportedRunningNodes)retireReportedRunningNode(node);
  }
  function refreshReportedRunning(states){
    if(typeof reportedAutomationScopeCurrent!=='function'||embedded||observePaths||inlineEntityDetailsMode!=='stock-direct')return;
    const level=view.dataset.brainLevel,zoneCounts=new Map(),ruleCounts=new Map();
    if(states){
      if(level==='overview')for(const [key] of overviewRows){const n=brainReportedAutomationCount(states,key,'zone');if(n>0)zoneCounts.set(key,n);}
      if(zone)for(const node of currentNodes)if(node.kind==='rule'&&rules.filter(rule=>rule.entity===node.key).length===1){const n=brainReportedAutomationCount(states,node.key);if(n>0)ruleCounts.set(node.key,n);}
    }
    const current=(zoneCounts.size>0||ruleCounts.size>0)&&currentReportedAutomationScope()&&view.dataset.brainLevel===level;
    const touched=new Set();
    const update=(slot,prior,cls,text,decorative=false)=>{
      const usable=slot?.isConnected&&view.contains(slot);
      if(prior&&(!usable||prior.parentNode!==slot)){retireReportedRunningNode(prior);prior=null;}
      if(!usable)return null;
      if(!prior&&text){
        prior=elem('span',cls);prior.hidden=true;if(decorative)prior.setAttribute('aria-hidden','true');slot.append(prior);
      }
      if(prior?.parentNode===slot){
        reportedRunningNodes.add(prior);touched.add(prior);
        if(prior.textContent!==text)prior.textContent=text;
        prior.hidden=!text;
      }
      return prior;
    };
    for(const [key,entry] of overviewRows){
      const count=current?zoneCounts.get(key):null;
      const active=count>0&&entry.pin.parentNode===regions&&entry.row.parentNode===list;
      entry.reportedBadge=update(entry.pin,entry.reportedBadge,'brain-reported-running-badge',active?'Läuft · '+count:'',true);
      entry.reportedNotice=update(entry.row,entry.reportedNotice,'brain-reported-running-notice',active?
        count+(count===1?' laufende Regel gemeldet':' laufende Regeln gemeldet'):'');
    }
    const pins=new Map(),entries=new Map();
    for(const pin of regions.querySelectorAll('[data-node-type="rule"]'))
      if(!pins.has(pin.dataset.brainKey))pins.set(pin.dataset.brainKey,pin);
    for(const row of list.querySelectorAll('[data-brain-node-entity]'))
      if(!entries.has(row.dataset.brainNodeEntity))entries.set(row.dataset.brainNodeEntity,row);
    for(const node of currentNodes){
      if(node.kind!=='rule')continue;
      const count=current?ruleCounts.get(node.key):null;
      const pin=pins.get(node.key),row=entries.get(node.key),active=count>0&&pin?.parentNode===regions&&row?.parentNode===list;
      node.reportedBadge=update(pin,node.reportedBadge,'brain-reported-running-badge',active?'Läuft · '+count:'',true);
      node.reportedNotice=update(row,node.reportedNotice,'brain-reported-running-notice',active?
        'Regel läuft gemeldet · '+count+(count===1?' Durchlauf':' Durchläufe'):'');
    }
    for(const prior of reportedRunningNodes)if(!touched.has(prior))retireReportedRunningNode(prior);
  }
  function refreshOverviewPresence(){
    if(!overviewRows.size)return;
    const counts={on:0,off:0,unknown:0};
    for(const [key,entry] of overviewRows){
      const row=latestStates&&Object.hasOwn(latestStates,key)?latestStates[key]:null;
      // The authorized region roster does not attest a live presence sample.
      // Require the same exact sample identity as the workspace presence view.
      const valid=row&&typeof row==='object'&&!Array.isArray(row)&&
        Object.hasOwn(row,'entity_id')&&row.entity_id===key&&Object.hasOwn(row,'state')&&
        Object.hasOwn(row,'attributes')&&row.attributes&&typeof row.attributes==='object'&&!Array.isArray(row.attributes)&&
        !row.attributes.restored&&!row.attributes.assumed_state;
      const state=valid&&(row.state==='on'||row.state==='off')?row.state:'unknown';
      const label=state==='on'?'Anwesend':state==='off'?'Nicht anwesend':'Anwesenheit unbekannt';
      counts[state]++;
      if(entry.pin.dataset.zonePresence===state)continue;
      const was=entry.pin.dataset.zonePresence;
      entry.pin.dataset.zonePresence=state;
      // Only a reported off-to-on transition gets a one-shot cue. A rebuilt
      // overview or a reconnect with unknown status never looks like arrival.
      presenceArrival.update(entry.pin,was,state);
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
    if(doc.hidden||!view.isConnected){clearTimeout(countdownTick);countdownTick=null;return;}
    const now=Date.now();
    let future=false;
    for(const row of liveRows.values()){
      const remaining=brainTimerRemaining(row.stamp,now);
      const text=remaining?.text??'';
      if(row.countdown.textContent!==text)row.countdown.textContent=text;
      setHidden(row.countdown,!text);
      if(remaining?.seconds>0)future=true;
    }
    if(!future){clearTimeout(countdownTick);countdownTick=null;}
    else if(countdownTick===null)countdownTick=setTimeout(()=>{countdownTick=null;updateCountdowns();},1000);
  }
  function refreshTimerSummary(restoreFocus=false){
    const focused=restoreFocus?(scope.activeElement??doc.activeElement):null;
    const former=focused&&activity.contains(focused)
      ?[...liveRows.values()].find(row=>row.li.contains(focused)):null;
    const active=new Map();
    if(zone&&!selectedSensor)for(const rule of rules){
      for(const timer of rule.timer_targets??[]){
        if(!timerActive(timer)||!(rule.steps??[]).some(step=>brainConfiguredStepTargets(step).includes(timer)))continue;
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
        const steps=(rule.steps??[]).map((step,index)=>({step,index})).filter(({step})=>brainConfiguredStepTargets(step).includes(timer));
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
    setHidden(activity,liveRows.size===0);updateCountdowns();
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
  function mountDeviceEnergyReadings(parent,row){
    // Legacy singleton entity cards carry no device/sensor registry link.
    if(!row.entities?.some(id=>id.startsWith('sensor.'))||
       !row.entities.some(id=>lights.some(member=>member.entity===id)))return;
    const node=elem('span','brain-device-readings brain-device-energy');node.hidden=true;parent.append(node);
    deviceEnergyReadings.set(row.id,{row,node,signature:null});
  }
  const metricsFormat=new Intl.NumberFormat('de',{maximumFractionDigits:2});
  const energyFormat=new Intl.NumberFormat('de',{maximumSignificantDigits:15});
  const metricText=value=>value===0?'0':Math.abs(value)<1e-6?value.toExponential().replace('.',','):
    (Math.abs(value)<.005?energyFormat:metricsFormat).format(value);
  const updateSensors=states=>{
    if(passiveStatus)checkPassiveStatus(passiveServiceHits(currentOverview()));
    checkGateways();
    latestStates=states;if(denseWithdrawn||(directDeviceSelectionRetired()||(denseProjection||scopedStandaloneInventory.size)&&!denseScopeCurrent(denseProjection))&&withdrawDenseCoverage()){scene?.setSelectedPresence?.(null);return;}refreshSelectedSegmentPresence();checkHitChoice();syncSymbolicAssignment();if(deviceListFocus&&!deviceListFocus.current())finishDeviceListFocus();if(clickFocus&&!hitAuthorized())closeQuick();updateInventory(states);updatePassiveTimers(states);
    for(const [pin,{item,open}] of binaryHistoryPins){
      const eligible=!!psBinaryHistoryKind(item.entity,states?.[item.entity],item.unit);
      if(eligible!==!!pin.brainInlineDetail){
        pin.brainInlineDetail=eligible;
        if(eligible)pin.brainZoom=open;else delete pin.brainZoom;
      }
    }
    if(quickItem&&quickOwner&&!quickMetadataCurrent(quickItem,states))closeQuick();
    else if(nativeQuickPeek&&!quickPinned&&quickOwner)syncQuickPeek();
    ruleComparison?.update();
    updateLegacyShortcut();
    updateConfiguredNextTime();refreshRuleOperation();
    // Resolve the current rendered helper nodes once per refresh. Keep the
    // first matching DOM entry exactly as the previous find() did, and do
    // not retain references across a render, selection, or scope change.
    let helperPins,helperEntries;
    for(const node of currentNodes){
      if(!node.binding)continue;
      if(!helperPins){
        helperPins=new Map();helperEntries=new Map();
        for(const pin of regions.querySelectorAll('[data-node-type="helper"]'))
          if(!helperPins.has(pin.dataset.brainKey))helperPins.set(pin.dataset.brainKey,pin);
        for(const entry of list.querySelectorAll('[data-brain-helper-entry]'))
          if(!helperEntries.has(entry.dataset.brainHelperEntry))helperEntries.set(entry.dataset.brainHelperEntry,entry);
      }
      const {helper,minutes,name,lx,percent,kind}=node.binding,row=states?.[helper],a=row?.attributes;
      const lux=kind==='lux_condition',target=kind==='percent_trigger',unit=target?'%':lux?'lx':'min',expected=target?percent:lux?lx:minutes;
      const observed=row?.entity_id===helper&&a?.unit_of_measurement===unit&&!a.restored&&!a.assumed_state&&(!target||a.editable===true)&&
        typeof row.state==='string'&&/^\d+(?:\.0+)?$/.test(row.state)?Number(row.state):null;
      const label=(target?'Ausleuchtungsziel · ':'Original-Helfer · ')+name+' · '+(observed===null?'Wert nicht verfügbar':observed+(target?' %':lux?' lx':' Min.'))+
        (observed===expected?'':' · Regel neu öffnen');
      const pin=helperPins.get(node.key);
      if(pin&&pin.title!==label){pin.title=label;pin.setAttribute('aria-label',label);
        const caption=pin.querySelector('.brain-rule-node-caption');if(caption)caption.textContent=label;}
      const entry=helperEntries.get(node.key);
      if(entry&&entry.textContent!==label)entry.textContent=label;
    }
    for(const [key,{pin,value,label}] of mediaRows){
      const text=brainPlayerSummary(states?.[key]);
      if(value.textContent!==text)value.textContent=text;
      setHidden(value,!text);
      const title=text?label+' · '+text:label;
      if(pin.title!==title)pin.title=title;
      if(pin.getAttribute('aria-label')!==title)pin.setAttribute('aria-label',title);
      pin.toggleAttribute('data-media-active',states?.[key]?.state==='playing'&&!!text);
    }
    for(const {row,node,limit} of deviceReadings.values()){
      if(!node.isConnected)continue;
      const reading=brainDeviceReadingRows(row,states).slice(0,limit);
      const text=reading.map(item=>metricText(item.value)+' '+item.unit+' '+item.label).join(' · ');
      if(node.textContent!==text)node.textContent=text;
      setHidden(node,!text);
    }
    for(const [pin,key] of deviceGlyphPins){
      const glyph=exactDeviceGlyph(key,states);
      setData(pin,'nodeGlyph',glyph);
    }
    // Index this render's fixed scoped roster once per update, not once per
    // device. Outlet qualification and sensor state remain freshly checked.
    let energyMemberIds,energySensorEvidence;
    for(const entry of deviceEnergyReadings.values()){
      const {row,node}=entry;
      if(!node.isConnected)continue;
      energyMemberIds??=brainEnergyMemberIds(lights);
      energySensorEvidence??=brainEnergySensorEvidence(sensors);
      const readings=brainDeviceEnergyRowsFromMembers(row,states,energyMemberIds,energySensorEvidence);
      const visible=readings.slice(0,8).map(reading=>({kind:reading.kind,
        label:reading.label+' ('+(memberName?.(reading.id)||reading.id)+'): ',
        value:energyFormat.format(reading.value)+' '+reading.unit}));
      const more=readings.length>8,signature=JSON.stringify([visible,more]);
      if(entry.signature!==signature){
        entry.signature=signature;node.replaceChildren();
        if(visible.length){
          node.append(elem('span','brain-energy-heading','Gerätewerte aus Home Assistant: '));
          for(const reading of visible){
            const item=elem('span','brain-energy-reading');item.dataset.energyKind=reading.kind;
            item.append(elem('span','brain-energy-label',reading.label),elem('span','brain-energy-value',reading.value));
            node.append(item);
          }
          if(readings.slice(0,8).some(reading=>reading.kind==='power'&&reading.value<0))
            node.append(elem('span','brain-energy-heading','Vorzeichen laut Quelle; Flussrichtung nicht belegt.'));
          if(more)node.append(elem('span','brain-energy-heading','Weitere Sensoren im Entitätenbereich.'));
        }
      }
      setHidden(node,!visible.length);
    }
    for(const entry of deepMedia.values())entry.update?.();
    deepMediaSiblings?.update(states);
    for(const entry of deepCameras.values())entry.update?.();
    for(const [key,entry] of numericPins){
      const {pin,badge,label,expectedUnit}=entry;
      const row=states?.[key], attrs=row?.attributes, unit=attrs?.unit_of_measurement;
      const raw=typeof row?.state==='string'?row.state.trim():'';
      setData(pin,'nodeGlyph',psEntityGlyph(key,row,expectedUnit));
      const hasUnit=typeof unit==='string'&&!!unit.trim()&&unit.length<=12;
      const hasExpectedUnit=typeof expectedUnit==='string'&&!!expectedUnit;
      const numeric=brainMetricValid(raw,unit);
      // Unitless scoped sensors can have real numeric values; do not infer a
      // missing unit or substitute a value when the known source is unavailable.
      const unitMatches=hasUnit?(!hasExpectedUnit||unit===expectedUnit):unit==null&&!hasExpectedUnit;
      const valid=unitMatches&&numeric&&!attrs?.restored&&!attrs?.assumed_state;
      const knownNumeric=entry.knownNumeric||hasUnit||hasExpectedUnit||valid;
      entry.knownNumeric=knownNumeric;
      const value=valid?metricText(Number(raw))+(hasUnit?' '+unit:''):knownNumeric?'—':'';
      const full=label+(valid?' · '+value:knownNumeric?' · Messwert nicht verfügbar':'');
      if(badge.textContent!==value)badge.textContent=value;
      setHidden(badge,!value);
      if(pin.title!==full)pin.title=full;
      const accessible=full+': Verlauf anzeigen';
      if(pin.getAttribute('aria-label')!==accessible)pin.setAttribute('aria-label',accessible);
    }
    for(const [key,{pin,badge,value,label,dimmable}] of lightRows){
      // A new input badge is presentation-only and only reads the exact
      // existing local State while the original member admission remains.
      const entry=lightRows.get(key),inputScoped=entry?.inputScoped===true;
      if(inputScoped&&!scopedConcrete.has(key))entry.inputRetired=true;
      const sample=inputScoped?(!entry.inputRetired?Object.getOwnPropertyDescriptor(states??{},key)?.value:null):states?.[key];
      const admittedSample=inputScoped&&Object.getOwnPropertyDescriptor(sample??{},'entity_id')?.value!==key?null:sample;
      const {state,text}=brainLightReport(admittedSample,dimmable);
      if(value.textContent!==text)value.textContent=text;
      setHidden(value,!state);
      if(badge.textContent!==text)badge.textContent=text;
      setHidden(badge,!state);
      if(dimmable)setData(pin,'lightState',state||null);
      else{
        // The new input may classify an outlet only from that SAME admitted
        // sample; never reread the map after scope loss or invalid State.
        setData(pin,'nodeGlyph',inputScoped?(state?psEntityGlyph(key,admittedSample):'switch'):outletGlyph(key,states));
        setData(pin,'switchState',state||null);
      }
      const full=text?label+' · '+text:label;
      if(pin.title!==full){pin.title=full;pin.setAttribute('aria-label',full);}
    }
    for(const [key,value] of deviceStateRows){
      const cover=scopedCovers.find(row=>row.entity===key);
      const sample=Object.hasOwn(states??{},key)?states[key]:null;
      const label=(Object.getOwnPropertyDescriptor(sample??{},'entity_id')?.value===key?(cover?psCoverReport(cover,sample):brainLightReport(sample,key.startsWith('light.')).text):'')||'Nicht verfügbar';
      if(value.textContent!==label)value.textContent=label;
    }
    // The marker and manual associations share the same exact current
    // State witness. No missing/foreign sample can light a manual edge.
    const manualState=id=>{
      try{
        const data=(object,key)=>{
          const field=Object.getOwnPropertyDescriptor(object,key);
          return field&&Object.hasOwn(field,'value')?field.value:undefined;
        };
        if(!states||typeof states!=='object'||Array.isArray(states))return null;
        const row=data(states,id);
        if(!row||typeof row!=='object'||Array.isArray(row))return null;
        const entity_id=data(row,'entity_id'),value=data(row,'state'),attrs=data(row,'attributes');
        if(!attrs||typeof attrs!=='object'||Array.isArray(attrs))return null;
        const flags=Object.create(null);
        for(const key of ['restored','assumed_state']){
          const field=Object.getOwnPropertyDescriptor(attrs,key);
          if(field){
            if(!Object.hasOwn(field,'value'))return null;
            flags[key]=field.value;
          }else if(key in attrs)return null;
        }
        // Validate the witnessed data values, not a second read of the row.
        return (value==='on'||value==='off')&&brainStrictPathState({entity_id,state:value,attributes:flags},id,value)?value:null;
      }catch{return null;}
    };
    const manualModeState=manual?manualState(manual.helper):null;
    if(manual){
      const state=manualModeState;
      const label='Manueller Modus · '+(state==='on'?'Ein':state==='off'?'Aus':'Nicht verfügbar');
      const pin=[...regions.querySelectorAll('[data-brain-key]')].find(item=>item.dataset.brainKey===manual.helper);
      if(pin&&pin.title!==label){pin.title=label;pin.setAttribute('aria-label',label);
        const caption=pin.querySelector('.brain-rule-node-caption');if(caption)caption.textContent=label;}
    }
    const manualPairs=!stage.hasAttribute('data-brain-coverage-map')&&manual&&manualStatus.isConnected&&manualModeState==='on'?
      currentNodes.filter(node=>manual.targets.has(node.key)&&manualState(node.key)==='on')
        .map(node=>[manual.helper,node.key]):[];
    scene?.setManualEdges(manualPairs);
    setHidden(manualStatus,!manualPairs.length);
    if(manualPairs.length){
      const text='Manueller Modus · '+manualPairs.length+' zugeordnete Leuchte(n) an. Kein Nachweis, wodurch sie eingeschaltet wurden.';
      if(manualStatus.textContent!==text)manualStatus.textContent=text;
    }
    refreshOverviewPresence();if(typeof refreshReportedRunning==='function')refreshReportedRunning(states);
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
      pulses.set(node.key,setTimeout(()=>{scene?.pulseLive(node.key,false);pulses.delete(node.key);refreshLegend();},1450));
    }
    refreshLegend();
  };
  return {
    showZone,showOverview,captureFailedDrillOverview,recoverFailedDrillOverview,updateSensors,updateZoneLabels,showObservedOverviewActivity,clearObservedOverviewActivity,clearConfiguredNextTime,refreshRuleOperation,
    captureMiniZoneCameraPose,prepareMiniZoneCameraArrival,zoneCameraReturn,
    refreshMedia(){for(const entry of deepMedia.values())entry.update?.();},
    refreshZoneControl(){
      const jump=controls.querySelector('[data-ps-embedded-zone-control]');
      if(jump)syncEmbeddedZoneReturn(jump,zone?.key);
    },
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
      const lux=returnContext?.lux&&brainLuxConditionBindings(matches[0],inlineRuleParameters).find(row=>
        row.helper===returnContext.helper&&row.path===path&&row.sensor===returnContext.lux.sensor&&row.bound===returnContext.lux.bound&&
        row.configRevision===returnContext.lux.configRevision&&row.bindingRevision===returnContext.lux.bindingRevision);
      const percent=returnContext?.percent&&brainPercentTriggerBindings(matches[0],inlineRuleParameters).find(row=>
        row.helper===returnContext.helper&&row.path===path&&row.configRevision===returnContext.percent.configRevision&&
        row.bindingRevision===returnContext.percent.bindingRevision);
      showRule(matches[0],null,null,exact?path:null);
      if(!returnContext)scene?.frameScope();
      const legacy=returnContext?.legacy===true&&legacyAfterrun(entity)?.entity===returnContext.helper;
      if(exact||legacy||lux||percent){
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
        if(lux||percent){
          const key=lux?'helper:'+lux.helper:percent.helper;
          const pin=[...regions.querySelectorAll('[data-node-type="helper"]')].find(el=>el.dataset.brainKey===key);
          pin?.focus({preventScroll:true});pin?.scrollIntoView({block:'nearest'});return !!pin;
        }
        index.open=true;
        const row=[...list.querySelectorAll('[data-brain-list-step]')].find(item=>item.dataset.brainListStep==='branch:'+path);
        const open=[...(row?.querySelectorAll('[data-brain-helper]')??[])].find(el=>el.dataset.brainHelper===returnContext.helper);
        open?.focus({preventScroll:true});open?.scrollIntoView({block:'nearest'});
      }
      return returnContext?!!exact:true;
    },
    refreshOverviewRuleLink(){if(!embedded&&!observePaths&&typeof readOverviewRulePair==='function'&&scene?.scope?.spatialOverview===true&&
      view.dataset.brainLevel==='overview'&&!view.hidden)scene.draw();},
    refreshCurrentStockEffect(){if(typeof readCurrentStockEffect==='function'&&!embedded&&scene&&view.dataset.brainLevel==='rule')highlight();},
    refreshCurrentStockWaiting(){if(typeof readCurrentStockWaiting==='function'&&!embedded&&!observePaths&&inlineEntityDetailsMode==='stock-direct'&&scene&&view.dataset.brainLevel==='rule')highlight();},
    historicalSelectionCurrent(anchor,run){
      return !!run&&zone?.key===anchor&&selected?.entity===run.rule&&!selectedSensor&&!selectedDevice&&
        view.dataset.brainLevel==='rule'&&receipt?.anchor===anchor&&receipt.live===false&&receipt.run===run;
    },
    showAttestedStep(anchor,run,live=false){
      if(zone?.key!==anchor||!run)return false;
      const rule=rules.find(item=>item.entity===run.rule);
      if(!rule||(rule.steps??[]).every(step=>step.path!==run.action_path))return false;
      receipt={anchor,live,run};scene?.setVerifiedRoute(anchor,live);showRule(rule);
      return true;
    },
    showRun(anchor,live,run=null,options={}){
      const detailKey=value=>selected&&value?.anchor===zone?.key&&value?.run?.rule===selected.entity?
        [value.run.input,value.run.action_path,value.run.resolved_targets??[]]:null;
      const changed=JSON.stringify(detailKey(receipt))!==JSON.stringify(detailKey({anchor,run}));
      const scopedObserved=live===true&&options.scopedObserved===true&&Number.isFinite(options.until)&&options.until>performance.now();
      receipt={anchor,live,run,...(scopedObserved?{scopedObserved,until:options.until}:{})};scene?.setVerifiedRoute(anchor,live);
      if(changed&&!selectedSensor)drawLevel(false);else highlight();
    },
    showOverviewActivePaths(rows,publication=null){
      if(zone||!overviewRows.size)return;
      let current=false;try{current=rows instanceof Map&&!doc.hidden&&doc.visibilityState!=='hidden'&&Object.isFrozen(publication)&&publication?.current()===true;}catch{}
      if(!current)rows=null;
      for(const [key,entry] of overviewRows){
        const value=rows?.get(key),count=Number.isInteger(value)&&value>=0?value:null;
        const text=count===null?'Aktive Pfade nicht bestätigt':count===0?'Kein belegter aktueller Pfad':
          count===1?'1 belegter aktueller Pfad':count+' belegte aktuelle Pfade';
        entry.currentPath.hidden=false;
        if(entry.currentPath.textContent!==text)entry.currentPath.textContent=text;
        entry.pin.toggleAttribute('data-overview-current-path',count>0);
        if(entry.currentPath.dataset.proof!==(count===null?'unknown':count?'active':'empty'))
          entry.currentPath.dataset.proof=count===null?'unknown':count?'active':'empty';
      }
      scene?.syncOverviewCurrentProof?.(rows!=null?publication:false);
      refreshLegend();
    },
    beginActivePaths(anchor){
      if(zone?.key!==anchor||doc.hidden||activePathStatus!=='unavailable')return;
      activePathStatus='loading';highlight();
    },
    showActivePaths(anchor,rows,{snapshotHadPaths=!!rows?.length,startup=false}={}){
      if(zone?.key!==anchor||doc.hidden)return false;
      if(!Array.isArray(rows)||rows.length>64){resetActivePaths();highlight();return false;}
      const knownRules=new Set(rules.map(rule=>rule.entity)),seen=new Set();
      const acceptedAt=performance.now(),acceptedWall=Date.now();
      activePaths=[];
      for(const row of rows){
        if(!row||!['input','rule','timer','finishes_at'].every(key=>typeof row[key]==='string')||
          !/^(?:sensor|binary_sensor)\.[a-z0-9_]+$/.test(row.input)||!knownRules.has(row.rule)||
          !/^timer\.[a-z0-9_]+$/.test(row.timer))continue;
        const output=row.light&&!row.switch&&/^light\.[a-z0-9_]+$/.test(row.light)?row.light:
          row.switch&&!row.light&&/^switch\.[a-z0-9_]+$/.test(row.switch)?row.switch:null;
        const expires=Date.parse(row.finishes_at);
        const ruleInterval=brainActiveRuleInterval(latestStates?.[row.rule],row.rule);
        if(!output||!Number.isFinite(expires)||!brainRuleIntervalPredatesTimer(ruleInterval,row.timer_updated))continue;
        const key=JSON.stringify([row.input,row.rule,row.timer,output,expires]);
        if(seen.has(key))continue;
        seen.add(key);
        const timerIdentity=exactPassiveTimerIdentity(row.timer_identity,anchor,row.timer,passiveTimerIdentities);
        const domain=output.split('.')[0];
        const timerProof={updated:row.timer_updated,context:row.timer_context},
          outputProof={updated:row[domain+'_updated'],context:row[domain+'_context']};
        const verifiedTimer=timerIdentity&&timerProof.context===outputProof.context&&
          brainCurrentTimerWitness(latestStates?.[row.timer],row.timer,'active',timerProof.updated,timerProof.context)&&
          brainCurrentTimerWitness(latestStates?.[output],output,'on',outputProof.updated,outputProof.context)&&
          brainStrictPathState(latestStates?.[row.rule],row.rule,'on')?timerIdentity:null;
        activePaths.push({input:row.input,rule:row.rule,timer:row.timer,output,expires,waiting:row.waiting===true,
          timerIdentity:verifiedTimer,timerProof,outputProof,ruleInterval,
          timerMapDeadline:acceptedAt+Math.max(0,Math.min(15000,expires-acceptedWall)),timerMapWithdrawn:false,
          stepNumber:Number.isInteger(row.step_number)&&row.step_number>=1&&row.step_number<=5?row.step_number:null,
          outputStep:typeof row.output_step==='string'
            && /^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(row.output_step)
            && Number(row.output_step.at(-1))+1===row.step_number?row.output_step:null,
          ...(Object.hasOwn(row,'timer_step')&&Object.hasOwn(row,'timer_step_number')&&
            Object.hasOwn(row,'output_step')&&Object.hasOwn(row,'step_number')&&
            typeof row.timer_step==='string'&&/^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(row.timer_step)&&
            Number.isInteger(row.timer_step_number)&&Number(row.timer_step.at(-1))+1===row.timer_step_number&&
            typeof row.output_step==='string'&&/^action\/(?:0\/(?:then|choose\/[0-7]\/sequence)\/)?[0-4]$/.test(row.output_step)&&
            Number.isInteger(row.step_number)&&Number(row.output_step.at(-1))+1===row.step_number&&
            row.timer_step!==row.output_step&&row.timer_step.slice(0,-1)===row.output_step.slice(0,-1)?
            {timerStep:row.timer_step,timerStepNumber:row.timer_step_number}:{}),
          timerMarker:snapshotMarker(latestStates?.[row.timer]),outputMarker:snapshotMarker(latestStates?.[output])});
      }
      activePathsStartup=startup;
      activePathStatus=snapshotHadPaths?'snapshot':'empty';
      activePathsLease=acceptedWall+15000;activePathsDeadline=acceptedAt+15000;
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
    showTopology(anchor,sources,targets){scene?.setConfiguredRoute(anchor,sources,targets);refreshLegend();},
    clearTopology(){scene?.setConfiguredRoute(null);refreshLegend();},
    showMiniAnatomy(presentation,current){
      if(!embedded||!scene||view.dataset.brainLevel!=='zone'||!zone||typeof current!=='function'||!current())return;
      clearSymbolicPaint();miniAnatomy={anchor:zone.key,presentation,current};
      restoreMiniAnatomy();
    },
    showZoneAnatomy(presentation,current){
      const prior=presentation?.symbolicAssignmentOnly===true?overviewSymbolic:overviewAnatomy;
      if(embedded||!scene||view.dataset.brainLevel!=='zone'||!zone||typeof current!=='function'||!current()||!prior?.overviewCurrent?.()||!brainSelectedAnatomyMatches(prior,presentation,zone.key))return false;
      clearSymbolicPaint();miniAnatomy={anchor:zone.key,presentation,current:()=>current()&&prior.overviewCurrent()};restoreMiniAnatomy();return true;
    },
    clearZoneAnatomy(){
      retireSymbolicAssignment();if(embedded)return;overviewAnatomy=null;overviewReadySurface=null;miniAnatomy=null;cancelAnatomyPreparation();delete stage.dataset.anatomyFullyBound;anatomyCheckbox.checked=false;anatomyStatus.hidden=true;delete stage.dataset.anatomyMini;scene?.setAnatomicalSurface(false);applyAnatomicalPalette(null);mapActions.querySelector('.brain-mini-anatomy-status')?.remove();
    },
    pauseCameras(){retireSymbolicAssignment();presenceArrival.clear();withdrawDenseCoverage();finishDeviceListFocus();for(const entry of deepCameras.values())entry.suspend?.();},
    dispose(){if(typeof clearReportedRunning==='function')clearReportedRunning();retireSymbolicAssignment();clearCompletedRunCue(false);withdrawDenseCoverage(false);finishDeviceListFocus();closeHitChoice(false);clearPassiveTimers();cancelConfiguredNextExpiry();cancelDetailHistory(quickHistory);cancelDetailHistory(detail);closeAssistant();clearTimeout(registryExpiry);registryGeneration++;stopRegistryWatch?.();ruleComparison?.dispose();ruleComparison=null;cancelSearchFlight();cancelAnatomyPreparation();doc.removeEventListener('visibilitychange',clearOnHidden);if(nativeQuickPeek){doc.removeEventListener('scroll',quickPeekScroll,true);if(scope!==doc)scope.removeEventListener('scroll',quickPeekScroll,true);}presenceArrival.dispose();clearTimeout(countdownTick);resetActivePaths();clearPulses();clearDeepMedia();clearCameras();scene?.destroy();detachStyle();view.remove();},
  };
}

/* Keep real extrema per time bucket, and never connect across a recorded gap. */
function nativeNumericHistoryValue(row,unit){
  const value=typeof row?.s==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.s.trim())?Number(row.s):NaN;
  return Number.isFinite(value)&&row.a?.unit_of_measurement===unit&&!row.a?.restored&&!row.a?.assumed_state?value:null;
}
export function summarizeNativeHistory(rows,unit,start,end){
  if(!Array.isArray(rows)||rows.length>10000||!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(end-start)||end<=start)return null;
  const ordered=rows.filter(row=>row&&Number.isFinite(row.lu)&&row.lu>=start&&row.lu<=end)
    .sort((a,b)=>a.lu-b.lu);
  const measured=[];
  let lo=Infinity,hi=-Infinity,run=0,gap=false,hasRejectedReports=false;
  for(const row of ordered){
    const value=nativeNumericHistoryValue(row,unit);
    if(value===null){gap=true;hasRejectedReports=true;continue;}
    if(gap){run++;gap=false;}
    lo=Math.min(lo,value);hi=Math.max(hi,value);
    measured.push({t:row.lu,value,run});
  }
  // Multiple different measurements at the same final Recorder timestamp
  // have no unique latest value. Preserve all measured points and counts.
  const final=measured.at(-1),ambiguousEndpoint=!!final&&measured.some(sample=>sample.t===final.t&&sample.value!==final.value);
  if(measured.length<=256)return {samples:measured,lo,hi,count:measured.length,hasRejectedReports,ambiguousEndpoint};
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
  return {samples:measured.filter(sample=>keep.has(sample)),lo,hi,count:measured.length,hasRejectedReports,ambiguousEndpoint};
}

/* Use the exact same measurement notation for the chart endpoints and
 * summaries; compact endpoint geometry and the detailed precision stay intact. */
function formatHistoryNumber(value,number){
  const abs=Math.abs(value);
  return abs>=1e9||abs>0&&abs<.001?value.toExponential().replace('.',','):number.format(value);
}
function formatHistoryMeasurement(value,unit,number){
  return formatHistoryNumber(value,number)+(unit?' '+unit:'');
}
export function describeNativeHistory(history,unit){
  if(!history?.count||!Number.isFinite(history.lo)||!Number.isFinite(history.hi))return '';
  const number=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:15});
  const measurement=value=>formatHistoryMeasurement(value,unit,number);
  return (history.count===1?'Eine passende Messwert-Aufzeichnung.':history.count+' passende Messwert-Aufzeichnungen.')+
    (history.lo===history.hi?' Aufgezeichneter Wert: '+measurement(history.lo)+'.':
      ' Aufgezeichnete Spanne: '+measurement(history.lo)+' bis '+measurement(history.hi)+'.')+
    (history.hasRejectedReports?' Weitere Aufzeichnungen im Zeitraum wurden nicht als passende Messwerte übernommen.':'')+
    (history.ambiguousEndpoint?' Letzter Messzeitpunkt nicht eindeutig.':'')+
    ' Durchgängige Abdeckung nicht belegt.';
}

/* Categorical Recorder timeline: each marker is a recorded report. No
 * inferred time intervals, interpolated values, person or route identity. */
export function summarizeNativeBinaryHistory(rows,kind,start,end){
  if(!Array.isArray(rows)||rows.length>10000||!['motion','occupancy','presence'].includes(kind)||
    !Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(end-start)||end<=start||
    !Number.isFinite(new Date(start*1000).getTime())||!Number.isFinite(new Date(end*1000).getTime()))return null;
  const times=new Map();
  for(const row of rows){
    if(!row||!Number.isFinite(row.lu)||row.lu<start||row.lu>end)continue;
    const a=row.a;
    const state=a?.device_class===kind&&a.unit_of_measurement==null&&!a.restored&&!a.assumed_state&&
      ['on','off'].includes(row.s)?row.s:'unknown';
    const before=times.get(row.lu);
    times.set(row.lu,before!==undefined&&before!==state?'unknown':state);
  }
  if(times.size>512)return null;
  return [...times].sort((a,b)=>a[0]-b[0]).map(([t,state])=>({t,state}));
}
function drawBinaryTimeline(host,rows,entry,start,end,hours,compact){
  const samples=summarizeNativeBinaryHistory(rows,entry.binaryClass,start,end);
  host.replaceChildren();
  if(!samples){host.textContent='Zu viele oder unbestätigte Zustandswerte für diese Ansicht.';return;}
  if(!samples.length){host.textContent='Keine Zustandsaufzeichnungen im Zeitraum.';return;}
  const doc=host.ownerDocument,make=(tag,attrs)=>{
    const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));return node;
  };
  const labels={on:'Ein',off:'Aus',unknown:'Unbekannt'};
  const w=compact?140:320,h=compact?64:126,left=compact?42:66,right=w-8;
  const y=compact?{on:10,off:25,unknown:40}:{on:20,off:52,unknown:84};
  const x=t=>left+(right-left)*(t-start)/(end-start);
  const title='Zustandszeitleiste der letzten '+(hours||6)+' Stunden';
  const chart=make('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':entry.name+' · '+title,
    'data-ps-binary-timeline':'',width:'100%'});
  const time=new Intl.DateTimeFormat('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  for(const state of ['on','off','unknown']){
    const label=make('text',{x:left-4,y:y[state]+3,'text-anchor':'end',fill:'currentColor','font-size':compact?8:11});
    label.textContent=labels[state];chart.append(label,make('line',{x1:left,x2:right,y1:y[state],y2:y[state],stroke:'currentColor','stroke-opacity':'.18'}));
  }
  for(const {t,state} of samples){
    const attrs={cx:x(t),cy:y[state],r:compact?1.8:3,'data-state':state,'data-time':t,stroke:'currentColor',
      fill:state==='on'?'#299487':state==='off'?'currentColor':'none'};
    if(state==='unknown')attrs['stroke-dasharray']='1 1';
    const marker=make('circle',attrs),tip=make('title',{});
    tip.textContent=time.format(t*1000)+' · '+labels[state];marker.append(tip);chart.append(marker);
  }
  for(const [t,align] of [[start,'start'],[end,'end']]){
    const label=make('text',{x:x(t),y:compact?58:113,'text-anchor':align,fill:'currentColor','font-size':compact?7:10});
    label.textContent=compact?new Date(t*1000).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'}):time.format(t*1000);
    chart.append(label);
  }
  const note=doc.createElement('span');note.className='ps-inline-history-stamp';
  const last=samples.at(-1),counts={on:0,off:0,unknown:0};
  for(const {state} of samples)counts[state]++;
  note.textContent='Aufzeichnungen: '+counts.on+' Ein · '+counts.off+' Aus · '+counts.unknown+' unbekannt. Letzte: '+
    time.format(last.t*1000)+' · '+labels[last.state]+'. Zeiten dazwischen bleiben offen.';
  host.append(chart,note);
}

// Only add/remove the ID owned by a chart or cursor; any other description
// remains in place even across asynchronous redraw, cancellation and revoke.
let historyDescriptionSequence=0;
function historyDescriptionToken(button,id,present){
  if(!button||!id)return;
  const tokens=(button.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean);
  const next=present?(tokens.includes(id)?tokens:[...tokens,id]):tokens.filter(token=>token!==id);
  if(next.join(' ')===tokens.join(' '))return;
  if(next.length)button.setAttribute('aria-describedby',next.join(' '));else button.removeAttribute('aria-describedby');
}
function mountHistoryDescription(host,button,text){
  if(!button)return;
  const note=host.ownerDocument.createElement('span');
  do{note.id='ps-history-summary-note-'+(++historyDescriptionSequence);}while(button.getRootNode().getElementById?.(note.id));
  note.hidden=true;note.dataset.psHistorySummaryNote='';note.textContent=text;
  // Stay in the named button's shadow tree, but outside a Recorder status
  // region so inserting this hidden description does not duplicate its update.
  button.append(note);historyDescriptionToken(button,note.id,true);
  host.clearHistorySummary=()=>{
    historyDescriptionToken(button,note.id,false);note.remove();delete host.clearHistorySummary;
  };
}

/* Compact historical view; same bounded samples/gap handling as the detail view. */
export function drawCompactSensorHistory(host, rows, entry, start, end, onCursorReady=null, reportedOnly=false){
  host.clearHistorySummary?.();
  if(entry.binaryClass)return drawBinaryTimeline(host,rows,entry,start,end,6,true);
  const data=summarizeNativeHistory(rows,entry.unit,start,end);
  host.replaceChildren();
  if(!data){host.textContent='Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.';return;}
  if(!data.samples.length){host.textContent='Keine passenden Messwerte';return;}
  const {samples,lo,hi,ambiguousEndpoint}=data,doc=host.ownerDocument;
  const make=(tag,attrs)=>{const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));return node;};
  const directReports=reportedOnly===true;
  const describe=host.closest('button'),summary=describeNativeHistory(data,entry.unit)+
    (directReports?' Nur aufgezeichnete Messpunkte; keine interpolierten Werte.':'');
  const chart=make('svg',describe?{viewBox:'0 0 240 86',role:'presentation','aria-hidden':'true'}:
    {viewBox:'0 0 240 86',role:'img','aria-label':summary});
  const last=samples.at(-1),number=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:10}),
    value=formatHistoryNumber(last.value,number),measurement=formatHistoryMeasurement(last.value,entry.unit,number);
  // The endpoint is the last attested Recorder sample, not the current HA
  // state or the end of the requested time window. Give its label room on the
  // right without stretching a sparse chart or interpolating a trailing gap.
  let endpoint=null,split=false,labelWidth=0;
  const left=43,maxRight=231;let right=maxRight;
  host.append(chart);
  if(!ambiguousEndpoint){
    endpoint=make('text',{'data-ps-history-end-label':'',fill:'var(--ps-accent-ink,#fff)','font-size':12,
      'font-weight':700,'font-family':'system-ui,sans-serif'});
    split=measurement.length>15&&entry.unit;
    if(split){
      for(const text of [value,entry.unit]){const part=make('tspan',{});part.textContent=text;endpoint.append(part);}
    }else endpoint.textContent=measurement;
    chart.append(endpoint);
    const measured=split?Math.max(...Array.from(endpoint.children,part=>part.getComputedTextLength?.()||part.textContent.length*8)):
      endpoint.getComputedTextLength?.()||measurement.length*8;
    labelWidth=Math.min(100,Math.max(24,Math.ceil(measured)+5));
    const position=(last.t-start)/(end-start);
    right=position>0?Math.max(left+12,Math.min(maxRight,left+(234-left-7-labelWidth)/position)):maxRight;
    // Long rare values/units stay inside the SVG; preserve every character in
    // the exact visible timestamped stamp even if the inline label needs fit.
    const endpointWidth=labelWidth-5;
    if(measured>endpointWidth){
      for(const part of split?Array.from(endpoint.children):[endpoint]){
        if((part.getComputedTextLength?.()||part.textContent.length*8)>endpointWidth){part.setAttribute('textLength',endpointWidth);part.setAttribute('lengthAdjust','spacingAndGlyphs');}
      }
    }
    endpoint.remove();
  }
  const scale=Math.max(1,Math.abs(lo),Math.abs(hi)),span=hi/scale-lo/scale,pad=Math.max(span*.10,.01/scale);
  const x=t=>left+(right-left)*(t-start)/(end-start),y=v=>63-54*(v/scale-lo/scale+pad)/(span+2*pad);
  const tick=(text,left,top,align)=>{
    const label=make('text',{x:left,y:top,'text-anchor':align,fill:'currentColor','font-size':11,
      'font-family':'system-ui,sans-serif'});label.textContent=text;chart.append(label);
  };
  const line=(x1,y1,x2,y2)=>chart.append(make('line',{x1,y1,x2,y2,stroke:'currentColor','stroke-opacity':.25}));
  const valueFmt=new Intl.NumberFormat('de-DE',{maximumSignificantDigits:5,notation:'compact'});
  const timeFmt=new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit'});
  for(const value of lo===hi?[lo]:[hi,lo]){
    const pos=y(value);line(left,pos,right,pos);tick(valueFmt.format(value),38,pos+3,'end');
  }
  line(left,9,left,65);line(left,65,right,65);
  tick(timeFmt.format(start*1000),left,80,'start');tick(timeFmt.format(end*1000),right,80,'end');
  let previous=-1,d='';
  for(const sample of samples){
    const {t,value,run}=sample,cx=x(t),cy=y(value);
    if(!directReports){d+=(previous===run?'L':'M')+cx+' '+cy+' ';previous=run;}
    if(ambiguousEndpoint||sample!==last)chart.append(make('circle',{cx,cy,r:1.6,fill:'currentColor',
      ...(directReports?{'data-ps-history-recorded-point':'','data-time':t,'data-value':value}:{})}));
  }
  // The direct selected read is a set of actual Recorder observations, not
  // a reconstructed continuous value or interpolated history.
  if(!directReports)chart.append(make('path',{class:'brain-native-history-curve',d,fill:'none',stroke:'currentColor','stroke-width':1.7}));
  if(endpoint){
    const cx=x(last.t),cy=y(last.value),labelX=cx+7,labelY=Math.min(split?47:59,Math.max(13,cy+4));
    chart.append(make('circle',{cx,cy,r:3.3,fill:'var(--ps-brand-violet,#6747AE)',stroke:'var(--secondary-background-color,var(--ps-soft,#eef4f7))',
      'stroke-width':1.3,'data-ps-history-end-point':'','data-time':last.t,'data-value':last.value}));
    endpoint.setAttribute('x',labelX);endpoint.setAttribute('y',labelY);
    if(split)Array.from(endpoint.children).forEach((part,index)=>{part.setAttribute('x',labelX);part.setAttribute('dy',index?12:0);});
    chart.append(make('rect',{x:labelX-3,y:labelY-11,width:labelWidth+2,height:split?28:16,rx:4,
      fill:'var(--ps-brand-violet,#6747AE)',stroke:'var(--ps-brand-violet,#6747AE)','stroke-width':.8,
      'data-ps-history-end-balloon':''}),endpoint);
  }
  const stamp=doc.createElement('span');stamp.className='ps-inline-history-stamp';
  const recorded=formatHistoryMeasurement(last.value,entry.unit,new Intl.NumberFormat('de-DE',{maximumSignificantDigits:15}));
  if(directReports){
    const laterGap=rows.some(row=>row&&Number.isFinite(row.lu)&&row.lu>last.t&&row.lu<=end&&nativeNumericHistoryValue(row,entry.unit)===null);
    stamp.setAttribute('data-time',String(last.t));
    stamp.textContent=(ambiguousEndpoint?'Letzter Messzeitpunkt nicht eindeutig':'Letzter gültiger Messwert: '+recorded)+' · '+
      new Date(last.t*1000).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})+
      (laterGap?' · Spätere Aufzeichnung nicht auswertbar.':'')+
      (samples.length<data.count?' · Ausgewählte Messpunkte: '+samples.length+' von '+data.count+'.':'');
  }else stamp.textContent=(ambiguousEndpoint?'Letzter Messzeitpunkt nicht eindeutig':'Letzte Aufzeichnung: '+recorded)+' · '+new Date(last.t*1000).toLocaleString('de-DE',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  host.append(stamp);mountHistoryDescription(host,describe,summary);
  // Current HA State is always a separate reading in the direct view.
  if(directReports)return null;
  // Only an explicitly participating numeric card receives a transient exact
  // point lookup. Ambiguous duplicate timestamps and recorded gaps never
  // become a value, even if a valid sample at the same time was plotted.
  if(typeof onCursorReady==='function'){
    const exact=new Map();
    for(const row of rows){
      if(!row||!Number.isFinite(row.lu)||row.lu<start||row.lu>end)continue;
      const value=nativeNumericHistoryValue(row,entry.unit);
      if(exact.has(row.lu)&&exact.get(row.lu)!==value)exact.set(row.lu,null);
      else if(!exact.has(row.lu))exact.set(row.lu,value);
    }
    const times=[...new Set(samples.map(sample=>sample.t).filter(t=>exact.get(t)!=null))];
    // Keep only sorted timestamp/value pairs, not a second copy of the raw
    // response or a Map entry per point. Generic gallery cards may be numerous.
    const lookup=new Float64Array(exact.size*2);let offset=0;
    for(const t of [...exact.keys()].sort((a,b)=>a-b)){lookup[offset++]=t;lookup[offset++]=exact.get(t)??NaN;}
    exact.clear();
    const valueAt=t=>{
      let low=0,high=lookup.length/2-1;
      while(low<=high){const mid=(low+high)>>>1,at=lookup[mid*2];
        if(at===t)return Number.isFinite(lookup[mid*2+1])?lookup[mid*2+1]:null;
        if(at<t)low=mid+1;else high=mid-1;
      }return null;
    };
    const layer=make('g',{'data-ps-history-cursor-layer':'','aria-hidden':'true','pointer-events':'none'});
    const note=doc.createElement('span');note.className='ps-inline-history-cursor-note';
    note.dataset.psHistoryCursorNote='';
    const paint=t=>{
      layer.remove();note.remove();layer.replaceChildren();
      historyDescriptionToken(describe,note.id,false);
      if(!Number.isFinite(t)||!chart.isConnected)return;
      const value=valueAt(t),known=value!=null;
      if(t>=start&&t<=end){
        const cx=x(t);
        layer.append(make('line',{x1:cx,x2:cx,y1:9,y2:65,stroke:'currentColor','stroke-width':1.4,'stroke-dasharray':'3 2','data-ps-history-cursor-line':'','data-time':t}));
        if(known)layer.append(make('circle',{cx,cy:y(value),r:3.6,fill:'none',stroke:'currentColor','stroke-width':1.6,'data-ps-history-cursor-point':'','data-time':t,'data-value':value}));
        chart.insertBefore(layer,chart.querySelector('[data-ps-history-end-point]'));
      }
      note.textContent=known?'Gewählter Messzeitpunkt: '+number.format(value)+(entry.unit?' '+entry.unit:''):'Kein eindeutiger Messwert zu diesem Zeitpunkt.';
      // The generic gallery plot already announces Recorder loading. Keep
      // cursor readouts outside that live region; the single toolbar announces
      // the selected time, and each chart button describes its own exact value.
      if(describe&&host.parentElement===describe&&host.getAttribute('role')==='status')host.after(note);else host.append(note);
      historyDescriptionToken(describe,note.id,true);
    };
    onCursorReady({times,paint,setNoteId:id=>{note.id=id;}});
  }
  // The live number may only be deduplicated if no later/ambiguous record
  // invalidates this final sample. Never infer a live update from a curve.
  const unambiguous=!rows.some(row=>row&&Number.isFinite(row.lu)&&row.lu>=last.t&&row.lu<=end&&
    (row.lu!==last.t||row.a?.unit_of_measurement!==entry.unit||row.a?.restored||row.a?.assumed_state||
      typeof row.s!=='string'||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(row.s.trim())||Number(row.s)!==last.value));
  return !ambiguousEndpoint&&unambiguous?{t:last.t,value:last.value,unit:entry.unit}:null;
}

/* Native Recorder response is rendered locally; explicit missing values split the path. */
export function drawNativeSensorHistory(host, rows, entry, start, end, hours) {
  if(entry.binaryClass)return drawBinaryTimeline(host,rows,entry,start,end,hours,false);
  const doc=host.ownerDocument, svg=(tag,attrs)=>{
    const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    return node;
  };
  const history=summarizeNativeHistory(rows,entry.unit,start,end);
  if(!history||!Number.isFinite(new Date(start*1000).getTime())||!Number.isFinite(new Date(end*1000).getTime())){
    host.textContent='Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.';return;
  }
  const {samples,lo,hi,count,ambiguousEndpoint}=history;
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
  describe.textContent='Zeitraum in Ortszeit: '+exactTime.format(start*1000)+' bis '+exactTime.format(end*1000)+'. '+describeNativeHistory(history,entry.unit);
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
  const measurement=value=>formatHistoryMeasurement(value,entry.unit,detailNumber);
  for(const value of lo===hi?[lo]:[lo,hi]){
    const pos=y(value),abs=Math.abs(value);
    const text=abs>=1e5||abs>0&&abs<.001?value.toExponential(2).replace('.',','):compact.format(value);
    const label=caption(text,left-6,pos+4,'end');label.setAttribute('data-axis-value',String(value));
    grid.append(line(left,pos,right,pos,.16),label);
  }
  chart.append(grid);
  const last=samples.at(-1);
  let previous=-1,d='',endpoint=null;
  for(const sample of samples){
    const {t,value,run}=sample;
    d+=(previous===run?'L':'M')+x(t)+' '+y(value)+' ';previous=run;
    const lastUnique=!ambiguousEndpoint&&sample===last;
    const dot=svg('circle',{cx:x(t),cy:y(value),...(lastUnique?{r:3.3,fill:'var(--ps-brand-violet,#6747AE)',
      stroke:'var(--secondary-background-color,var(--ps-soft,#eef4f7))','stroke-width':1.3,
      'data-ps-history-end-point':'','data-time':t,'data-value':value}:{r:2.6,fill:'currentColor'})});
    const title=svg('title',{});title.textContent=exactTime.format(t*1000)+' · '+measurement(value);
    dot.append(title);if(lastUnique)endpoint=dot;else chart.append(dot);
  }
  chart.append(svg('path',{class:'brain-native-history-curve',d,fill:'none',stroke:'#299487','stroke-width':2.5}));
  if(endpoint)chart.append(endpoint);
  const valuesText=doc.createElement('p');
  valuesText.className='brain-history-summary';
  valuesText.textContent=(lo===hi?'Aufgezeichneter Wert: '+measurement(lo):
    'Aufgezeichnete Spanne: '+measurement(lo)+' bis '+measurement(hi))+' · fehlende Werte bleiben offen.'+
    (samples.length<count?' Verdichtet: '+samples.length+' von '+count+' Messpunkten angezeigt.':'');
  // The last measured point survives sampling; a trailing gap isn't a reading.
  const lastDate=new Date(last.t*1000);
  const recent=doc.createElement('p'),value=doc.createElement('strong'),when=doc.createElement('time');
  recent.className='brain-history-last';
  value.textContent=measurement(last.value);
  when.setAttribute('datetime',lastDate.toISOString());when.textContent=exactTime.format(lastDate);
  if(ambiguousEndpoint)recent.append('Letzter Messzeitpunkt nicht eindeutig · ',when);
  else recent.append('Zuletzt aufgezeichnet: ',value,' · ',when);
  host.replaceChildren(recent,chart,valuesText);
}
