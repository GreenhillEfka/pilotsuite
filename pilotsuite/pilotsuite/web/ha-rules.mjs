// The only saved schedule lives in Home Assistant. Input changes discard the preview.
import {exchange} from './ha-actions.mjs';

export function ruleChoices(zone){
  const targets=[],sensors=[];
  const members=zone.input.scopeAliasInput.preparation.registry_member_links;
  for(const row of zone.input.deviceContent.entity_metadata){
    const {entity_id:eid,label,domain}=row;
    const name=label===eid?eid:label+' · '+eid;
    if(domain==='scene')targets.push({name:'Szene aktivieren · '+name,target:eid,action:'scene.turn_on'});
    if(domain==='script')targets.push({name:'Skript starten · '+name,target:eid,action:'script.turn_on'});
    if(domain==='light')for(const [verb,id] of [['Licht an','turn_on'],['Licht aus','turn_off']])
      targets.push({name:verb+' · '+name,target:eid,action:'light.'+id});
    if(domain==='sensor'&&row.device_class==='illuminance'&&
       members.some(m=>m.entity_id===eid&&m.stock_member.unit==='lx'))sensors.push({name,eid});
  }
  return {targets,sensors};
}

export function ruleInput(zone,ref,selection){
  const {targets,sensors}=ruleChoices(zone);
  const target=targets.find(t=>t.target===selection.target&&t.action===selection.action);
  const {when,lux,minutes,below}=selection;
  if(!target||!['entered','left'].includes(when)||!Number.isInteger(minutes)||minutes<0||minutes>1440||
    (lux!==null&&(!sensors.some(s=>s.eid===lux)||!Number.isInteger(below)||below<1||below>200000)))throw Error('invalid');
  return {zone_id:zone.scope.zone_id,label_id:zone.scope.tag,ref,when,minutes,
    target:target.target,action:target.action,lux,below:lux===null?null:below};
}

export function bindRules(doc,zone,view,current,actions,visit,refresh,ask=exchange){
  const panel=doc.getElementById?.('ps-rules');
  if(!panel)return;
  panel.open=false;panel.hidden=false;panel.textContent='';
  const el=(parent,tag,text='')=>{
    const n=doc.createElement(tag);n.textContent=text;parent.append(n);return n;
  };
  const button=(parent,text,fn)=>{
    const b=el(parent,'button',text);b.type='button';b.onclick=fn;return b;
  };
  const rules=zone.programs.filter(p=>p.row.domain==='automation');
  const owned=rules.filter(p=>p.managed),prior=rules.filter(p=>!p.managed);
  el(panel,'summary','Eigene Regeln · '+zone.title+' · '+owned.length);
  const list=el(panel,'div');list.className='ps-tools';
  for(const item of owned){
    const {row}=item;
    button(list,row.label,()=>{if(current())visit(row);});
    const live=zone.input.scopeAliasInput.preparation.registry_member_links.find(r=>r.member_id===row.member_id)?.stock_member;
    if(actions&&['on','off'].includes(live?.state)){
      const on=live.state==='on';
      button(list,(on?'Deaktivieren':'Aktivieren')+' prüfen · '+row.label,
        e=>{if(current())actions.openEntity(row,current,e.currentTarget,on?'automation.turn_off':'automation.turn_on');});
    }
  }
  if(prior.length){
    const old=el(panel,'details');
    el(old,'summary','Altbestand und extern geänderte Regeln · '+prior.length);
    const links=el(old,'div');links.className='ps-tools';
    for(const {row} of prior)button(links,row.label+' · '+row.entity_id,()=>{if(current())visit(row);});
  }
  el(panel,'h2','Neue HA-Automation');
  const {targets,sensors}=ruleChoices(zone);
  if(!targets.length){el(panel,'p','Diese Zone hat kein direkt zugeordnetes Licht, Skript oder Szenenziel.');return;}
  const fields=el(panel,'fieldset');
  const select=(name,rows)=>{
    const c=el(el(fields,'label',name),'select');
    for(const [key,title] of rows)el(c,'option',title).value=key;
    return c;
  };
  const number=(name,min,max,value)=>{
    const c=el(el(fields,'label',name),'input');c.type='number';c.min=min;c.max=max;c.value=value;return c;
  };
  const when=select('Auslöser',[['entered','Präsenz beginnt · Aus → Ein'],['left','Präsenz endet · Ein → Aus']]);
  el(fields,'small',zone.scope.anchor);
  const minutes=number('Zustand bleibt bestehen (Minuten, 0 für sofort)',0,1440,0);
  const target=select('Ziel und Aktion',[['','Bitte auswählen'],...targets.map((x,i)=>[String(i),x.name])]);
  const lux=select('Helligkeit',[['','Ohne Lux-Bedingung'],...sensors.map(s=>[s.eid,s.name])]);
  const below=number('Nur unter diesem Luxwert',1,200000,30);below.parentElement.hidden=true;
  const note=el(panel,'p');note.setAttribute('role','status');
  const pre=el(panel,'pre');
  const confirmed=el(panel,'label');
  const consent=el(confirmed,'span');
  const accept=el(confirmed,'input');accept.type='checkbox';
  const notice=doc.getElementById('ps-rule-receipt');
  const bar=el(panel,'div');bar.className='ps-tools';
  let ticket=null,seq=0,saving=false;
  const check=button(bar,'Regel prüfen',review),save=button(bar,'In HA anlegen und aktivieren',create);
  function invalidate(){
    if(saving)return;
    ++seq;ticket=null;accept.checked=false;confirmed.hidden=save.hidden=true;
    pre.textContent=note.textContent='';below.parentElement.hidden=!lux.value;save.disabled=true;
  }
  invalidate();fields.oninput=fields.onchange=invalidate;
  accept.onchange=()=>{save.disabled=!ticket||!accept.checked;};
  const valid=n=>n===seq&&current()&&panel.open&&save.isConnected;
  panel.ontoggle=()=>{if(!panel.open)invalidate();};
  const input=()=>ruleInput(zone,view.layout_ref,{...targets[target.value],when:when.value,
    minutes:minutes.valueAsNumber,lux:lux.value||null,below:below.valueAsNumber});
  function failure(error){
    const cause=error.message;
    return cause==='owner_required'?'Nur das HA-Eigentümerkonto kann Regeln anlegen.':
      cause==='unlisted'?'HA meldet die gewählte Aktion nicht mehr. Prüfe das Ziel und die Aktion.':
      ['rule_unavailable','read_unavailable'].includes(cause)?'HA konnte den aktuellen Stand nicht liefern. Prüfe die Regel erneut.':
      cause==='expired'?'Die Vorschau ist abgelaufen oder nicht mehr aktuell. Prüfe die Regel erneut.':
      cause==='rule_receipt_mismatch'?'Der frühere lokale Beleg passt nicht zu diesem Entwurf. Prüfe die Automationen in HA. Es wird nichts überschrieben.':
      cause==='rule_exists'?'Diese Kombination aus Zone, Auslöser und Ziel ist bereits vergeben. Prüfe die vorhandene Automation in HA.':
      cause==='invalid'?'Wähle ein Ziel und prüfe Minuten und Luxwert.':
      'Die Regel konnte nicht bestätigt werden. Aktualisiere die Zone und prüfe das Ziel.';
  }
  async function review(){
    if(saving||!current())return;
    invalidate();
    const n=seq;
    try{
      const data=input();
      note.textContent='Zuordnung wird geprüft …';
      const reply=await ask('rule-preview',data,AbortSignal.timeout(35000));
      if(!valid(n)||JSON.stringify(input())!==JSON.stringify(data))return;
      if(reply.status!=='rule_preview'||!reply.ticket)throw Error('invalid');
      const recreate=reply.recreate===true;
      ticket={id:reply.ticket,data:JSON.stringify(data),recreate};
      consent.textContent=recreate?
        'Ich habe HA geprüft und möchte diese frühere Regel erneut anlegen und aktivieren.':
        'Ich habe das Ziel und mögliche Überschneidungen mit bestehenden Regeln geprüft.';
      save.textContent=recreate?'In HA erneut anlegen und aktivieren':'In HA anlegen und aktivieren';
      note.textContent=(recreate?'Diese Regel wurde bereits gespeichert. HA meldet sie nicht mehr. Prüfe vor der Neuanlage, ob sie unter anderem Namen vorhanden ist. ':'')+
        'Vorschau · '+reply.legacy_count+' bestehende Zonenregeln. Andere Automationen können dasselbe Ziel steuern. '+
        'HA legt diese Regel aktiv an und vergibt das Zonenlabel. Der Auslöser gilt erst beim nächsten Wechsel. '+
        'Laufende Wartezeiten können bei Neustart oder Neuladen verloren gehen.';
      pre.textContent=reply.definition.alias+'\n'+zone.scope.anchor+' · '+when.selectedOptions[0].textContent+
        (data.minutes?' für '+data.minutes+' min':'')+(data.lux?'\n'+data.lux+' < '+data.below+' lx':'')+
        '\n→ '+data.action+' · '+data.target+'\nZonenlabel · '+data.label_id;
      save.hidden=confirmed.hidden=false;
    }catch(error){if(valid(n))note.textContent=failure(error);}
  }
  async function create(){
    if(saving||!valid(seq)||!accept.checked||!ticket)return;
    if(ticket.data!==JSON.stringify(input())){invalidate();return;}
    const request={ticket:ticket.id};
    if(ticket.recreate)request.recreate=true;
    ticket=null;saving=save.disabled=fields.disabled=check.disabled=accept.disabled=true;
    note.textContent='HA verarbeitet die neue Automation …';
    const uncertain='Anlage oder Zuordnung unklar. Prüfe zuerst die Automationen in HA. Keine automatische Wiederholung.';
    let result;
    try{
      result=await ask('rule-create',request,AbortSignal.timeout(65000));
    }catch(error){
      if(!current()||!save.isConnected)return;
      // Only explicit refusals before the HA write allow another manual preview.
      if(['rule_exists','rule_receipt_mismatch','selection_expired','owner_required','expired',
          'unlisted','rule_unavailable','read_unavailable','invalid_request','admin_required'].includes(error.message)){
        saving=fields.disabled=check.disabled=accept.disabled=false;
        invalidate();
        note.textContent=failure(error);
      }else note.textContent=uncertain;
      return;
    }
    if(!current()||!save.isConnected)return;
    if(result?.status==='rule_created'){
      notice.textContent='In Home Assistant angelegt und der Zone zugeordnet · '+result.entity_id+
        '. Prüfe den gemeldeten Schalterstand in „Eigene Regeln“.';
      refresh();return;
    }
    note.textContent=result?.status==='rule_saved_unverified'?
      'In HA gespeichert. Aktivierung oder Zonenlabel ausstehend. Bitte in HA prüfen · '+result.rule_id:uncertain;
  }
}
