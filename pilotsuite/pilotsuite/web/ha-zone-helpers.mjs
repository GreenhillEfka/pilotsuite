// Zone management reuses the loaded registry links and the existing zone cards.
// Only a matching HA preview can expose the separate, single-use create step.
import {exchange} from './ha-actions.mjs';
import {isDerivedOrigin} from './ha-profile.mjs';

const kinds={
  presence:{title:'Sammelsensor · Präsenz',domain:'binary_sensor',unit:null},
  presence_helper:{title:'Anwesenheitshelfer',domain:'input_boolean',unit:null},
  lux:{title:'Sammelsensor · Helligkeit',domain:'sensor',unit:'lx',device:'illuminance'},
  temperature:{title:'Sammelsensor · Temperatur',domain:'sensor',device:'temperature'},
  humidity:{title:'Sammelsensor · Luftfeuchte',domain:'sensor',unit:'%',device:'humidity'},
  timer:{title:'Timer',domain:'timer',unit:'min',min:1,max:1440},
  duration:{title:'Nachlauf',domain:'input_number',unit:'min',min:0,max:1440},
  threshold:{title:'Lichtschwelle',domain:'input_number',unit:'lx',min:1,max:200000},
  brightness:{title:'Helligkeit',domain:'input_number',unit:'%',min:1,max:100},
  scene:{title:'Lichtszene vorbereiten',domain:'scene',unit:null}
};
const methods={min:'Minimum',max:'Maximum',mean:'Mittelwert',median:'Median'};
const states=new Map([['unknown','Unbekannt'],['unavailable','Nicht verfügbar'],['on','Ein'],['off','Aus']]);
const errors=new Map([
  ['room_pilot_read_only','Lesender Raum-Pilot aktiv. Zonen-Konfiguration nicht freigegeben. Pilot bewusst beenden und neu auswählen.'],
  ['helper_exists','Dieser Helfer ist bereits vorhanden. Bitte prüfe ihn in Home Assistant.'],
  ['helper_unavailable','Home Assistant kann diesen Helfer derzeit nicht bereitstellen.'],
  ['selection_expired','Die Zonenauswahl ist veraltet. Bitte aktualisiere die Zone.'],
  ['invalid_request','Bitte prüfe Auswahl, Einheit und Wertebereich.'],
  ['expired','Die Vorschau ist abgelaufen. Bitte erneut prüfen.'],
  ['owner_required','Nur das HA-Eigentümerkonto kann Helfer anlegen.'],
  ['admin_required','Home Assistant benötigt ein Administratorkonto.']
]);
const text=s=>typeof s==='string'&&s.trim()!=='';
function unique(rows,key){
  const found=new Map();
  for(const row of rows)found.set(row[key],found.has(row[key])?null:row);
  return found;
}
function members(zone,view){
  const rows=zone.input.deviceContent.entity_metadata;
  const byId=unique(rows,'entity_id'),byMember=unique(rows,'member_id');
  const links=unique(zone.input.scopeAliasInput.preparation.registry_member_links,'member_id');
  const local=new Map();
  for(const {row,value} of Object.values(view.groups).flat()){
    const {entity_id:id,member_id:member}=row,link=links.get(member);
    if(row.snapshot_id!==zone.scope.snapshot_id||id===zone.scope.anchor||!text(id)||!id.startsWith(row.domain+'.')||
       byId.get(id)!==row||byMember.get(member)!==row||link?.entity_id!==id||
       link.stock_member!==value||value?.id!==id||link.registry_row?.entity_id!==id||
       member!=='registry:'+link.registry_row.id||!link.registry_row.labels?.includes(zone.scope.tag))continue;
    local.set(row,value);
  }
  return local;
}
const grouped=(zone,row)=>['group','min_max'].includes(zone.platforms?.get(row.member_id));
const helperTypes=new Map([['timer','Timer'],['input_number','Zahlenhelfer'],['input_boolean','Schalthelfer'],['input_select','Auswahlhelfer']]);
const entityTypes=new Map([['sensor','Sensoren'],['binary_sensor','Binärsensoren'],['scene','Szenen'],['script','Skripte'],
  ['light','Licht'],['media_player','Mediengeräte'],['switch','Schalter'],['climate','Klima'],['camera','Kameras'],
  ['cover','Beschattung'],['fan','Lüfter'],['number','Zahlenwerte'],['select','Auswahl'],['humidifier','Luftfeuchte'],['vacuum','Saugroboter']]);

// Only group already admitted rows for display. Keep the original entry and its device binding intact.
export function zoneSections(zone,entries,helpersOnly=false){
  const sections=new Map();
  for(const entry of entries){
    const {row,value}=entry,d=row.domain;
    const aggregate=(d==='sensor'||d==='binary_sensor')&&grouped(zone,row);
    let label=aggregate?'Sammelsensoren':helperTypes.get(d);
    if(!label&&helpersOnly)continue;
    label??=entityTypes.get(d)??d;
    if(d==='input_number'||d==='sensor'||d==='number')label+=' · '+(text(value.unit)?value.unit:'ohne Einheit');
    if(!sections.has(label))sections.set(label,[]);
    sections.get(label).push(entry);
  }
  return sections;
}
function matches(spec,row){
  return row.domain===spec.domain&&(row.domain==='binary_sensor'?
    ['motion','occupancy','presence'].includes(row.device_class):row.device_class===spec.device);
}
function suitable(spec,row,value){
  if(spec===kinds.scene)return row.domain==='light'&&/^light\.[a-z0-9_]+$/.test(row.entity_id);
  return matches(spec,row)&&(row.domain==='binary_sensor'||
    (spec.device==='temperature'?['°C','°F'].includes(value.unit):value.unit===spec.unit));
}
function available(value){
  if(value.id.startsWith('light.')||value.id.startsWith('binary_sensor.'))return ['on','off'].includes(value.state);
  const {numeric:n,state,unit}=value;
  if(!text(state)||!Number.isFinite(n)||Number(state)!==n)return false;
  if(unit==='%')return n>=0&&n<=100;
  if(unit==='lx')return n>=0;
  return unit==='°C'?n>=-273.15:unit==='°F'&&n>=-459.67;
}
function report(zone,row,value){
  const name=row.label===row.entity_id?'':row.label+' · ';
  const area=zone.parts?.get(row);
  const reading=states.get(value.state)??zone.cardReadings?.get(row)??
    (text(value.state)?value.state+(text(value.unit)?' '+value.unit:''):'Keine Meldung');
  const level=row.domain==='light'&&value.state==='on'&&Number.isInteger(value.brightnessPct)?' · '+value.brightnessPct+' %':'';
  return name+row.entity_id+' · '+reading+level+(text(area)?' · Teilbereich '+area:'');
}

// Keep an explicitly assigned room reference or anchor separate from a group.
// A broken assignment is not evidence that a replacement is needed.
function reference(zone,local,key){
  const {preparation:p,presenceAnchor:a,areaMeasurements:area}=zone.input.scopeAliasInput;
  if(key==='presence'){
    const anchor=p.anchor_registry_row,alias=a?.alias;
    if(!anchor||anchor!==a?.anchor_registry_row||alias?.entity_id!==p.scope.anchor||
       alias.member_id!=='registry:'+anchor.id)return {caption:'Zonenanker · Zuordnung offen',hold:true,unresolved:true};
    const group=grouped(zone,alias);
    const state=a.record?.snapshot_id===p.scope.snapshot_id&&a.record.entity?.entity_id===p.scope.anchor?
      a.record.entity.state:null;
    return {caption:'Zonenanker · '+(group?'Sammelsensor · ':'')+alias.entity_id+' · '+(states.get(state)??'Meldung offen'),
      hold:group||!['on','off'].includes(state)};
  }
  if(key==='lux')return {};
  const spec=kinds[key],prefix='Raumreferenz '+(key==='temperature'?'Temperatur':'Luftfeuchte')+' · ';
  const d=area?.declaration,field=key+'_entity_id';
  if(!area)return {caption:prefix+'keine Angabe'};
  const open={caption:prefix+'Zuordnung offen',hold:true};
  if(!text(d?.area_id)||!['zone_id','revision','snapshot_id'].every(k=>d.scope?.[k]===p.scope[k]))return open;
  if(!Object.hasOwn(d,field))return {caption:prefix+'keine Angabe'};
  if(d[field]===null)return {caption:prefix+'nicht eingerichtet'};
  const row=[...local.keys()].find(r=>r.entity_id===d[field]);
  if(!row||!matches(spec,row)||!Array.isArray(area.reporter_metadata))return open;
  const reports=area.reporter_metadata.filter(r=>r.entity_id===row.entity_id||r.member_id===row.member_id);
  const [m]=reports;
  if(reports.length!==1||m.entity_id!==row.entity_id||m.member_id!==row.member_id||
    m.area_id!==d.area_id||m.snapshot_id!==p.scope.snapshot_id||m.device_class!==spec.device||
    m.domain!=='sensor'||'registry:'+m.registry_id!==row.member_id)return open;
  const value=local.get(row);
  return {caption:prefix+report(zone,row,value),hold:grouped(zone,row)||!available(value)||!suitable(spec,row,value)};
}

// HA identifies derivations, not the IDs of all their inputs. Never count a
// derivation alongside a possible input by default. Keep manual review available.
const derivedReading=(zone,row)=>row.domain==='sensor'&&isDerivedOrigin(zone.platforms?.get(row.member_id));
// One shared proposal census for all module roles. Ranking uses existing
// HA identity and configured paths, never similar names or a guessed run.
export function reuseStatus(zone,view,kind){
  const review=zone.reuseReview,local=members(zone,view);
  const metric=kinds[kind];
  const anchorKeys=new Set(kind==='presence'?(review?.anchorSources??[]).map(r=>r.member_id+'|'+r.entity_id):[]);
  const metadata=new Map((review?.candidates??[]).filter(r=>r.kind===kind).map(r=>[r.member_id,r]));
  const all=[];
  for(const [row,value] of local){
    const c=metadata.get(row.member_id);
    if(c&&c.entity_id!==row.entity_id)continue;
    if(!c){
      // Older snapshot: existing local rows remain visible but the review
      // is incomplete and must not justify creation or a new binding.
      const unit={duration:'min',duration_seconds:'s',threshold:'lx',brightness:'%'}[kind];
      if(!(metric&&suitable(metric,row,value)||
        kind==='presence_helper'&&row.domain==='input_boolean'||
        kind==='timer'&&row.domain==='timer'||
        kind==='climate'&&row.domain==='climate'&&zone.climateTargets?.has(row.member_id)||
        unit&&row.domain==='input_number'&&value.unit===unit))continue;
    }
    const anchorSource=anchorKeys.has(row.member_id+'|'+row.entity_id);
    const known=kind==='presence'||kind==='presence_helper'?['on','off'].includes(value.state):
      !['unknown','unavailable',''].includes(value.state)&&!!value.state;
    const direct=c?.direct===true;
    // No proven anchor -> input_boolean binding is available from the
    // current native census. Remain a visible reuse candidate, not an
    // automatically recommended or already-bound presence helper.
    const certain=kind!=='presence_helper'&&(anchorSource||c?.roleCertain===true);
    const rank=anchorSource&&certain?4:c?.basis==='trigger'&&certain?3:direct&&certain?2:1;
    all.push({...c,row,value,entity_id:row.entity_id,member_id:row.member_id,kind,local:true,
      group:c?.group??grouped(zone,row),shared:c?.shared??true,direct,roleCertain:certain,
      reported:known,rank,reason:rank===4?'Native Ankerquelle · bestehende Zonenpräsenz':
        rank===3?'Belegter Präsenz-Auslöser':
        rank===2?'Direktes Zonenlabel und passende Klasse/Einheit':'Vorhandene Entität · Rolle prüfen',
      rules:c?.rules??[],roles:[],name:c?.name??row.label??row.entity_id,
      sources:c?.sources??null});
  }
  for(const candidate of metadata.values()){
    if(candidate.local||all.some(r=>r.member_id===candidate.member_id||r.entity_id===candidate.entity_id))continue;
    const roleCertain=kind!=='presence_helper'&&candidate.roleCertain;
    const rank=candidate.basis==='trigger'&&roleCertain?3:1;
    const reason=rank===3?'Belegter Präsenz-Auslöser':candidate.basis==='rule'?
      'In vorhandener Regel genannt · kein Auslösebeleg':candidate.basis==='area'?
      'Passende Klasse im HA-Bereich · Zonenbindung prüfen':'Gleiches Gerät · Zonenbindung prüfen';
    all.push({...candidate,roleCertain,rank,reason,roles:[]});
  }
  all.sort((a,b)=>b.rank-a.rank||Number(b.reported)-Number(a.reported)||a.entity_id.localeCompare(b.entity_id));
  const eligible=all.filter(r=>r.roleCertain&&!r.shared&&r.reported&&
    (r.rank>=2||['area','device'].includes(r.basis)));
  const top=eligible.filter(r=>r.rank===eligible[0]?.rank);
  const ties=top.length>1?top:[];
  let anchor=null;
  if(kind==='presence'){
    const a=zone.input.scopeAliasInput.presenceAnchor;
    const alias=a?.alias;
    anchor={alias,state:a?.record?.entity?.state??null,sources:review?.anchorSources??null,caption:reference(zone,local,kind).caption};
  }
  return {complete:review?.complete===true,existing:all.filter(r=>r.local),candidates:all.filter(r=>!r.local),
    uncertain:all.filter(r=>r.shared||!r.roleCertain||r.rank<2||!r.reported),anchor,
    recommended:top.length===1?top[0]:null,ties};
}
// A qualified native group elsewhere in the reuse review takes precedence
// over a fresh automatic aggregate proposal. A separate deliberate template
// remains available in the existing editor after the user checks the group.
const knownAggregate=(zone,key)=>(zone.reuseReview?.candidates??[]).some(c=>c.kind===key&&c.group===true);
function proposals(zone,local,key){
  const spec=kinds[key],sets=new Map();
  if(key==='scene'){
    // This is a draft from currently usable individual lamps, never a
    // conclusion that no other scene exists outside the labelled zone.
    if(zone.incomplete!==false||
       zone.input.deviceContent.entity_metadata.some(r=>r.domain==='scene'))return sets;
    const lamps=Array.from(local.keys()).filter(row=>!grouped(zone,row)&&suitable(spec,row));
    if(lamps.length&&lamps.length<=32&&lamps.every(row=>available(local.get(row))))sets.set(null,lamps);
    return sets;
  }
  if(zone.incomplete!==false||knownAggregate(zone,key)||reference(zone,local,key).hold||[...(zone.aggregates?.values()??[])].some(a=>a.kind===key))return sets;
  for(const [row,value] of local){
    if(!matches(spec,row))continue;
    if(grouped(zone,row))return new Map();
    if(derivedReading(zone,row)||!suitable(spec,row,value)||!available(value))continue;
    const unit=key==='presence'?null:value.unit;
    if(!sets.has(unit))sets.set(unit,[]);
    sets.get(unit).push(row);
  }
  for(const [unit,rows] of sets)if(rows.length<2||rows.length>128)sets.delete(unit);
  return sets;
}

// The presence anchor is already a qualified current zone member. A toggle
// is a different kind of helper, not a sensor and not an occupied-state claim.
// Never offer a new one when a native reuse candidate or incomplete review exists.
function presenceHelperRows(zone,local){
  const review=zone.reuseReview;
  if(zone.incomplete!==false||zone.hintsIncomplete||zone.anchorReview||review?.complete!==true||
     !Array.isArray(review.candidates)||review.candidates.some(r=>r?.kind==='presence_helper')||
     [...local.keys()].some(r=>r.domain==='input_boolean')||
     zone.input.deviceContent.entity_metadata.some(r=>r.domain==='input_boolean'))return null;
  const {preparation:p,presenceAnchor:a}=zone.input.scopeAliasInput;
  if(p?.status!=='prepared'||reference(zone,local,'presence').unresolved||
     !['anchor','tag','zone_id','revision','snapshot_id'].every(k=>p.scope?.[k]===zone.scope[k])||
     a.record?.snapshot_id!==zone.scope.snapshot_id||a.record.entity?.entity_id!==zone.scope.anchor||
     !['on','off'].includes(a.record.entity.state))return null;
  const rows=[...local].filter(([r,v])=>!grouped(zone,r)&&suitable(kinds.presence,r,v)&&available(v))
    .map(([r])=>r);
  return rows.length<=128?rows:null;
}
export function presenceHelperOffer(zone,view){
  const rows=presenceHelperRows(zone,members(zone,view));
  return rows===null?null:{kind:'presence_helper',unit:null,rows,caption:'Anwesenheitshelfer erstellen'};
}

// Keep the module shortcut and the editor on exactly the same set of local
// rows. The room reference is context, never an extra source.
export function moduleProposals(zone,view,module){
  const keys={presence:['presence'],lux:['lux'],light:['lux'],climate:['temperature','humidity'],mood:['scene'],
    plan:['presence','lux','temperature','humidity','scene']}[module];
  if(!keys)return [];
  const local=members(zone,view),result=[];
  for(const kind of keys)for(const [unit,rows] of proposals(zone,local,kind)){
    const lamps=rows.length+(rows.length===1?' Lampe':' Lampen');
    const caption=kind!=='scene'?kinds[kind].title.split(' · ')[1]+(unit?' ('+unit+')':'')+' · '+rows.length+' Quellen':
      zone.hintsIncomplete||zone.hints?.length||zone.helperHints?.length?lamps+' für Szenenvorlage auswählen':'Lichtszene aus '+lamps+' vorbereiten';
    result.push({kind,unit,rows,caption});
  }
  if(module==='presence'||module==='plan'){const offer=presenceHelperOffer(zone,view);if(offer)result.push(offer);}
  return result;
}

// With several lamps only an explicit current row is eligible. Keep
// time, brightness, extra scripts and the threshold for the user.
function multipleLightRooms(zone){
  const areas=zone.discovery_areas;
  if(!Array.isArray(areas)||areas.length<2)return false;
  const rooms=new Set();
  for(const row of zone.input.deviceContent.entity_metadata){
    const room=zone.parts?.get(row);
    if(!areas.includes(room)||grouped(zone,row)||zone.lightKinds?.get(row.member_id)==='group')continue;
    if(row.domain==='sensor'&&['diagnostic','config'].includes(zone.nativeCategories?.get(row.member_id)))continue;
    if(['light','climate'].includes(row.domain)||
       row.domain==='binary_sensor'&&['motion','occupancy','presence'].includes(row.device_class)||
       row.domain==='sensor'&&['illuminance','temperature','humidity'].includes(row.device_class))
      rooms.add(room);
  }
  return rooms.size>1;
}

export function presenceLightDraft(zone,view,target=null){
  if(multipleLightRooms(zone))return null;
  if(zone.incomplete!==false||
     !['on','off'].includes(view.presence)||view.groups.lux.length!==1)return null;
  const local=members(zone,view),lamps=view.groups.light.filter(e=>e.row.domain==='light');
  const {preparation:p}=zone.input.scopeAliasInput;
  const matches=target===null?lamps:lamps.filter(({row})=>row===target);
  if(matches.length!==1||p.status!=='prepared'||reference(zone,local,'presence').unresolved||
     !['anchor','tag','zone_id','revision','snapshot_id'].every(k=>p.scope?.[k]===zone.scope[k]))return null;
  const {row:light}=matches[0],{row:lux}=view.groups.lux[0];
  // A separate technical reporter is still visible, not an automatically
  // chosen independent room source.
  if(['diagnostic','config'].includes(zone.nativeCategories?.get(lux.member_id)))return null;
  const a=zone.parts?.get(light),b=zone.parts?.get(lux);
  if(a&&b&&a!==b&&zone.discovery_areas?.includes(a)&&zone.discovery_areas?.includes(b))return null;
  if(!local.has(light)||!local.has(lux)||!available(local.get(light))||!available(local.get(lux))||
     !suitable(kinds.lux,lux,local.get(lux)))return null;
  const group=zone.aggregates?.get(lux);
  if(grouped(zone,lux)&&(!group||group.kind!=='lux'||group.total!==group.reported))return null;
  return {target:light.entity_id,action:'light.turn_on',when:'entered',minutes:0,lux:lux.entity_id,below:''};
}
function sameProposal(zone,local,{kind,unit,rows}){
  const now=kind==='presence_helper'&&unit===null?presenceHelperRows(zone,local):proposals(zone,local,kind).get(unit);
  return Array.isArray(now)&&now.length===rows.length&&rows.every(row=>now.includes(row));
}

// A scene is a manual handoff only. The fresh preview may differ from the
// earlier zone display. Never reconstruct native brightness from its rounded %.
function sceneTemplate(reply){
  const {name,entities,sources}=reply;
  if(Object.hasOwn(reply,'ticket')||!entities||typeof entities!=='object'||Array.isArray(entities)||
     Object.keys(entities).length!==sources.length)throw Error('invalid_request');
  for(const id of sources){
    const row=entities[id];
    if(!Object.hasOwn(entities,id)||!row||typeof row!=='object'||Array.isArray(row)||
       !Object.hasOwn(row,'state')||!['on','off'].includes(row.state)||
       Object.keys(row).some(k=>k!=='state'&&k!=='brightness')||
       Object.hasOwn(row,'brightness')&&(row.state!=='on'||!Number.isInteger(row.brightness)||
         row.brightness<1||row.brightness>255))throw Error('invalid_request');
  }
  return JSON.stringify({name,entities},null,2);
}

export function bindZoneHelpers({panel,zone,view,ref,current,refresh,visit,initialKind,entry,ask=exchange}){
  const p=zone.input.scopeAliasInput.preparation;
  const same=()=>current()&&p===zone.input.scopeAliasInput.preparation&&p?.status==='prepared'&&p.scope&&
    ['anchor','tag','zone_id','revision','snapshot_id'].every(k=>zone.scope[k]===p.scope[k]);
  if(!same())return;
  const add=(parent,tag,title='',cls='')=>{
    const el=panel.ownerDocument.createElement(tag);el.textContent=title;
    if(cls)el.className=cls;parent.append(el);return el;
  };
  const box=add(panel,'section','','ps-z-item'),local=members(zone,view);
  const active=()=>same()&&box.isConnected&&!box.closest?.('[hidden]');
  add(box,'h3','Sammelsensoren, Helfer & Szenen · '+zone.title);
  add(box,'strong','Vorhandene Helfer · gemeldeter Stand');
  const sections=zoneSections(zone,Array.from(local,([row,value])=>({row,value})),true);
  const compact=Array.from(sections.values()).reduce((count,entries)=>count+entries.length,0)>6;
  for(const [label,entries] of sections){
    const group=add(box,'details','','ps-helper-set');
    group.open=!compact;
    add(group,'summary',label+' ('+entries.length+')');
    const list=add(group,'ul');
    for(const {row,value} of entries)add(list,'li',(grouped(zone,row)?'Sammelsensor · ':'')+report(zone,row,value));
  }
  if(!sections.size)add(box,'p','Keine weiteren Helfer unter den Zonenmitgliedern gemeldet.','ps-z-meta');
  const aggregate=['presence','lux','temperature','humidity'];
  for(const key of aggregate){
    const {caption}=reference(zone,local,key);
    if(caption)add(box,'p',caption,'ps-z-meta');
  }
  if(!text(ref)){add(box,'p','Bitte die Zone vor dem Anlegen aktualisieren.');return;}
  add(box,'p','Zonenanker, Raumreferenzen und Regeln bleiben unverändert.','ps-z-meta');
  const fields=add(box,'fieldset');add(fields,'legend','Helfer anlegen oder Lichtszene vorbereiten');
  if(entry?.back){
    const back=add(fields,'button',entry.backLabel,'ps-hint-back');
    back.type='button';
    back.onclick=()=>{
      if(!active()||locked||!back.isConnected)return;
      reset();entry.back();
    };
  }
  const suggestions=add(fields,'div');
  function select(parent,name,label,items){
    const el=add(add(parent,'label',label,'ps-z-adjust'),'select');el.name=name;
    add(el,'option','Bitte auswählen').value='';
    for(const [key,title] of Object.entries(items))add(el,'option',title).value=key;
    return el;
  }
  const kind=select(fields,'kind','Helfertyp oder Szene',Object.fromEntries(Object.entries(kinds).map(([k,s])=>[k,s.title])));
  const options=add(fields,'div');
  const note=add(box,'p','','ps-z-meta');note.setAttribute('role','status');
  const check=add(add(box,'div','','ps-z-actions'),'button','Vorschau prüfen');
  const preview=add(box,'div'),summary=add(preview,'div');
  const bar=add(preview,'div','','ps-z-actions');
  const create=add(bar,'button','In HA anlegen','ps-z-primary'),cancel=add(bar,'button','Vorschau verwerfen');
  for(const button of [check,create,cancel])button.type='button';
  let spec,number,method,sources=[],seq=0,pending=null,locked=false;

  let selectedProposal=null;
  function selection(){
    if(!spec||kinds[kind.value]!==spec)return null;
    const body={ref,zone_id:p.scope.zone_id,label_id:p.scope.tag,kind:kind.value,sources:[],method:null,value:null};
    if(number){
      const n=Number(number.value);
      if(!/^\d+$/.test(number.value)||!Number.isInteger(n)||n<spec.min||n>spec.max)return null;
      body.value=n;
    }else{
      const picked=sources.filter(s=>s.el.checked);
      const scene=spec===kinds.scene,presenceHelper=spec===kinds.presence_helper;
      if(picked.length<(presenceHelper?0:scene?1:2)||picked.length>(scene?32:128)||method&&!Object.hasOwn(methods,method.value))return null;
      if(presenceHelper&&presenceHelperRows(zone,members(zone,view))===null)return null;
      const unit=picked[0]?.unit??null;
      if(picked.some(s=>s.el.disabled||s.unit!==unit))return null;
      if(!scene&&!presenceHelper)body.method=method?method.value:'any';
      body.sources=picked.map(s=>s.id);
    }
    return body;
  }
  function fresh(){
    if(!active())return null;
    const data=selection();if(!data)return null;
    const now=members(zone,view);
    if(selectedProposal&&!sameProposal(zone,now,selectedProposal))return null;
    for(const {el,row,id,unit} of sources){
      if(!el.checked)continue;
      const value=now.get(row);
      if(!value||row.entity_id!==id||value!==local.get(row)||grouped(zone,row)||!available(value)||!suitable(spec===kinds.presence_helper?kinds.presence:spec,row,value)||
        (method&&unit!==value.unit))return null;
    }
    return data;
  }
  function reset(){
    if(locked)return;
    ++seq;pending=null;preview.hidden=create.disabled=true;summary.textContent=note.textContent='';
    check.disabled=!selection();
    const chosen=sources.filter(s=>s.el.checked);
    if(spec===kinds.scene&&chosen.length>32)note.textContent='Wähle höchstens 32 Lampen.';
    else if(chosen.length>128)note.textContent='Wähle höchstens 128 Quellen.';
    else if(chosen.some(s=>s.unit!==chosen[0].unit))note.textContent='Wähle nur Quellen mit derselben Einheit.';
  }
  function configure(proposal=null){
    selectedProposal=proposal;
    const selected=proposal?.rows??[];
    number=method=null;sources=[];options.textContent='';
    spec=Object.hasOwn(kinds,kind.value)?kinds[kind.value]:null;
    const scene=spec===kinds.scene,presenceHelper=spec===kinds.presence_helper;
    suggestions.hidden=create.hidden=scene;
    if(!spec)return reset();
    if(spec.min!=null){
      const label=spec.title+' ('+spec.min+'–'+spec.max+' '+spec.unit+')';
      number=add(add(options,'label',label,'ps-z-adjust'),'input');
      Object.assign(number,{name:'value',type:'number',step:'1',min:String(spec.min),max:String(spec.max)});
      number.oninput=number.onchange=reset;
      if(spec.domain==='input_number')add(options,'p','Nach einem HA-Neustart gilt wieder der gewählte Anfangswert.','ps-z-meta');
    }else{
      if(!scene&&!presenceHelper&&kind.value!=='presence'){
        method=select(options,'method','Auswertung',methods);method.onchange=reset;
      }
      if(presenceHelper){
        const eligible=presenceHelperRows(zone,local);
        add(options,'p','Zonenanker · '+zone.scope.anchor+' · bestätigte Quelle. Der neue Schalthelfer beginnt aus; dies ist keine Aussage über Anwesenheit. Die Quellen werden noch nicht mit einer Automation verbunden.','ps-z-meta');
        if(eligible===null){
          add(options,'p','Bestand oder Zonenquelle nicht eindeutig vollständig geprüft. Keine neue Anlage.','ps-z-meta');
          reset();return;
        }
      }
      add(options,'p',presenceHelper?'Wähle weitere bestätigte Melder für die Vorschau. Die tatsächliche Regelbindung bleibt ein eigener Schritt.':scene?'Wähle 1 bis 32 Lampen. Die Vorschau liest ihre aktuellen Zustände für eine Vorlage im HA-Szeneneditor. Keine Lampe wird geschaltet.':
        method?'Wähle 2 bis 128 Quellen mit derselben Einheit.':
        'Wähle 2 bis 128 Melder. Mindestens ein aktiver Melder genügt für Präsenz.','ps-z-meta');
      if(!scene&&!presenceHelper&&knownAggregate(zone,kind.value))
        add(options,'p','Ein vorhandener nativer Sammelsensor wurde in der Bestandsprüfung gefunden. Prüfe zuerst seine Zuordnung und Quellen unter Verwalten. Eine hier ausdrücklich gewählte neue Quelle ist keine Übernahme des bestehenden Helfers.','ps-z-meta');
      if(scene&&(zone.hintsIncomplete||zone.incomplete||zone.hints?.length||zone.helperHints?.length))
        add(options,'p','Weitere Szenen sind möglich. Prüfe vor dem Speichern die vorhandenen Szenen in HA.','ps-z-meta');
      if(scene&&[...local.keys()].some(row=>row.domain==='light'&&grouped(zone,row)))
        add(options,'small','Lichtgruppen sind für die Vorlage ausgenommen. Wähle die einzelnen Lampen.');
      for(const [row,value] of local){
        if(grouped(zone,row)||!suitable(presenceHelper?kinds.presence:spec,row,value))continue;
        const label=add(add(options,'div','','ps-z-actions'),'label');
        const el=add(label,'input');el.name='sources';el.type='checkbox';el.value=row.entity_id;
        el.disabled=!available(value);el.checked=!el.disabled&&selected.includes(row);
        add(label,'span',' '+report(zone,row,value)+(derivedReading(zone,row)?' · Abgeleiteter Wert':''));
        el.onchange=reset;sources.push({el,row,id:row.entity_id,unit:method?value.unit:null});
      }
      if(sources.some(s=>derivedReading(zone,s.row)))
        add(options,'p','Abgeleitete Werte sind nicht vorausgewählt. Prüfe, ob zwei Quellen dieselbe Messung verwenden.','ps-z-meta');
      if(!presenceHelper&&sources.filter(s=>!s.el.disabled).length<(scene?1:2))
        add(options,'p',scene?'Keine geeigneten Einzellampen mit Ein- oder Aus-Meldung in dieser Zone.':'Weniger als zwei geeignete Quellen gemeldet.');
    }
    reset();
  }
  kind.onchange=()=>{if(active()&&!locked)configure();};
  for(const key of aggregate)for(const [unit,rows] of proposals(zone,local,key)){
    const parts=[...new Set(rows.map(r=>zone.parts?.get(r)).filter(text))];
    const line=add(suggestions,'div','','ps-z-actions');
    const title=kinds[key].title.replace(' · ',' ')+(unit?' ('+unit+')':'');
    const choose=add(line,'button',title+' vorschlagen');choose.type='button';
    add(line,'small',rows.length+' Einzelquellen'+(parts.length?' · Teilbereiche '+parts.join(', '):'')+
      ' · Kein passender Sammelsensor belegt.','ps-z-meta');
    choose.onclick=()=>{
      if(!active()||locked||!choose.isConnected)return;
      const offer={kind:key,unit,rows};
      if(!sameProposal(zone,members(zone,view),offer)){
        reset();note.textContent=errors.get('selection_expired');return;
      }
      kind.value=key;configure(offer);visit(method??kind);
    };
  }
  if(typeof initialKind==='string'&&Object.hasOwn(kinds,initialKind))kind.value=initialKind;
  const proposal=entry?.proposal;
  const stale=proposal&&(proposal.kind!==kind.value||!sameProposal(zone,local,proposal));
  configure(stale?null:proposal);
  if(stale)note.textContent=errors.get('selection_expired');
  if(entry?.rule&&number){
    const {id,value}=entry.rule;
    if(Number.isSafeInteger(value)&&value>=spec.min&&value<=spec.max){
      number.value=String(value);reset();
      add(options,'p',id+' · Fest eingestellt: '+value+' '+spec.unit+
        '. Der neue Helfer wird nicht automatisch mit der Regel verbunden.','ps-z-meta');
      if(kind.value==='duration'){
        const row=add(options,'div','','ps-z-actions'),field=number;
        add(row,'small','Auslöserdauer vorab vergleichen · Nur der Entwurf ändert sich.','ps-z-meta');
        for(const delta of [-2,-1,1,2]){
          const next=value+delta;
          if(next<spec.min||next>spec.max)continue;
          const b=add(row,'button',(delta<0?'−':'+')+Math.abs(delta)+' min → '+next+' min');
          b.type='button';
          b.onclick=()=>{
            if(!active()||!b.isConnected||locked||number!==field||kind.value!=='duration')return;
            field.value=String(next);reset();
          };
        }
      }
    }else add(options,'p',id+' · Mehrere Einstellungen. Bitte den Anfangswert selbst wählen.','ps-z-meta');
  }
  cancel.onclick=()=>{if(!locked&&active()){reset();visit(check);}};
  check.onclick=async()=>{
    if(locked||check.disabled)return;
    const data=fresh();if(!data)return;
    const n=++seq,key=JSON.stringify(data);
    check.disabled=true;note.textContent='Vorschau wird geprüft …';
    try{
      const reply=await ask('helper-preview',data,AbortSignal.timeout(35000));
      if(n!==seq||!active())return;
      if(key!==JSON.stringify(fresh()))throw Error('selection_expired');
      const scene=spec===kinds.scene;
      if(reply?.status!==(scene?'scene_editor_required':'helper_preview'))throw Error(reply?.status);
      const unit=spec.unit===undefined?sources.find(s=>s.el.checked).unit:spec.unit;
      if(!Array.isArray(reply.sources)||reply.sources.length!==data.sources.length)throw Error('invalid_request');
      const ids=new Set(reply.sources);
      if((!scene&&!text(reply.ticket))||!text(reply.name)||ids.size!==reply.sources.length||
         !data.sources.every(id=>ids.has(id))||reply.unit!==unit||reply.domain!==spec.domain||
         !['zone_id','label_id','kind','method','value'].every(k=>data[k]===reply[k]))throw Error('invalid_request');
      if(scene){
        const template=sceneTemplate(reply);
        add(summary,'h4','Szenenvorlage · '+reply.name);
        add(summary,'p',zone.title+' · Frisch gemeldete Lampenwerte. Farben und Effekte sind nicht enthalten.');
        const list=add(summary,'ul');
        for(const {id,row,el} of sources){
          if(!el.checked)continue;
          const {state,brightness}=reply.entities[id],area=zone.parts?.get(row);
          const title=row.label===id?id:row.label+' · '+id;
          add(list,'li',title+' · '+states.get(state)+(brightness?' · Helligkeit '+brightness+'/255':'')+
            (text(area)?' · Teilbereich '+area:''));
        }
        const field=add(add(summary,'label','Vorlage für eine neue Szene','ps-z-adjust'),'textarea');
        field.readOnly=true;field.cols=14;field.rows=8;field.value=template;
        const copy=add(summary,'button','Vorlage auswählen');copy.type='button';
        copy.onclick=()=>{if(active()&&field.isConnected){field.focus();field.select();}};
        const editor=add(summary,'a','Neue Szene in HA öffnen ↗','ps-handoff');
        editor.setAttribute('href','/config/scene/edit/new');editor.setAttribute('target','_blank');
        editor.setAttribute('rel','noopener noreferrer');editor.setAttribute('referrerpolicy','no-referrer');
        add(summary,'p','Wähle in Home Assistant Einstellungen → Automationen & Szenen → Szenen → Szene erstellen. Wenn der YAML-Editor verfügbar ist, kopiere die Vorlage dorthin. Prüfe die Werte und speichere sie als neue Szene.');
        note.textContent='Nur Vorschau. Die Szene ist nicht gespeichert oder aktiviert. Kein Zonenlabel wurde geändert.';
        preview.hidden=false;visit(summary);return;
      }
      add(summary,'h4','Vorschau · '+reply.name);
      add(summary,'p',zone.title+' · HA-Label '+reply.label_id+' · '+spec.title+' · '+reply.domain);
      if(number)add(summary,'p',data.value+' '+unit);
      else{
        add(summary,'p',spec===kinds.presence_helper?'Anwesenheitshelfer · Startwert Aus, auch nach HA-Neustart. Noch nicht mit Regeln verbunden. Das ist keine Abwesenheitsmeldung. Zonenanker '+zone.scope.anchor:method?methods[data.method]+' · '+unit:'Präsenz bei mindestens einem aktiven Melder');
        const list=add(summary,'ul');
        for(const s of sources)if(s.el.checked)add(list,'li',report(zone,s.row,local.get(s.row)));
      }
      pending={ticket:reply.ticket,key};note.textContent='Noch nicht angelegt.';
      preview.hidden=create.disabled=false;visit(summary);
    }catch(error){
      if(n!==seq||!active())return;
      reset();note.textContent=spec===kinds.scene?'Keine bestätigte Szenenvorlage. Bitte die Zone aktualisieren und die Lampen erneut prüfen.':
        errors.get(error.message)??'Keine bestätigte Vorschau. Bitte Auswahl prüfen.';
    }
  };
  create.onclick=async()=>{
    if(locked||spec===kinds.scene||!pending||!active())return;
    if(pending.key!==JSON.stringify(fresh())){reset();note.textContent=errors.get('selection_expired');return;}
    const {ticket}=pending;pending=null;
    locked=fields.disabled=create.disabled=cancel.disabled=true;note.textContent='HA legt den Helfer an …';
    let result;
    try{result=await ask('helper-create',{ticket},AbortSignal.timeout(65000));}
    catch(error){result={status:error.message};}
    if(!active())return;
    if(errors.has(result?.status)){
      locked=fields.disabled=cancel.disabled=false;reset();note.textContent=errors.get(result.status);return;
    }
    preview.hidden=true;
    const id=result?.entity_id;
    if(result?.status==='helper_created'&&result.kind===kind.value&&typeof id==='string'&&
       /^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)&&id.startsWith(spec.domain+'.')&&
       !zone.input.deviceContent.entity_metadata.some(r=>r.entity_id===id)&&id!==zone.scope.anchor&&
       (spec!==kinds.presence_helper||/^registry:[a-f0-9]{32}$/.test(result.member_id??''))){
      note.textContent='In Home Assistant angelegt · '+id;refresh(result);return;
    }
    note.textContent='Anlage nicht bestätigt. Bitte zuerst die Helfer in Home Assistant prüfen. Keine automatische Wiederholung.';
  };
  return {focus:()=>active()&&!locked&&visit(entry?.rule?number??kind:entry?.proposal?method??kind:kind)};
}
