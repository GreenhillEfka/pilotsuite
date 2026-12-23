const UID=/^pilotsuite_[a-f0-9]{32}$/;
const ENTITY=/^scene\.[a-z0-9_]{1,248}$/;

export function mountManagedSceneCatalog(host,{payload,anchor,actor,existingEntities=[]}={}){
  if(payload?.schema!=='pilotsuite/managed-scene-catalog/1'||payload.authorized!==true||
     typeof actor!=='string'||!actor||payload.actor!==actor||typeof anchor!=='string'||!anchor||payload.anchor!==anchor||
     !['available','unavailable','recovery_required'].includes(payload.status))return null;
  const doc=host.ownerDocument;
  const make=(tag,value='')=>{const el=doc.createElement(tag);el.textContent=value;return el;};
  const section=make('section');section.setAttribute('aria-label','In PilotSuite gespeicherte Szenen');
  const status=make('p');status.setAttribute('role','status');
  section.append(make('h3','In PilotSuite gespeicherte Szenen'),status);
  const existing=new Set(existingEntities);const uids=new Set(),entities=new Set();
  const valid=(row)=>{
    if(row?.zone!==anchor||typeof row.uid!=='string'||!UID.test(row.uid)||typeof row.entity!=='string'||!ENTITY.test(row.entity)||
       typeof row.name!=='string'||!row.name.trim()||row.name.length>120||/[\u0000-\u001f\u007f]/.test(row.name)||
       uids.has(row.uid)||entities.has(row.entity))return false;
    uids.add(row.uid);entities.add(row.entity);return true;
  };
  if(payload.status==='recovery_required'){
    const rows=payload.recovery;
    const validRevision=n=>Number.isSafeInteger(n)&&n>=1;
    if(!Array.isArray(rows)||!rows.length||rows.length>32||!rows.every(row=>valid(row)&&
       validRevision(row.previousRevision)&&validRevision(row.pendingRevision)&&
       row.pendingRevision===row.previousRevision+1&&
       [row.previousRevision,row.pendingRevision].includes(row.storedRevision)))return null;
    status.textContent='Szenenbearbeitung nach Unterbrechung gesperrt. Nur gespeicherter Stand, keine Freigabe und keine automatische Wiederherstellung.';
    const list=make('ul');
    for(const row of rows){
      const item=make('li',row.name+' · Gespeicherte Revision '+row.storedRevision+
        ' (vorher '+row.previousRevision+', geplant '+row.pendingRevision+'). '+
        (row.storedRevision===row.pendingRevision?'Änderung gespeichert; Ausführung nicht freigegeben.':
          'Änderung nicht gespeichert; ursprüngliche Revision vorhanden.'));
      item.dataset.managedSceneUid=row.uid;list.append(item);
    }
    section.append(list);host.append(section);return section;
  }
  if(payload.status!=='available'||!Array.isArray(payload.rows)||payload.rows.length>128||!payload.rows.every(valid)){
    status.textContent='Gespeicherte Szenen konnten für diese Zone nicht eindeutig gelesen werden.';
  }else{
    const list=make('ul');
    const rows=payload.rows.filter(row=>!existing.has(row.entity)).sort((a,b)=>a.name.localeCompare(b.name,'de')||a.uid.localeCompare(b.uid));
    for(const row of rows){const item=make('li',row.name);item.dataset.managedSceneUid=row.uid;list.append(item);}
    if(rows.length){section.append(list);status.textContent='Nur Übersicht · diese Liste startet keine Szene.';}
    else status.textContent='Keine zusätzlichen registrierten Szenen für diese Zone.';
  }
  host.append(section);return section;
}
