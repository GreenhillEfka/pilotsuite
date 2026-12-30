/**
 * Shared detached passive local device inventory section.
 * The existing DeviceInventory projection and selected zone scope are the
 * sole data inputs; grouping rows are references, never repeated State rows.
 */
import {validateCameraPreviewMetadata} from '../../../../pilotsuite/web/zone-device-inventory.mjs';

const SCOPE=['zone_id','revision','snapshot_id'];
const ROLE={presence:'Anwesenheit',light:'Licht',lux:'Helligkeit'};
const BINDING={known:'Eindeutiger gemeldeter Bezug',unavailable:'Bezug ohne geeignete Meldung',
  absent:'Kein Bezug deklariert',ambiguous:'Mehrere deklarierte Bezüge, keine Auswahl'};
const REPORT={supplied:'Meldung geliefert',unknown:'Meldung unbekannt',
  unavailable:'Meldung nicht verfügbar',not_supplied:'Keine Meldung vorgelegt'};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>Object.hasOwn(v,i));
const exact=(v,k)=>plain(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const scopeOK=v=>exact(v,SCOPE)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id);
const sameScope=(a,b)=>scopeOK(a)&&scopeOK(b)&&SCOPE.every(k=>a[k]===b[k]);
const nullableId=v=>v===null||id(v);
const literal=v=>v===null||typeof v==='string';
const uniqueIds=a=>arr(a)&&a.every(id)&&new Set(a).size===a.length;

function checkRows(projection,expectedScope){
  if(!plain(projection)||projection.schema!=='pilotsuite.passive-zone-device-inventory/1'||
      !sameScope(projection.scope,expectedScope)||!arr(projection.rows))return null;
  const rows=new Map(),entities=new Set();
  for(const row of projection.rows){
    if(!plain(row)||!id(row.member_id)||!id(row.entity_id)||rows.has(row.member_id)||entities.has(row.entity_id)||
        !plain(row.membership)||row.membership.id!==row.member_id||!uniqueIds(row.membership.basis)||
        row.membership.basis.some(v=>!['direct','effective'].includes(v))||
        !Object.hasOwn(REPORT,row.report_status))return null;
    if(row.report===null){if(row.report_status!=='not_supplied')return null;}
    else{
      if(!plain(row.report)||row.report.id!==row.member_id||row.report.snapshot_id!==expectedScope.snapshot_id||
          !literal(row.report.state)||row.report_status==='not_supplied')return null;
      // Validate the supplied report status in both directions. No substitution
      // or classification of additional state values happens in this renderer.
      const state=row.report.state;
      const expectedStatus=state===null||state===''||state==='unknown'?'unknown':
        state==='unavailable'?'unavailable':'supplied';
      if(row.report_status!==expectedStatus)return null;
    }
    const n=row.native;
    if(n!==null&&(!plain(n)||n.member_id!==row.member_id||n.entity_id!==row.entity_id||
        n.snapshot_id!==expectedScope.snapshot_id||!nullableId(n.device_id)||!literal(n.device_label)||
        (n.device_id===null&&n.device_label!==null)||!nullableId(n.domain)||!nullableId(n.device_class)||!literal(n.label)||
        !arr(n.aliases)||!n.aliases.every(v=>typeof v==='string'&&v.trim().length>0)||
        !nullableId(n.original_target)))return null;
    if(n!==null){
      try{validateCameraPreviewMetadata(n);}catch{return null;}
    }
    rows.set(row.member_id,row);entities.add(row.entity_id);
  }
  return rows;
}

// Check only supplied group index/identity consistency. Never create or
// choose a category, device, role or reference on behalf of the producer.
function checkGroups(p,rows){
  const hasRefs=ids=>uniqueIds(ids)&&ids.every(id=>rows.has(id));
  if(!arr(p.domain_groups)||!arr(p.device_groups)||!arr(p.role_groups)||
      !hasRefs(p.unassigned_device_member_ids)||!hasRefs(p.unassigned_role_member_ids))return false;
  const domainKeys=new Set(), domainMembers=new Set();
  for(const g of p.domain_groups){
    if(!plain(g)||!nullableId(g.domain)||domainKeys.has(g.domain)||!arr(g.classes))return false;
    domainKeys.add(g.domain);
    const classKeys=new Set();
    for(const c of g.classes){
      if(!plain(c)||!nullableId(c.device_class)||classKeys.has(c.device_class)||!hasRefs(c.member_ids)||!c.member_ids.length)return false;
      classKeys.add(c.device_class);
      for(const mid of c.member_ids){
        const row=rows.get(mid);
        if(domainMembers.has(mid)||(row.native?.domain??null)!==g.domain||
            (row.native?.device_class??null)!==c.device_class)return false;
        domainMembers.add(mid);
      }
    }
  }
  if(domainMembers.size!==rows.size)return false;
  const deviceKeys=new Set(),deviceMembers=new Set();
  for(const g of p.device_groups){
    if(!plain(g)||!id(g.device_id)||deviceKeys.has(g.device_id)||!literal(g.label)||!hasRefs(g.member_ids)||!g.member_ids.length)return false;
    deviceKeys.add(g.device_id);
    let suppliedLabel=false;
    for(const mid of g.member_ids){
      const native=rows.get(mid).native;
      if(deviceMembers.has(mid)||native?.device_id!==g.device_id)return false;
      if(native.device_label!==null){
        if(native.device_label!==g.label)return false;
        suppliedLabel=true;
      }
      deviceMembers.add(mid);
    }
    if(g.label!==null&&!suppliedLabel)return false;
  }
  for(const mid of p.unassigned_device_member_ids){
    if(deviceMembers.has(mid)||(rows.get(mid).native?.device_id??null)!==null)return false;
    deviceMembers.add(mid);
  }
  if(deviceMembers.size!==rows.size)return false;
  const roleKeys=new Set(),declaredRoleMembers=new Set();
  for(const g of p.role_groups){
    if(!plain(g)||!Object.hasOwn(ROLE,g.role)||
        (g.role==='presence'?g.module_id!==null:!id(g.module_id))||
        !plain(g.binding)||g.binding.role!==g.role||!Object.hasOwn(BINDING,g.binding.status)||
        !arr(g.references)||!hasRefs(g.member_ids))return false;
    const key=JSON.stringify([g.module_id,g.role]);
    if(roleKeys.has(key))return false;
    roleKeys.add(key);
    const refs=new Set(),groupMembers=new Set();
    for(const r of g.references){
      if(!plain(r)||!id(r.reference_id)||refs.has(r.reference_id)||!hasRefs(r.member_ids)||
          (r.report_member_id!==null&&!rows.has(r.report_member_id)))return false;
      refs.add(r.reference_id);
      r.member_ids.forEach(mid=>groupMembers.add(mid));
      if(r.report_member_id!==null)groupMembers.add(r.report_member_id);
    }
    if(!uniqueIds(g.binding.reference_ids)||g.binding.reference_ids.length!==refs.size||
        !g.binding.reference_ids.every(ref=>refs.has(ref))||
        !(g.member_ids.length===groupMembers.size&&g.member_ids.every(mid=>groupMembers.has(mid))))return false;
    if(['absent','ambiguous'].includes(g.binding.status)){
      if(g.binding.reference_id!==null||g.binding.report_member_id!==null||
          (g.binding.status==='absent'?g.references.length!==0:g.references.length<2))return false;
    }else{
      const selected=g.references.find(r=>r.reference_id===g.binding.reference_id);
      if(!selected||g.references.length!==1||selected.report_member_id!==g.binding.report_member_id||
          (g.binding.status==='known'&&(g.binding.report_member_id===null||
            rows.get(g.binding.report_member_id)?.report_status!=='supplied')))return false;
    }
    g.member_ids.forEach(mid=>declaredRoleMembers.add(mid));
  }
  // Every actual inventory includes the single zone-wide presence declaration,
  // even when absent. Existing roleKeys rejects any duplicate of this group.
  if(!roleKeys.has(JSON.stringify([null,'presence'])))return false;
  for(const mid of p.unassigned_role_member_ids){
    if(declaredRoleMembers.has(mid))return false;
    declaredRoleMembers.add(mid);
  }
  return declaredRoleMembers.size===rows.size;
}

const STYLE={
  section:'display:grid;gap:.75rem;min-width:0;overflow-wrap:anywhere',
  grid:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;list-style:none;padding:0;margin:0',
  list:'display:grid;gap:.35rem;list-style:none;padding:0;margin:0',
  card:'border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.55rem;min-width:0;overflow-wrap:anywhere',
  group:'border:1px solid var(--divider-color,#8886);border-radius:.4rem;padding:.45rem;min-width:0',
  title:'font-weight:600;margin:.05rem 0',
  muted:'font-size:.86rem;margin:.05rem 0;overflow-wrap:anywhere',
  value:'font-weight:600;margin:.2rem 0;overflow-wrap:anywhere',
};
function create(document,tag,cls,content,style){
  const el=document.createElement(tag);el.className=cls;
  if(content!==undefined)el.textContent=content;
  if(style)el.setAttribute('style',style);
  return el;
}
function itemText(document,cls,value){
  return create(document,'p',cls,value,STYLE.muted);
}
const displayLiteral=(value,fallback)=>typeof value==='string'&&value.trim()!==''?value:fallback;
const unknown='nicht angegeben';
const basisText=b=>b.length?b.map(v=>v==='direct'?'direkt angegeben':'wirksam angegeben').join(' · ')
  :'nicht angegeben';
function referenceList(document,ids,rows){
  const result=create(document,'ul','ps-device-inventory__member-refs',undefined,STYLE.list);
  for(const mid of ids){
    const row=rows.get(mid);
    const label=displayLiteral(row.native?.label,mid);
    const item=create(document,'li','ps-device-inventory__member-ref',
      label===mid?mid:label+' ('+mid+')',STYLE.muted);
    item.setAttribute('data-member-ref',mid);
    result.append(item);
  }
  return result;
}
function rowCard(document,row,formatter){
  const card=create(document,'li','ps-device-inventory__member-row',undefined,STYLE.card);
  card.setAttribute('data-member-id',row.member_id);
  card.setAttribute('data-report-status',row.report_status);
  const title=displayLiteral(row.native?.label,row.entity_id);
  card.append(create(document,'h5','ps-device-inventory__member-title',title,STYLE.title),
    itemText(document,'ps-device-inventory__entity-id','Entität: '+row.entity_id),
    itemText(document,'ps-device-inventory__stable-member','Mitglied: '+row.member_id),
    itemText(document,'ps-device-inventory__basis','Mitgliedschaft: '+basisText(row.membership.basis)),
    itemText(document,'ps-device-inventory__report-status',REPORT[row.report_status]));
  if(row.report_status==='supplied'){
    if(typeof formatter!=='function')throw new TypeError('Expected existing passive state formatter.');
    const value=formatter(row.report);
    if(typeof value!=='string')throw new TypeError('Expected literal formatted passive state.');
    card.append(create(document,'p','ps-device-inventory__report-value',value,STYLE.value));
  }
  if(row.native===null)card.append(itemText(document,'ps-device-inventory__native-unknown','Keine Zusatzmetadaten vorgelegt.'));
  else {
    const n=row.native;
    card.append(itemText(document,'ps-device-inventory__category','Domäne: '+(n.domain??unknown)),
      itemText(document,'ps-device-inventory__device-class','Geräteklasse: '+(n.device_class??unknown)),
      itemText(document,'ps-device-inventory__device-id','Geräte-ID: '+(n.device_id??unknown)));
    card.append(itemText(document,'ps-device-inventory__device-label','Gerätebezeichnung: '+(n.device_label??unknown)));
    if(n.aliases.length)card.append(itemText(document,'ps-device-inventory__aliases','Weitere Namen: '+n.aliases.join(' · ')));
    if(Object.hasOwn(n,'camera_preview')){
      const p=n.camera_preview;
      card.append(itemText(document,'ps-device-inventory__camera-preview-kind',
        'Vorschauart: '+(p.preview_kind==='still'?'Standbild gemeldet':'unbekannt')),
        itemText(document,'ps-device-inventory__camera-captured-at',
          'Aufnahmezeit: '+(p.captured_at===null?'unbekannt':p.captured_at+' (gemeldet)')));
      if(p.reported_at!==null)card.append(itemText(document,'ps-device-inventory__camera-reported-at',
        'Zeit der Vorschau-Meldung: '+p.reported_at+' (gemeldet)'));
      if(p.fetched_at!==null)card.append(itemText(document,'ps-device-inventory__camera-fetched-at',
        'Abrufzeit laut Metadaten: '+p.fetched_at));
      card.append(itemText(document,'ps-device-inventory__camera-preview-limit',
        'Vorschau-Metadaten; kein Nachweis des Bildinhalts oder seiner Aktualität.'));
    }
  }
  card.append(itemText(document,'ps-device-inventory__original-target','Original-Ziel (nur Referenz): '+(row.native?.original_target??unknown)));
  return card;
}
function groupBox(document,label,cls){
  const section=create(document,'section',cls,undefined,STYLE.group);
  section.append(create(document,'h4','ps-device-inventory__group-heading',label,STYLE.title));
  return section;
}

/** One canonical local member card, optional original reference text only. */
export function renderZoneDeviceInventory(document,projection,expectedScope,{stockSnapshotText}={}){
  if(!document||typeof document.createElement!=='function')throw new TypeError('Expected injected document.');
  const outer=create(document,'section','ps-device-inventory',undefined,STYLE.section);
  outer.setAttribute('aria-label','Geräte und Entitäten');
  outer.append(create(document,'h3','ps-device-inventory__heading','Geräte und Entitäten',STYLE.title),
    itemText(document,'ps-device-inventory__limit',
      'Lokale Mitgliedschaften und ausdrücklich gelieferte Metadaten. Mehrere lokale Bezüge zu einer Geräte-ID sind kein Nachweis zusätzlicher Geräte oder anderer Zonen. Gruppen verweisen auf die Mitgliedseinträge; sie zeigen keine weitere Zustandsmessung.'));
  const rows=checkRows(projection,expectedScope);
  if(!rows||!checkGroups(projection,rows)){
    outer.setAttribute('data-inventory-status','unavailable');
    outer.append(itemText(document,'ps-device-inventory__neutral','Kein zugeordnetes Geräteinventar verfügbar.'));
    return outer;
  }
  outer.setAttribute('data-inventory-status','supplied');
  if(!rows.size)outer.append(itemText(document,'ps-device-inventory__neutral','Keine lokalen Mitgliedseinträge vorgelegt.'));
  else {
  const memberBox=groupBox(document,'Mitglieder','ps-device-inventory__members');
  const list=create(document,'ul','ps-device-inventory__rows',undefined,STYLE.grid);
  list.setAttribute('aria-label','Lokale Geräte- und Entitätsmitglieder');
  for(const row of projection.rows)list.append(rowCard(document,row,stockSnapshotText));
  memberBox.append(list);outer.append(memberBox);
  }

  if(projection.device_groups.length||projection.unassigned_device_member_ids.length){
  const devices=groupBox(document,'Gerätebezüge','ps-device-inventory__devices');
  for(const g of projection.device_groups){
    const box=create(document,'div','ps-device-inventory__device-group',undefined,STYLE.group);
    box.append(create(document,'h5','ps-device-inventory__device-heading',displayLiteral(g.label,g.device_id),STYLE.title),
      itemText(document,'ps-device-inventory__group-device-id','Geräte-ID: '+g.device_id),
      itemText(document,'ps-device-inventory__member-count','Explizit zugeordnete lokale Mitglieder: '+g.member_ids.length),
      referenceList(document,g.member_ids,rows));
    if(g.member_ids.length>1)box.append(itemText(document,'ps-device-inventory__shared-local',
      'Mehrere lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID.'));
    devices.append(box);
  }
  if(projection.unassigned_device_member_ids.length)
    devices.append(itemText(document,'ps-device-inventory__unassigned-device','Keine Geräte-ID angegeben für:'),
      referenceList(document,projection.unassigned_device_member_ids,rows));
  outer.append(devices);
  }

  if(projection.domain_groups.length){
  const categories=groupBox(document,'Domänen und Geräteklassen','ps-device-inventory__categories');
  for(const domain of projection.domain_groups){
    const box=create(document,'div','ps-device-inventory__domain-group',undefined,STYLE.group);
    box.append(create(document,'h5','ps-device-inventory__domain-heading','Domäne: '+(domain.domain??unknown),STYLE.title));
    for(const c of domain.classes)box.append(itemText(document,'ps-device-inventory__class-heading',
      'Geräteklasse: '+(c.device_class??unknown)),referenceList(document,c.member_ids,rows));
    categories.append(box);
  }
  outer.append(categories);
  }

  const roles=groupBox(document,'Deklarierte Modul- und Zonenbezüge','ps-device-inventory__roles');
  for(const g of projection.role_groups){
    const box=create(document,'div','ps-device-inventory__role-group',undefined,STYLE.group);
    box.setAttribute('data-role',g.role);
    box.setAttribute('data-binding-status',g.binding.status);
    box.append(create(document,'h5','ps-device-inventory__role-heading',
      (g.module_id===null?'Zonenweit':'Modul '+g.module_id)+': '+ROLE[g.role],STYLE.title),
      itemText(document,'ps-device-inventory__role-status',BINDING[g.binding.status]),
      itemText(document,'ps-device-inventory__selected-reference','Ausgewählter Bezug: '+(g.binding.reference_id??unknown)));
    for(const ref of g.references){
      box.append(itemText(document,'ps-device-inventory__declared-reference','Deklarierter Bezug: '+ref.reference_id),
        itemText(document,'ps-device-inventory__reference-inputs','Deklarierte Eingangsmitglieder:'),
        referenceList(document,ref.member_ids,rows),
        itemText(document,'ps-device-inventory__reference-report','Designiertes meldendes Mitglied: '+(ref.report_member_id??unknown)));
    }
    roles.append(box);
  }
  if(projection.unassigned_role_member_ids.length)
    roles.append(itemText(document,'ps-device-inventory__unassigned-role','In keiner Rollendeklaration genannt:'),
      referenceList(document,projection.unassigned_role_member_ids,rows));
  outer.append(roles);
  return outer;
}
