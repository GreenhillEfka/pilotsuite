/**
 * Shared passive Hausübersicht for the actual AppReadView /2 DTO.
 * Detached DOM only. Keep the existing zone/module detail, House member pool
 * and native associations intact; no new state, acquisition, route or action.
 */
import {resolveNativeAnchorOccupancy,resolveAreaMeasurementReferences} from './zone-role-reference.mjs';
import {areaMeasurementCaption} from './module-detail-renderer.mjs';
import {nativeReportedStateStatus} from './zone-native-inventory.mjs';

const H='ps-house-overview';
const ROLES=['lux','light'];
const ROLE_TEXT={light:'Licht',lux:'Helligkeit (Lux)'};
const STATUS_TEXT={known:'Gemeldeter Wert',absent:'Keine Zuordnung deklariert',
  ambiguous:'Mehrdeutige Zuordnung',unavailable:'Gemeldeter Wert nicht verfügbar'};
const REPORT_TEXT={consistent_supplied:'Eindeutig bereitgestellte Meldung',
  conflicting_reports:'Widersprüchliche Meldungen',not_supplied:'Keine Meldung bereitgestellt'};
const NATIVE_TEXT={supplied:'Bereitgestellt',not_supplied:'Nicht bereitgestellt',
  unknown:'Unbekannt',unavailable:'Nicht verfügbar'};
const expect=(v,m)=>{if(!v)throw new TypeError(m);};
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const revision=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const rows=v=>{expect(Array.isArray(v)&&Array.from(v).every(x=>x&&typeof x==='object'),
  'Explizite Projektionsliste erforderlich.');return v;};
const scopeMatches=(a,b)=>a&&b&&a.zone_id===b.zone_id&&a.revision===b.revision&&a.snapshot_id===b.snapshot_id;
function index(list,key){
  const found=new Map();
  for(const row of rows(list)){
    expect(id(row[key])&&!found.has(row[key]),'Ungültige oder mehrfache Projektionskennung.');
    found.set(row[key],row);
  }
  return found;
}
function text(value){
  expect(typeof value==='string','Bereitgestellter Anzeigetext erforderlich.');
  return value;
}
function el(doc,tag,klass,value){
  const node=doc.createElement(tag);
  if(klass)node.className=klass;
  if(value!==undefined)node.textContent=text(value);
  return node;
}
function add(parent,doc,tag,klass,value){
  const node=el(doc,tag,klass,value);parent.append(node);return node;
}
function pair(doc,list,label,value,klass=''){
  const group=add(list,doc,'div',H+'__field');
  add(group,doc,'dt','',label);
  return add(group,doc,'dd',klass,value);
}
const revText=v=>String(v)+(typeof v==='number'?' (Zahl)':' (Text)');
const basisText=b=>{
  expect(Array.isArray(b)&&b.every(x=>x==='direct'||x==='effective')&&new Set(b).size===b.length,
    'Angegebene Mitgliedschaftsherkunft erforderlich.');
  return b.length?b.map(x=>x==='direct'?'Direkt angegeben':'Effektiv angegeben').join(' · '):
    'Herkunftsart nicht angegeben';
};
// Validate the supplied House presence summary against its own declared
// binding and canonical pool before any formatting. Never calculate a new
// presence state or choose a replacement report.
function assertPresenceSummary(zone,members){
  const b=zone.presence,p=zone.reported_presence;
  expect(b&&b.role==='presence'&&Object.hasOwn(STATUS_TEXT,b.status)&&p&&
    (b.report_member_id===null||id(b.report_member_id))&&
    p.report_member_id===b.report_member_id&&typeof p.supplied_in_zone==='boolean'&&
    [null,'on','off'].includes(p.supplied_state)&&[null,'on','off'].includes(p.display_state),
  'Angegebene Anwesenheitsübersicht widerspricht ihrem bezeichneten Meldebezug.');
  const member=b.report_member_id===null?null:members.get(b.report_member_id);
  const local=member?.memberships.find(m=>m.zone_id===zone.zone_id);
  expect((b.report_member_id===null||!!local)&&
    p.supplied_in_zone===(local?.report_supplied??false)&&
    p.global_report_status===(member?.report.status??null),
  'Angegebene Anwesenheitsübersicht widerspricht der angegebenen Haus-Mitgliedsmeldung.');
  if(b.status!=='known'){
    expect(p.supplied_state===null&&p.display_state===null,
      'Ungeklärter Anwesenheitsbezug darf keine eindeutige Anwesenheitsmeldung anzeigen.');
    return;
  }
  expect(local?.report_supplied===true&&['on','off'].includes(p.supplied_state),
    'Bekannter Anwesenheitsbezug ohne angegebene lokale Meldung.');
  if(member.report.status==='conflicting_reports'){
    expect(p.display_state===null,'Widersprüchliche Hausmeldungen dürfen keine eindeutige Anwesenheitsmeldung anzeigen.');
  }else{
    expect(member.report.status==='consistent_supplied'&&
      p.supplied_state===member.report.value.state&&p.display_state===p.supplied_state,
    'Angegebene Anwesenheitsmeldung widerspricht der eindeutigen Mitgliedsmeldung.');
  }
}
function assertNativeOccupancy(zone,original){
  const supplied=resolveNativeAnchorOccupancy(original);
  const has=Object.hasOwn(zone,'native_zone_occupancy');
  expect(has===supplied.declared,'Native Zonenmeldung passt nicht zum bestehenden Zonenanker.');
  if(!has)return;
  const fact=zone.native_zone_occupancy;
  expect(fact&&typeof fact==='object'&&!Array.isArray(fact)&&
    Object.keys(fact).length===4&&['source','status','display_state','report'].every(key=>Object.hasOwn(fact,key))&&
    fact.source==='native_anchor'&&fact.status===supplied.status&&
    fact.display_state===supplied.display_state&&
    fact.report===(supplied.status==='reported'?supplied.report:null),
  'Native Zonenmeldung widerspricht der bereitgestellten Meldung des Zonenankers.');
}
// A supplied script row is an exact ordinary descriptor, not a second
// state model. Validate the existing reported-state classification before
// any formatter call or DOM creation.
function assertNativeRowDescriptor(row,zone,kind){
  const n=row.native,a=row.association;
  expect(n&&a&&scopeMatches(a.scope,zone)&&n.snapshot_id===zone.snapshot_id&&
    n.kind===kind&&a.kind===kind&&id(n.native_id)&&a.native_id===n.native_id&&
    (n.native_revision===null||revision(n.native_revision))&&
    (n.label===null||typeof n.label==='string')&&Object.hasOwn(NATIVE_TEXT,row.reported_state_status),
    'Native Zeile passt nicht zur angegebenen Zuordnung.');
}
function assertNativeAliases(n){
  expect(Array.isArray(n.aliases)&&n.aliases.every(v=>typeof v==='string'),'Angegebene Aliasliste erforderlich.');
}
function nativeOriginalTarget(n){
  return n.original_target===null?null:text(n.original_target);
}
function assertScriptReport(row,zone){
  assertNativeRowDescriptor(row,zone,'script');
  const n=row.native;
  assertNativeAliases(n);
  nativeOriginalTarget(n);
  const keys=['snapshot_id','kind','native_id','native_revision','label','aliases','reported_state','original_target'];
  expect(n&&typeof n==='object'&&!Array.isArray(n)&&n.kind==='script'&&
    Reflect.ownKeys(n).length===keys.length&&keys.every(key=>Object.hasOwn(n,key))&&
    Reflect.ownKeys(row).length===3&&['native','association','reported_state_status'].every(key=>Object.hasOwn(row,key))&&
    (n.reported_state===null||typeof n.reported_state==='string')&&
    row.reported_state_status===nativeReportedStateStatus(n.reported_state),
  'Angegebener Skriptzustand widerspricht seiner bereitgestellten Meldung.');
}
function prepare(app){
  expect(app&&app.schema==='pilotsuite.passive-app-view/2'&&id(app.snapshot_id)&&
    app.houseState?.schema==='pilotsuite.passive-house-state/1'&&app.houseState.snapshot_id===app.snapshot_id,
  'Gemeinsame aktuelle App-/Hausprojektion erforderlich.');
  const house=app.houseState,zones=index(house.zones,'zone_id'),members=index(house.members,'id');
  const originals=new Map();
  for(const view of rows(app.zoneViews)){
    const p=view.projection;
    expect(p&&id(p.zone_id)&&!originals.has(p.zone_id)&&scopeMatches(p,zones.get(p.zone_id)),
      'Zonenansicht gehört nicht eindeutig zur Hausprojektion.');
    originals.set(p.zone_id,p);
  }
  expect(originals.size===zones.size,'Hausprojektion und vorhandene Zonenansichten unterscheiden sich.');
  const perZone=new Map();
  for(const zone of zones.values()){
    expect(revision(zone.revision)&&zone.snapshot_id===app.snapshot_id,'Gemischter Zonenkontext.');
    perZone.set(zone.zone_id,index(zone.memberships,'id'));
  }
  for(const member of members.values()){
    expect(member.snapshot_id===app.snapshot_id&&member.report&&Object.hasOwn(REPORT_TEXT,member.report.status),
      'Ungültige Haus-Meldungsbeschreibung.');
    const {report}=member;
    const membershipByZone=index(member.memberships,'zone_id');
    expect(membershipByZone.size>0,'Hausmitglied ohne deklarierte Mitgliedschaft.');
    for(const membership of membershipByZone.values()){
      const zone=zones.get(membership.zone_id),local=perZone.get(membership.zone_id)?.get(member.id);
      expect(zone&&membership.revision===zone.revision&&local&&
        Array.isArray(membership.basis)&&membership.basis.length===local.basis.length&&
        membership.basis.every((v,i)=>v===local.basis[i])&&typeof membership.report_supplied==='boolean',
      'Hausmitgliedschaft passt nicht zur ausdrücklich angegebenen Zone.');
    }
    const supplied=report.supplied_in_zone_ids;
    expect(Array.isArray(supplied)&&new Set(supplied).size===supplied.length&&
      supplied.every(key=>membershipByZone.get(key)?.report_supplied===true)&&
      membershipByZone.size>=supplied.length&&
      [...membershipByZone.values()].every(m=>m.report_supplied===supplied.includes(m.zone_id)),
    'Haus-Meldungsbezug passt nicht zur angegebenen Mitgliedschaft.');
    const consistent=report.status==='consistent_supplied';
    expect(consistent ? supplied.length>0&&report.value?.id===member.id&&
      report.value.snapshot_id===app.snapshot_id : report.value===null,
      'Haus-Meldungswert passt nicht zum bereitgestellten Status.');
  }
  const areaReferences=new Map();
  for(const zone of zones.values()){
    for(const local of perZone.get(zone.zone_id).values())
      expect(members.get(local.id)?.memberships.some(row=>row.zone_id===zone.zone_id),
        'Angegebene Zonenmitgliedschaft fehlt in der Hausprojektion.');
    assertPresenceSummary(zone,members);
    const original=originals.get(zone.zone_id);
    assertNativeOccupancy(zone,original);
    const area=resolveAreaMeasurementReferences(original);
    expect(area===null?!Object.hasOwn(zone,'area_measurements'):zone.area_measurements===area,
      'Area-Referenzen müssen derselbe ursprüngliche Zonenbezug sein.');
    if(area!==null){
      const reports=index(original.members,'id');
      areaReferences.set(zone.zone_id,{area,reports});
    }
  }
  const inventory=app.nativeInventories;
  expect(inventory&&['provided','empty','not_provided'].includes(inventory.status),
    'Expliziter Status der nativen Inventarliste erforderlich.');
  const inventories=new Map();
  for(const entry of rows(inventory.entries)){
    const zone=zones.get(entry.scope?.zone_id),result=entry.result;
    expect(id(entry.request_id)&&zone&&scopeMatches(entry.scope,zone)&&
      result?.schema==='pilotsuite.passive-zone-native-inventory/1'&&scopeMatches(result.scope,zone)&&
      !inventories.has(zone.zone_id),'Native Inventarliste gehört nicht eindeutig zur Zone.');
    if(Object.hasOwn(result,'scripts'))for(const row of rows(result.scripts))assertScriptReport(row,zone);
    inventories.set(zone.zone_id,result);
  }
  expect((inventory.status==='provided')===(inventories.size>0),'Widersprüchlicher Inventarstatus.');
  return {house,zones,members,perZone,originals,inventories,inventoryStatus:inventory.status,areaReferences};
}
function memberValue(member,formatter){
  const {report}=member;
  if(report.status!=='consistent_supplied')return null;
  const supplied=report.value;
  if(supplied.state===null||supplied.state===''||supplied.state==='unknown')return 'Unbekannt';
  if(supplied.state==='unavailable')return 'Nicht verfügbar';
  const display=formatter(supplied);
  expect(typeof display==='string'&&display.trim().length>0,'Bestehender Meldewert-Formatter lieferte keinen Anzeigetext.');
  return display;
}
function presenceText(value){
  expect([null,'on','off'].includes(value),'Ungültige bereitgestellte Anwesenheitsmeldung.');
  return value===null?'Keine eindeutige Anwesenheitsmeldung':
    value==='on'?'Anwesenheit gemeldet (Ein)':'Keine Anwesenheit gemeldet (Aus)';
}
function nativeOccupancyText(fact){
  if(fact.status==='reported')return presenceText(fact.display_state);
  if(fact.status==='unknown')return 'Native Zonenmeldung unbekannt';
  if(fact.status==='unavailable')return 'Native Zonenmeldung nicht verfügbar';
  return 'Keine native Zonenmeldung bereitgestellt';
}
function roleSummary(doc,parent,zone,module,role,data,formatted){
  const b=module.roles?.[role];
  expect(b&&b.role===role&&Object.hasOwn(STATUS_TEXT,b.status),
    'Ungültiger bereitgestellter Modulbezug.');
  const row=add(parent,doc,'div',H+'__role-summary');
  row.setAttribute('data-role',role);
  row.setAttribute('data-role-status',b.status);
  add(row,doc,'p','',ROLE_TEXT[role]+': '+STATUS_TEXT[b.status]);
  if(b.reference_id!==null)add(row,doc,'p',H+'__reference','Bezeichneter Bezug: '+text(b.reference_id));
  if(b.status!=='known')return; // do not borrow a report from another zone
  const member=data.members.get(b.report_member_id);
  expect(member&&member.memberships.some(m=>m.zone_id===zone.zone_id&&m.report_supplied),
    'Bezeichneter Modulbericht fehlt in der angegebenen Zone.');
  if(member.report.status==='conflicting_reports'){
    add(row,doc,'p',H+'__role-value','Widersprüchliche gemeinsame Meldungen');return;
  }
  expect(member.report.status==='consistent_supplied'&&formatted.has(member.id),
    'Bezeichneter Modulbericht nicht eindeutig bereitgestellt.');
  add(row,doc,'p',H+'__role-value',formatted.get(member.id));
}
function graphEvidence(doc,parent,link,zone,native){
  expect(scopeMatches(link.scope,zone)&&id(link.scope.module_id)&&link.native_id===native.native_id&&
    link.native_revision===native.native_revision&&link.rule?.rule_id===link.native_id&&
    link.rule.rule_revision===link.native_revision&&scopeMatches(link.graphProjection?.scope,zone)&&
    link.graphProjection.scope.module_id===link.scope.module_id&&
    link.graphProjection.rules.includes(link.rule),
    'Expliziter Regelbezug gehört nicht zur nativen Beschreibung.');
  const row=add(parent,doc,'li',H+'__graph-link');
  add(row,doc,'p','','Expliziter Graphbezug: Modul '+link.scope.module_id);
  const fields=add(row,doc,'dl',H+'__fields');
  pair(doc,fields,'Regelkennung',link.native_id);
  pair(doc,fields,'Regelrevision',revText(link.native_revision));
  // These are counts of the supplied element states only, not a rule-running
  // flag, a causal result or even a count of rule runs.
  for(const [key,label] of [['nodes','Knoten'],['edges','Kanten']]){
    const elements=rows(link.rule[key]);
    expect(elements.every(e=>['active_evidenced','unknown'].includes(e.current?.state)),
      'Kein darstellbarer bereitgestellter Teilpfadstatus.');
    const current=elements.filter(e=>e.current.state==='active_evidenced').length;
    const unknown=elements.filter(e=>e.current.state==='unknown').length;
    pair(doc,fields,label+' (Teilbezüge)',elements.length?
      current+' aktuell belegt · '+unknown+' unbekannt':'Keine Teilbezüge bereitgestellt');
  }
}
function nativeRow(doc,parent,row,zone,kind){
  const n=row.native;
  assertNativeRowDescriptor(row,zone,kind);
  const entry=add(parent,doc,'li',H+'__native');
  entry.setAttribute('data-native-kind',kind);
  entry.setAttribute('data-native-id',n.native_id);
  add(entry,doc,'p',H+'__native-title',n.label!==null&&n.label.trim()?n.label:n.native_id);
  const fields=add(entry,doc,'dl',H+'__fields');
  pair(doc,fields,'Kennung',n.native_id);
  if(n.native_revision!==null)pair(doc,fields,'Revision',revText(n.native_revision));
  if(n.label!==null&&!n.label.trim())pair(doc,fields,'Angegebene Bezeichnung',n.label);
  assertNativeAliases(n);
  if(n.aliases.length){
    const dd=pair(doc,fields,'Angegebene Aliasse','');
    const list=add(dd,doc,'ul','');for(const alias of n.aliases)add(list,doc,'li','',alias);
  }
  pair(doc,fields,'Gemeldeter Zustand',row.reported_state_status==='supplied'?
    text(n.reported_state):NATIVE_TEXT[row.reported_state_status],H+'__native-state');
  const target=nativeOriginalTarget(n);
  if(target!==null)pair(doc,fields,'Originalbezug (angegeben)',target);
  if(kind==='scene'){
    expect(['supplied','not_supplied'].includes(row.last_activation_status),'Keine explizite Szenen-Zeitangabe.');
    pair(doc,fields,'Gemeldete letzte Szenenaktivierung',row.last_activation_status==='supplied'?
      text(n.last_activation_at):'Nicht bereitgestellt',H+'__native-activation');
    add(entry,doc,'p',H+'__note','Letzte Aktivierung ist kein aktueller Zustand oder Wirkungsbeleg.');
  }else if(kind==='automation'){
    expect(['supplied','not_supplied'].includes(row.enabled_status)&&
      (row.enabled_status!=='supplied'||typeof n.enabled==='boolean'),'Keine explizite Aktivierungseinstellung.');
    pair(doc,fields,'Aktivierungseinstellung (angegeben)',row.enabled_status==='supplied'?
      (n.enabled?'Aktiviert':'Deaktiviert'):'Nicht bereitgestellt',H+'__native-enabled');
    const links=rows(row.rule_links);
    add(entry,doc,'p',H+'__note','Aktivierungseinstellung und gemeldeter Zustand sind kein Beleg eines aktuellen Regellaufs.');
    if(!links.length)add(entry,doc,'p',H+'__note','Kein expliziter Regelgraphbezug bereitgestellt.');
    else{
      const list=add(entry,doc,'ul',H+'__graph-links');
      for(const link of links)graphEvidence(doc,list,link,zone,n);
    }
  }else{
    add(entry,doc,'p',H+'__note','Skript-Innenstruktur nicht bereitgestellt. Gemeldeter Zustand ist kein Beleg eines ausgeführten Teilpfades oder einer Wirkung.');
  }
}
function nativeInventory(doc,card,zone,result){
  const section=add(card,doc,'section',H+'__native-inventory');
  const scriptsDeclared=!!(result&&Object.hasOwn(result,'scripts'));
  add(section,doc,'h4','',scriptsDeclared?'Szenen, Automationen und Skripte':'Szenen und Automationen');
  if(!result){add(section,doc,'p',H+'__note','Keine native Inventarliste für diese Zone übergeben.');return;}
  const seen=new Set();
  const groups=[['scene','scenes','Szenen'],['automation','automations','Automationen']];
  if(scriptsDeclared)groups.push(['script','scripts','Skripte']);
  for(const [kind,key,title] of groups){
    add(section,doc,'h5','',title);
    const list=rows(result[key]);
    if(!list.length){add(section,doc,'p',H+'__note','Keine entsprechenden nativen Datensätze in der bereitgestellten Zuordnungsliste.');continue;}
    const ul=add(section,doc,'ul',H+'__native-list');
    for(const row of list){
      const identity=JSON.stringify([kind,row.native?.native_id]);
      expect(!seen.has(identity),'Mehrfache native Zuordnungszeile.');seen.add(identity);
      nativeRow(doc,ul,row,zone,kind);
    }
  }
  const unresolved=rows(result.unresolved_associations);
  if(unresolved.length){
    add(section,doc,'h5','','Zuordnung ohne bereitgestellten Datensatz');
    const ul=add(section,doc,'ul',H+'__unresolved');
    for(const row of unresolved){
      expect(scopeMatches(row.association?.scope,zone)&&id(row.association.native_id)&&
        (['scene','automation'].includes(row.association.kind)||
          (scriptsDeclared&&row.association.kind==='script'))&&row.status==='unknown',
      'Ungültige ungeklärte native Zuordnung.');
      const kind=row.association.kind,key=JSON.stringify([kind,row.association.native_id]);
      expect(!seen.has(key),'Mehrfache native Zuordnungszeile.');seen.add(key);
      add(ul,doc,'li','',(kind==='scene'?'Szene':kind==='automation'?'Automation':'Skript')+': '+row.association.native_id+' · Datensatz nicht bereitgestellt');
    }
  }
  add(section,doc,'p',H+'__note',text(result.statement_limit));
}
// Read the actual optional House profile summary as presentation only. A
// voluntary selection is distinct from the ordinary member report and does
// not prove media capability, playback or effect. Do not repair malformed
// optional summary rows with any other profile or member value.
const PROFILE_PRESENTATION=Object.freeze({
  EXPLICIT_PROFILE_SELECTED:['selected','Ausdrücklich ausgewählt'],
  EXPLICIT_NO_PROFILE_SELECTED:['not_selected','Ausdrücklich kein Profil ausgewählt'],
  NO_PROFILE_SELECTION_SUPPLIED:['not_supplied','Keine Profilwahl vorgelegt'],
  MULTIPLE_PROFILE_SELECTIONS:['ambiguous','Mehrdeutige Profilwahl'],
  PROFILE_SELECTION_SCOPE_MISMATCH:['context_mismatch','Profilwahl passt nicht zum Zonenkontext'],
  PROFILE_MEDIA_MEMBER_NOT_LOCAL:['context_mismatch','Angegebener Medienbezug gehört nicht zu dieser Zone'],
  INVALID_PROFILE_SELECTION:['invalid','Ungültige vorgelegte Profilwahlangabe'],
  INVALID_PROFILE_SELECTION_LIST:['invalid','Ungültige vorgelegte Profilwahlliste']
});
function profileSummary(doc,fields,zone,data){
  const supplied=zone.selected_profile,keys=['status','reason','profile_id','label','media_member_id'];
  const presentation=supplied&&typeof supplied==='object'&&!Array.isArray(supplied)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(supplied))&&
    Reflect.ownKeys(supplied).length===keys.length&&keys.every(key=>Object.hasOwn(supplied,key))&&
    Object.hasOwn(PROFILE_PRESENTATION,supplied.reason)?PROFILE_PRESENTATION[supplied.reason]:null;
  const valid=!!presentation&&supplied.status===presentation[0]&&
    (supplied.status==='selected'?
      id(supplied.profile_id)&&typeof supplied.label==='string'&&supplied.label.trim().length>0&&
        (supplied.media_member_id===null||(id(supplied.media_member_id)&&
          data.perZone.get(zone.zone_id).has(supplied.media_member_id))):
      supplied.profile_id===null&&supplied.label===null&&supplied.media_member_id===null);
  const caption=pair(doc,fields,'Freiwillige Profilwahl',valid?presentation[1]:'Ungültige vorgelegte Profilwahlangabe',H+'__profile-status');
  caption.setAttribute('data-profile-status',valid?supplied.status:'invalid');
  if(valid)caption.setAttribute('data-profile-reason',supplied.reason);
  if(valid&&supplied.status==='selected'){
    pair(doc,fields,'Ausgewähltes Profil (angegeben)',supplied.label,H+'__profile-label');
    pair(doc,fields,'Profilkennung (angegeben)',supplied.profile_id);
    if(supplied.media_member_id!==null)pair(doc,fields,'Angegebener Medienbezug',supplied.media_member_id,H+'__profile-member');
  }
  pair(doc,fields,'Einordnung der Profilwahl','Freiwillige Angabe, getrennt vom gemeldeten Medienzustand; keine Ausführung oder Wirkung.');
}
// One read-only presentation over the same Zone/House projection. A native
// disclosure creates no navigation owner, new member, reference or report.
// Its summary remains reachable with the browser's normal keyboard behavior.
function disclosure(doc,parent,klass,label,group){
  const detail=add(parent,doc,'details',klass);
  detail.setAttribute('data-overview-group',group);
  add(detail,doc,'summary',H+'__disclosure-title',label);
  return detail;
}
function moduleSummary(doc,parent,zone,module,data,formatted){
  const item=add(parent,doc,'section',H+'__module-summary');
  item.setAttribute('data-module-id',module.module_id);
  add(item,doc,'h5','',module.module_id);
  for(const role of ROLES)roleSummary(doc,item,zone,module,role,data,formatted);
}
function zoneCard(doc,root,zone,data,formatted,formatZone){
  const card=add(root,doc,'article',H+'__zone');
  card.setAttribute('data-zone-id',zone.zone_id);
  add(card,doc,'h3','','Zone '+formatZone(zone.zone_id)); // no name inference
  const primary=add(card,doc,'section',H+'__primary');
  primary.setAttribute('data-overview-group','primary');
  const fields=add(primary,doc,'dl',H+'__fields');
  fields.setAttribute('data-overview-group','metrics');
  const p=zone.reported_presence;
  expect(p&&Object.hasOwn(STATUS_TEXT,zone.presence?.status),'Angegebene Zonen-Anwesenheitsmeldung erforderlich.');
  const explicitAnchor=Object.hasOwn(zone,'native_zone_occupancy');
  if(explicitAnchor){
    const occupancy=zone.native_zone_occupancy;
    const caption=pair(doc,fields,'Anwesenheitsmeldung im Überblick (nativer Zonenanker)',
      nativeOccupancyText(occupancy),H+'__presence');
    caption.setAttribute('data-presence-source','native_anchor');
    caption.setAttribute('data-occupancy-status',occupancy.status);
  }else{
    pair(doc,fields,'Anwesenheitsmeldung im Überblick',presenceText(p.display_state),H+'__presence');
  }
  // An actual configured room reference belongs to the primary metrics,
  // even when its report is unavailable. An unset/undeclared/unresolved
  // reference belongs only to setup details, never to the metric list.
  const measurement=data.areaReferences.get(zone.zone_id);
  if(measurement)for(const kind of ['temperature','relative_humidity']){
    const b=measurement.area.bindings[kind];
    if(b.configuration_status!=='configured')continue;
    const canonicalMember=data.members.get(b.report_member_id);
    expect(canonicalMember&&canonicalMember.memberships.some(m=>m.zone_id===zone.zone_id),
      'Area-Referenzmeldung gehört nicht zur Haus-Zonenmitgliedschaft.');
    const caption=b.report_status==='reported'&&canonicalMember.report.status==='conflicting_reports'?
      REPORT_TEXT.conflicting_reports:areaMeasurementCaption(b,measurement.reports.get(b.report_member_id));
    const summary=pair(doc,fields,kind==='temperature'?'Raumtemperatur':'Raumfeuchte',caption,H+'__area-reference-value');
    summary.setAttribute('data-area-measurement',kind);
    summary.setAttribute('data-configuration-status',b.configuration_status);
    summary.setAttribute('data-report-status',b.report_status);
    summary.setAttribute('data-reference-id',b.reference_id);
  }
  pair(doc,fields,'Deklarierte Mitglieder dieser Zone',String(zone.memberships.length));
  pair(doc,fields,'Davon in mehreren Zonen zugeordnet',String(zone.memberships.filter(m=>data.members.get(m.id).memberships.length>1).length));
  const modules=index(zone.modules,'module_id');
  const visible=[],unassigned=[];
  for(const module of modules.values()){
    const roles=ROLES.map(role=>{
      const b=module.roles?.[role];
      expect(b&&b.role===role&&Object.hasOwn(STATUS_TEXT,b.status),
        'Ungültiger bereitgestellter Modulbezug.');
      return b;
    });
    (roles.some(b=>b.status!=='absent')?visible:unassigned).push(module);
  }
  const section=add(primary,doc,'section',H+'__module-summaries');
  section.setAttribute('data-overview-group','lighting');
  add(section,doc,'h4','','Modulbezüge (Kurzansicht)');
  if(!modules.size)add(section,doc,'p',H+'__note','Keine Module deklariert.');
  else if(!visible.length)add(section,doc,'p',H+'__note','Keine Licht- oder Helligkeitszuordnung für die angegebenen Module.');
  for(const module of visible)moduleSummary(doc,section,zone,module,data,formatted);
  // Keep the original detailed facts available, but not repeated in the
  // compact summary. Native report/role evidence remains distinct.
  const detail=disclosure(doc,card,H+'__details','Zuordnungen, Module und native Details','zone-details');
  const detailFields=add(detail,doc,'dl',H+'__fields');
  pair(doc,detailFields,'Revision',revText(zone.revision));
  if(explicitAnchor){
    pair(doc,detailFields,'Anwesenheitsrolle (separat)',STATUS_TEXT[zone.presence.status]);
    pair(doc,detailFields,'Gemeldete Rollenmeldung (separat)',presenceText(p.display_state),H+'__presence-role');
  }else{
    pair(doc,detailFields,'Anwesenheitsbezug',STATUS_TEXT[zone.presence.status]);
  }
  if(p.global_report_status==='conflicting_reports'){
    pair(doc,detailFields,explicitAnchor?'Gemeinsamer Rollen-Meldebezug':'Gemeinsamer Meldebezug',REPORT_TEXT.conflicting_reports);
    if(p.supplied_state!==null)pair(doc,detailFields,explicitAnchor?
      'Lokal bereitgestellte Rollenmeldung (nicht eindeutig im Überblick)':'Lokal bereitgestellte Meldung (nicht eindeutig im Überblick)',presenceText(p.supplied_state));
  }
  if(measurement)for(const kind of ['temperature','relative_humidity']){
    const b=measurement.area.bindings[kind];
    if(b.configuration_status==='configured')continue;
    const setup=pair(doc,detailFields,kind==='temperature'?'Raumtemperatur (Referenz)':'Raumfeuchte (Referenz)',
      areaMeasurementCaption(b,null),H+'__area-reference-setup');
    setup.setAttribute('data-area-measurement',kind);
    setup.setAttribute('data-configuration-status',b.configuration_status);
    setup.setAttribute('data-report-status',b.report_status);
  }
  if(Object.hasOwn(zone,'selected_profile'))profileSummary(doc,detailFields,zone,data);
  if(unassigned.length){
    const remaining=add(detail,doc,'section',H+'__unassigned-modules');
    add(remaining,doc,'h4','','Weitere deklarierte Module (ohne Licht-/Helligkeitszuordnung)');
    for(const module of unassigned)moduleSummary(doc,remaining,zone,module,data,formatted);
  }
  nativeInventory(doc,detail,zone,data.inventories.get(zone.zone_id));
}
// Display labels only: qualify each already admitted identity once. Never
// use a label as a scope key or invoke the formatter during later rendering.
function qualifyDisplayLabels(ids,options,key){
  let formatter;
  try{formatter=Object.getOwnPropertyDescriptor(options,key)?.value;}
  catch{/* optional formatter is not usable */}
  const labels=new Map();
  for(const id of ids){
    if(labels.has(id))continue;
    let label=id;
    if(typeof formatter==='function'){
      try{
        const candidate=formatter(id);
        if(typeof candidate==='string'&&candidate.trim().length>0)label=candidate;
      }catch{/* preserve the exact existing ID */}
    }
    labels.set(id,label);
  }
  return {labels,named:typeof formatter==='function'};
}

// Only explicit warning states receive emphasis. A switch, a free-form
// value or an absent report cannot tell us whether a household is safe.
const WARNINGS=new Map([['warning','Warnung'],['alarm','Alarm'],['alert','Alarm'],
  ['critical','Kritisch'],['error','Fehler'],['fault','Störung'],['problem','Problem']]);
function reportCaption(member,formatted){
  const {report}=member;
  if(report.status==='conflicting_reports')return ['conflict','Widerspruch'];
  if(report.status==='not_supplied')return ['unknown','Keine Meldung'];
  const state=report.value.state;
  const warning=WARNINGS.get(state);
  if(warning)return ['warning',warning];
  const value=formatted.get(member.id);
  if(!state||state==='unknown'||state==='unavailable')return ['unknown',value];
  if(report.supplied_in_zone_ids.length<member.memberships.length)return ['unknown',value+' · teils ohne Meldung'];
  return ['reading',value];
}
function rawReport(value){
  const state=value.state===null?'Ohne Wert':value.state===''?'Leerer Wert':value.state;
  return state+(value.unit?' '+value.unit:'')+
    (value.brightnessPct!=null?' · Helligkeit '+value.brightnessPct+' %':'')+
    (value.source_id?' · Quelle '+value.source_id:' · Quelle nicht angegeben')+
    (value.reported_at?' · '+value.reported_at:'');
}
function reportTitle(label,id,entity){
  if(label!==id&&label!==entity)return label;
  // An entity's object name is a readable fallback, never a new identifier.
  const words=entity?.split('.').slice(1).join(' ').replace(/_+/g,' ').trim();
  return words?words.charAt(0).toUpperCase()+words.slice(1):'Ohne Namen';
}
function appendReport(doc,parent,item){
  const row=add(parent,doc,'details',H+'__member');
  row.setAttribute('data-member-id',item.id);
  row.setAttribute('data-report-status',item.status);
  row.setAttribute('data-priority',item.priority);
  const summary=add(row,doc,'summary',H+'__disclosure-title');
  add(summary,doc,'span',H+'__member-title',item.label);
  add(summary,doc,'span',H+'__member-value',item.caption);
  add(summary,doc,'span',H+'__member-zones',item.zones.length>2?item.zones.length+' Zonen':item.zones.join(' · '));
  const entity=item.entity&&item.entity!==item.id?'Entität '+item.entity+' · ':'';
  add(row,doc,'p',H+'__member-source',entity+'ID '+item.id);
  const details=add(row,doc,'ul',H+'__memberships');
  for(const line of item.lines)add(details,doc,'li','',line.text).setAttribute('data-report-zone',line.zone);
  return summary;
}
const REPORT_PAGE=12;
const foldReport=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
// Only the current detached projection is searchable. Render new rows on
// demand, keeping expanded rows and their original IDs on "Weitere anzeigen".
function pageReports(doc,section,title,entries){
  for(const item of entries)item.match=foldReport(
    [item.label,item.id,item.entity,item.caption,item.state,...item.zones].join(' '));
  const filter=add(section,doc,'input','ps-report-filter');
  filter.setAttribute('type','search');
  filter.setAttribute('placeholder','Name, Zone, Wert oder Entitäts-ID');
  filter.setAttribute('aria-label',title+' durchsuchen');
  const count=add(section,doc,'p','ps-report-count');
  count.setAttribute('role','status');
  const list=add(section,doc,'div',H+'__report-page');
  const more=add(section,doc,'button','ps-report-more','Weitere anzeigen');
  more.setAttribute('type','button');
  let matches=entries,shown=0;
  function next(focusNew){
    const limit=Math.min(shown+REPORT_PAGE,matches.length);
    let first;
    while(shown<limit){
      const summary=appendReport(doc,list,matches[shown++]);
      first??=summary;
    }
    count.textContent=matches.length===0?'Keine Treffer':
      shown<matches.length?shown+' von '+matches.length+' Treffern':shown+' Treffer';
    if(focusNew)first?.focus();
    more.hidden=shown===matches.length;
  }
  filter.addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();event.stopPropagation();}
  });
  filter.addEventListener('input',()=>{
    const term=foldReport(filter.value);
    matches=term?entries.filter(item=>item.match.includes(term)):entries;
    shown=0;list.textContent='';next(false);
  });
  more.addEventListener('click',()=>next(true));
  // A shared member can remount this same snapshot in another zone.
  // Only rebuild up to its old page, without moving keyboard focus.
  section.addEventListener('ps-report-reveal',event=>{
    const target=matches.findIndex(item=>item.id===event.detail);
    while(target>=shown&&shown<matches.length)next(false);
  });
  next(false);
}
function houseReports(doc,root,data,formatted,formatZone,labels,entities){
  const panel=add(root,doc,'section',H+'__members');
  panel.setAttribute('data-overview-group','house-members');
  if(!data.members.size){add(panel,doc,'p',H+'__note','Keine Meldungen.');return;}
  const groups={attention:[],unknown:[],readings:[]},local=new Map();
  for(const member of data.members.values()){
    const [priority,caption]=reportCaption(member,formatted);
    const group=priority==='reading'?'readings':priority==='unknown'?'unknown':'attention';
    const {id,report}=member,entity=entities?.get(id);
    const label=reportTitle(labels.get(id),id,entity);
    const zones=member.memberships.map(m=>formatZone(m.zone_id));
    const lines=member.memberships.map((m,i)=>{
      let value=report.value;
      // Conflicts have no canonical value. Retain each local observation
      // without choosing a winner or copying across zones.
      if(priority==='conflict'&&m.report_supplied){
        if(!local.has(m.zone_id))local.set(m.zone_id,index(data.originals.get(m.zone_id).members,'id'));
        value=local.get(m.zone_id).get(id);
        expect(value?.snapshot_id===member.snapshot_id,'Zonenmeldung ohne passenden Zeitbezug.');
      }
      return {zone:m.zone_id,text:zones[i]+' · '+basisText(m.basis)+' · '+(m.report_supplied?rawReport(value):'Keine Meldung')};
    });
    groups[group].push({id,entity,priority,caption,label,zones,lines,status:report.status,state:report.value?.state});
  }
  const sort=new Intl.Collator('de',{numeric:true});
  for(const [key,title] of [['attention','Warnungen und Konflikte'],['unknown','Unklar'],
      ['readings','Weitere Meldungen']]){
    const entries=groups[key];
    if(!entries.length)continue;
    entries.sort((a,b)=>sort.compare(a.label,b.label));
    const section=disclosure(doc,panel,H+'__report-group',title+' · '+entries.length,key);
    section.setAttribute('data-group',key);
    if(key==='attention')section.setAttribute('open','');
    if(key!=='attention'&&entries.length>REPORT_PAGE)pageReports(doc,section,title,entries);
    else for(const item of entries)appendReport(doc,section,item);
  }
}

/**
 * Render one read-only existing app overview; the caller owns any later mount
 * or selection. stockSnapshotText is the existing supplied passive formatter.
 */
export function renderHouseOverview(document,appReadView,options){
  expect(document&&typeof document.createElement==='function'&&options&&typeof options==='object'&&
    !Array.isArray(options)&&Reflect.ownKeys(options).every(k=>['stockSnapshotText','formatZone','formatHouseMember','formatHouseEntity'].includes(k))&&
    (!Object.hasOwn(options,'formatHouseEntity')||Object.hasOwn(options,'formatHouseMember'))&&Object.hasOwn(options,'stockSnapshotText')&&
    typeof options.stockSnapshotText==='function','DOM und bestehender Meldewert-Formatter erforderlich.');
  const data=prepare(appReadView),{house,zones,members}=data;
  const {labels:zoneLabels,named}=qualifyDisplayLabels(zones.keys(),options,'formatZone');
  const formatZone=id=>zoneLabels.get(id)??id;
  // A local presentation lookup, not a second store: format each consistently
  // reported global member at most once in this detached render.
  const formatted=new Map();
  for(const member of members.values()){
    const value=memberValue(member,options.stockSnapshotText);
    if(value!==null)formatted.set(member.id,value);
  }
  const overview=el(document,'section',H);
  overview.setAttribute('aria-label','Hausübersicht');
  let root=overview;
  if(Object.hasOwn(options,'formatHouseMember')){
    const names=qualifyDisplayLabels(members.keys(),options,'formatHouseMember');
    expect(names.named,'Namensfunktion für Hausmeldungen erforderlich.');
    const entities=Object.hasOwn(options,'formatHouseEntity')?
      qualifyDisplayLabels(members.keys(),options,'formatHouseEntity'):null;
    expect(!entities||entities.named,'Entitätsfunktion für Hausmeldungen erforderlich.');
    overview.setAttribute('data-overview-layout','reports');
    add(overview,document,'h2','','Hausmeldungen · Stand beim Abruf');
    houseReports(document,overview,data,formatted,formatZone,names.labels,entities?.labels);
    root=disclosure(document,overview,H+'__snapshot','Zonendetails · Stand beim Abruf ('+zones.size+')','snapshot');
  }else{
    root.setAttribute('data-overview-layout','compact');
    add(root,document,'h2','','Hausübersicht');
  }
  overview.setAttribute('data-snapshot-id',house.snapshot_id);
  add(root,document,'p',H+'__note','Snapshot: '+house.snapshot_id+'. Gemeldete Zustände sind keine Aussage über tatsächliche physische Anwesenheit.');
  // Only the app's named zone overview adds this line. Keep raw snapshot
  // views unchanged. Count no role reports or devices in place of anchors.
  let on=0,off=0,declared=false;
  for(const zone of zones.values()){
    if(!Object.hasOwn(zone,'native_zone_occupancy'))continue;
    declared=true;
    const fact=zone.native_zone_occupancy;
    if(fact.status!=='reported')continue;
    if(fact.display_state==='on')on++;
    if(fact.display_state==='off')off++;
  }
  if(named&&declared){
    const known=on+off,unknown=zones.size-known;
    const coverage=zones.size===1?(known?'Eine angezeigte Zone mit Meldung.':'Für die angezeigte Zone fehlt die Meldung.'):
      'Meldungen aus '+known+' von '+zones.size+' angezeigten Zonen.';
    add(root,document,'p',H+'__occupancy','Zonenpräsenz · Ein '+on+' · Aus '+off+' · Unbekannt '+unknown+
      '. '+coverage+(unknown?' Abdeckung lückenhaft.':''));
  }
  const totals=add(root,document,'dl',H+'__fields');
  pair(document,totals,'Deklarierte Zonen',String(zones.size));
  pair(document,totals,'Eindeutige Mitglieder',String(members.size));
  pair(document,totals,'In mehreren Zonen zugeordnete Mitglieder',String([...members.values()].filter(m=>m.memberships.length>1).length));
  pair(document,totals,'Native Inventarangaben',data.inventoryStatus==='provided'?'Für ausgewählte Zonen bereitgestellt':
    data.inventoryStatus==='empty'?'Ausdrücklich keine Inventaranfrage':'Nicht bereitgestellt');
  const cards=add(root,document,'section',H+'__zones');
  if(!zones.size)add(cards,document,'p',H+'__note','Keine Zonen in der bereitgestellten Ansicht.');
  for(const zone of zones.values())zoneCard(document,cards,zone,data,formatted,formatZone);
  if(root===overview)legacyPool(document,root,members,formatted,formatZone);
  add(root,document,'p',H+'__note',text(house.statement_limit));
  add(root,document,'p',H+'__note',text(appReadView.statement_limit));
  return overview;
}
function legacyPool(document,root,members,formatted,formatZone){
  const global=disclosure(document,root,H+'__members','Mitglieder im Haus (je Kennung einmal)','house-members');
  if(!members.size)add(global,document,'p',H+'__note','Keine Mitgliedschaften bereitgestellt.');
  else{
    const list=add(global,document,'ul',H+'__member-list');
    for(const member of members.values()){
      const row=add(list,document,'li',H+'__member');
      row.setAttribute('data-member-id',member.id);
      row.setAttribute('data-report-status',member.report.status);
      add(row,document,'p',H+'__member-title',member.id);
      add(row,document,'p',H+'__member-status',REPORT_TEXT[member.report.status]);
      if(formatted.has(member.id))add(row,document,'p',H+'__member-value',formatted.get(member.id));
      const memberships=add(row,document,'ul',H+'__memberships');
      for(const m of member.memberships)add(memberships,document,'li','',
        formatZone(m.zone_id)+' · '+basisText(m.basis)+' · '+(m.report_supplied?'Meldung bereitgestellt':'Meldung nicht bereitgestellt'));
    }
  }
}
