const roles={
  manual_override:'Manuelle Übersteuerung',
  productive_hold:'Nutzung hält die Zone aktiv',
  forgetting_safeguard:'Schutz gegen vergessenes Licht',
};
const entityId=/^(?:input_boolean|binary_sensor)\.[a-z0-9_]{1,128}$/;
const receipt=/^[A-Za-z0-9_-]{32}$/;

export function mountAfterrunGuardReview(host,{anchor,rule,helper,path,isCurrent,request,labelFor}){
  const doc=host.ownerDocument,el=(tag,text='')=>{
    const node=doc.createElement(tag);node.textContent=text;return node;
  };
  const makeButton=(text,handler)=>{
    const node=el('button',text);node.type='button';node.onclick=handler;return node;
  };
  const details=el('details'),status=el('p'),sheet=el('div'),action=el('div');
  details.append(el('summary','Schutzsignale für den Nachlauf prüfen'),
    el('p','Ordne die Signale zu, die eine spätere Beobachtung absichern. Speichern startet keine Beobachtung und ändert keinen Helfer.'));
  status.setAttribute('role','status');
  let serial=0,closed=false;
  const live=()=>!closed&&details.isConnected&&details.open&&isCurrent();
  const read=async(operation,extra={})=>{
    if(!live())return null;
    const generation=++serial;
    try{
      const answer=await request({anchor,rule,helper,path,operation,...extra});
      return live()&&serial===generation&&answer?.active===false?answer:null;
    }catch{return null;}
  };

  function showChoices(rows){
    if(!Array.isArray(rows)||rows.length>48)return false;
    const byRole=Object.fromEntries(Object.keys(roles).map(role=>[role,new Set()]));
    for(const row of rows){
      if(!Object.hasOwn(byRole,row?.role)||typeof row?.entity!=='string'||!entityId.test(row.entity))return false;
      byRole[row.role].add(row.entity);
    }
    const fields={};
    const select=(title,choices)=>{
      const label=el('label',title+' '),control=el('select'),none=el('option','Bitte auswählen');
      none.value='';control.append(none);
      for(const [key,text] of choices){const option=el('option',text);option.value=key;control.append(option);}
      label.append(control);sheet.append(label);return control;
    };
    const selection=()=>{
      const rows=Object.entries(fields).map(([role,field])=>[role,{entity:field.entity.value,clear_when:field.clear.value}]);
      if(rows.length!==Object.keys(roles).length||rows.some(([role,row])=>!byRole[role].has(row.entity)||
        !['on','off'].includes(row.clear_when))||new Set(rows.map(([,row])=>row.entity)).size!==rows.length)return null;
      return Object.fromEntries(rows);
    };
    const preview=makeButton('Zuordnung prüfen',async()=>{
      const picked=selection();if(!picked||!live())return;
      action.replaceChildren();preview.disabled=true;
      const response=await read('preview',{selection:picked});
      if(!live()||JSON.stringify(selection())!==JSON.stringify(picked))return;
      preview.disabled=false;
      if(response?.status!=='review_only'||!receipt.test(response.proof)||!Array.isArray(response.guards)||
        response.guards.length!==Object.keys(roles).length||
        response.guards.some(row=>!row||!Object.hasOwn(picked,row.role)||picked[row.role].entity!==row.entity||
          picked[row.role].clear_when!==row.clear_when)||
        new Set(response.guards.map(row=>row.role)).size!==Object.keys(roles).length){
        status.textContent='Zuordnung konnte nicht bestätigt werden.';return;
      }
      status.textContent='Zuordnung geprüft. Noch nicht gespeichert.';
      action.append(makeButton('Prüfung speichern',async()=>{
        action.replaceChildren();
        const saved=await read('confirm',{proof:response.proof,confirmed:true});
        if(live())status.textContent=saved?.status==='review_only'
          ?'Prüfung gespeichert. Die Beobachtung ist nicht aktiv.'
          :'Speicherung unklar. Keine Beobachtung gestartet; Zuordnung erneut prüfen.';
      }));
    });
    for(const [role,title] of Object.entries(roles)){
      const choices=[...byRole[role]].map(entity=>[entity, labelFor(entity)||entity]);
      const entity=select(title,choices);
      const clear=select(title+': frei bei',[['off','Aus'],['on','Ein']]);
      fields[role]={entity,clear};
      for(const input of [entity,clear])input.oninput=()=>{
        serial++;action.replaceChildren();status.textContent='';preview.disabled=!selection();
      };
    }
    sheet.append(preview);preview.disabled=true;
    return Object.values(byRole).every(values=>values.size>0);
  }

  const load=makeButton('Schutzsignale laden',async()=>{
    if(!live())return;
    sheet.replaceChildren();action.replaceChildren();status.textContent='Schutzsignale werden gelesen …';
    const result=await read('choices');
    if(!live())return;
    const complete=result?.status==='review_only'&&showChoices(result.choices);
    if(!complete)sheet.replaceChildren();
    status.textContent=complete?'Für jedes Schutzsignal Entität und freien Zustand auswählen.':
      'Nicht alle drei Schutzsignale sind dieser Zone eindeutig zugeordnet. Die Beobachtung bleibt aus.';
  });
  details.append(load,sheet,action,status);host.append(details);
  details.addEventListener('toggle',()=>{if(!details.open){serial++;sheet.replaceChildren();action.replaceChildren();status.textContent='';}});
  return {dispose(){closed=true;serial++;details.remove();}};
}
