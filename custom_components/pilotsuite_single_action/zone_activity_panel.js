/** Native zonal Activity UI; the owner supplies permission-scoped data and guarded callbacks. */
export function mountZoneActivity(host, {timeZone, onUndo, onRangePreview, onRangeConfirm} = {}) {
  const d = host.ownerDocument;
  const format = new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? {timeZone} : {})
  });
  const el = (tag, value='') => {
    const node=d.createElement(tag);node.textContent=value;return node;
  };
  const makeButton=(label,fn)=>{
    const node=el('button',label);node.type='button';node.onclick=fn;return node;
  };
  const stamp=at=>{
    if(typeof at!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(at)||!Number.isFinite(Date.parse(at)))
      return el('span','Zeitpunkt unbekannt');
    const node=el('time',format.format(new Date(at)));node.dateTime=at;return node;
  };
  const root=el('section');root.className='ps-zone-activity';
  const timeline=el('section'), log=el('section'), status=el('p');
  status.setAttribute('role','status');
  root.append(timeline,log,status);host.append(root);
  let snapshot=null,pending=false,closed=false,review=null;

  async function submit(rows, batch, view){
    if(closed||pending||view!==snapshot||typeof onUndo!=='function')return;
    if(!rows.length||rows.some(row=>row.reversible!==true))return;
    pending=true;review=null;status.textContent='Rückgängig wird geprüft …';renderLog();
    try{
      const answer=await onUndo({zone:view.zone,ids:rows.map(row=>row.id),batch,
        revision:view.revision});
      if(!closed)status.textContent=answer?.message||
        (answer?.applied===true?'Rückgängig gemacht.':'Nicht angewendet. Verlauf bitte prüfen.');
    }catch{
      if(!closed)status.textContent='Ergebnis nicht bestätigt. Bitte erst den Zustand prüfen.';
    }finally{
      pending=false;if(!closed)renderLog();
    }
  }

  function renderTimeline(){
    const items=el('ol');
    for(const row of snapshot.timeline){
      const item=el('li');item.append(stamp(row.at),' · ',row.label);
      if(row.kind)item.append(' · ',row.kind);
      items.append(item);
    }
    timeline.replaceChildren(el('h3','Ereigniszeitleiste'),
      items.childElementCount?items:el('p','Keine Ereignisse im gewählten Zeitraum.'));
  }

  function renderLog(){
    const view=snapshot;
    if(!view)return;
    const items=el('ol');
    const canOfferUndo=typeof onUndo==='function';
    const available=!pending&&canOfferUndo&&Boolean(view.revision)&&Boolean(view.zone);
    log.replaceChildren(el('h3','Letzte fünf Schaltaktionen'));
    if(!view.actions.length){
      log.append(el('p','Noch keine Schaltaktionen.'));return;
    }
    for(const row of view.actions){
      const item=el('li');
      const undo=makeButton('↶',()=>submit([row],false,view));
      undo.setAttribute('aria-label','Rückgängig: '+row.label);
      undo.disabled=!available||row.reversible!==true;
      item.append(stamp(row.at),' · ',row.label);
      if(canOfferUndo){
        item.append(' ',undo);
        if(row.reversible!==true)item.append(' ',el('span',row.reason||'Nicht rückgängig machbar'));
      }
      items.append(item);
    }
    log.append(items);
    if(!canOfferUndo&&typeof onRangePreview==='function'&&view.actions.length>=2){
      const size=el('input');size.type='range';size.min='2';size.max=String(view.actions.length);size.value='2';
      const count=el('span',size.value),label=el('label','Anzahl der letzten Aktionen: ');
      const projected=el('div');let attempt=0,spent=false;
      label.append(size,' ',count);
      size.oninput=()=>{attempt++;count.textContent=size.value;projected.replaceChildren();};
      const check=makeButton('Sammel-Undo prüfen',async()=>{
        if(spent)return;
        const run=++attempt, ids=view.actions.slice(0,Number(size.value)).map(row=>row.id);
        projected.replaceChildren(el('p','Vorschau wird geprüft …'));
        try{
          const answer=await onRangePreview({zone:view.zone,ids});
          if(closed||view!==snapshot||run!==attempt)return;
          const displayOnly=answer?.status==='preview_only'&&answer.execution_available===false;
          const ready=answer?.status==='confirmation_ready'&&answer.execution_available===true&&
            typeof onRangeConfirm==='function'&&answer.atomic===false&&answer.confirmation_required===true&&
            typeof answer.receipt==='string'&&/^[A-Za-z0-9_-]{32}$/.test(answer.receipt)&&
            typeof answer.fingerprint==='string'&&/^[0-9a-f]{64}$/.test(answer.fingerprint);
          if(!(displayOnly||ready)||!Array.isArray(answer.actions)||answer.actions.length!==ids.length||
            answer.actions.some((row,i)=>row?.id!==ids[i]||typeof row.entity!=='string'))throw Error('preview');
          const list=el('ol');
          for(const row of answer.actions){
            const item=el('li');item.append(stamp(row.at),' · ',row.entity,' · Ein → Aus');list.append(item);
          }
          if(!ready){
            projected.replaceChildren(el('p','Nur Vorschau. Sammel-Undo ist nicht freigeschaltet.'),list);
            return;
          }
          const apply=makeButton('Letzte '+ids.length+' Aktionen rückgängig machen',async()=>{
            if(spent||closed||view!==snapshot||run!==attempt)return;
            spent=true;apply.disabled=size.disabled=check.disabled=true;
            projected.replaceChildren(el('p','Bestätigt. Gerätezustände werden geprüft …'));
            const unknown=()=>el('p','Ergebnis nicht bestätigt. Bitte erst den Zonenverlauf neu öffnen und Zustände prüfen.');
            try{
              const outcome=await onRangeConfirm({zone:view.zone,receipt:answer.receipt,
                fingerprint:answer.fingerprint,confirmed:true});
              if(closed||view!==snapshot||run!==attempt)return;
              const states={restored:'Zurückgesetzt und geprüft',changed:'Nicht ausgeführt: Zustand oder Freigabe geändert',
                unconfirmed:'Wirkung nicht bestätigt',not_attempted:'Nicht versucht'};
              if(outcome?.status==='refused'&&outcome.atomic===false){
                projected.replaceChildren(el('p','Nicht freigegeben. Bitte erst den Zonenverlauf neu öffnen.'));
                return;
              }
              if(!['restored','stopped'].includes(outcome?.status)||outcome.atomic!==false||
                !Array.isArray(outcome.items)||outcome.items.length!==ids.length||
                outcome.items.some((row,i)=>row?.id!==ids[i]||row.entity!==answer.actions[i].entity||
                  !Object.hasOwn(states,row.status)))throw Error('outcome');
              const results=el('ol');
              for(const [i,row] of outcome.items.entries()){
                const item=el('li');item.append(stamp(answer.actions[i].at),' · ',row.entity,' · ',states[row.status]);
                results.append(item);
              }
              projected.replaceChildren(el('p',outcome.status==='restored'?
                'Ausgewählte Aktionen wurden zurückgesetzt.':'Rückgängig gestoppt. Zustände zuerst prüfen.'),results);
            }catch{
              if(!closed&&view===snapshot&&run===attempt)projected.replaceChildren(unknown());
            }
          });
          const cancel=makeButton('Abbrechen',()=>{
            attempt++;projected.replaceChildren();check.focus();
          });
          projected.replaceChildren(el('p','Die Aktionen laufen einzeln. Bei einer Abweichung wird gestoppt.'),
            list,apply,cancel);
        }catch{
          if(!closed&&view===snapshot&&run===attempt)projected.replaceChildren(
            el('p','Für diese Auswahl ist keine sichere Vorschau verfügbar.'));
        }
      });
      log.append(label,check,projected);return;
    }
    if(!canOfferUndo||view.actions.length<2)return;
    const chooser=el('input');chooser.type='range';chooser.min='2';chooser.step='1';
    chooser.max=String(view.actions.length);chooser.value=String(review?.length??2);
    chooser.disabled=!available;
    const label=el('label','Anzahl der letzten Aktionen: ');
    const count=el('span',chooser.value);label.append(chooser,' ',count);
    chooser.oninput=()=>{count.textContent=chooser.value;review=null;confirmation.replaceChildren();};
    const confirmation=el('div');confirmation.className='ps-zone-undo-confirmation';
    const preview=makeButton('Sammel-Undo prüfen',()=>{
      review=view.actions.slice(0,Number(chooser.value));showConfirmation();});
    preview.disabled=!available;
    log.append(label,preview,confirmation);
    function showConfirmation(){
      if(!review)return;
      const expected=review, rows=el('ol');
      for(const row of expected){
        const li=el('li');
        li.append(stamp(row.at),' · ',row.label);
        if(row.reversible!==true)li.append(' · ',row.reason||'Nicht rückgängig machbar');
        rows.append(li);
      }
      const apply=makeButton('Letzte '+expected.length+' Aktionen rückgängig machen',()=>{
        if(review===expected)void submit(expected,true,view);});
      apply.disabled=!available||expected.some(row=>row.reversible!==true);
      const cancel=makeButton('Abbrechen',()=>{
        review=null;confirmation.replaceChildren();preview.focus();
      });
      confirmation.replaceChildren(el('p','Auswahl prüfen und bestätigen:'),rows,apply,cancel);
      (apply.disabled?cancel:apply).focus();
    }
    if(review)showConfirmation();
  }

  return {
    /** Each update cancels stale confirmation and may switch the scoped zone. */
    update({zone,revision,timeline:events=[],actions=[]}={}){
      if(closed)return;
      const approved=new Set();
      snapshot={zone,revision,
        timeline:events.filter(row=>row&&typeof row.label==='string').slice(0,200)
          .map(({at,label,kind})=>({at,label,kind:typeof kind==='string'?kind:''})),
        actions:actions.filter(row=>row&&typeof row.label==='string'&&typeof row.id==='string'&&row.id&&
          !approved.has(row.id)&&approved.add(row.id)).slice(0,5)
          .map(({at,label,id,reversible,reason})=>({at,label,id,reversible,reason}))
      };
      if(review){
        status.textContent='Verlauf geändert. Bitte Sammelauswahl erneut prüfen.';
        review=null;
      }
      renderTimeline();renderLog();
    },
    destroy(){closed=true;review=null;root.remove();}
  };
}
