/** Review-only presentation. Start/apply remain in the native helper editor. */
export function drawAfterrunReview(host,{baseline,candidate,replay,trial,nearby}={}){
  const doc=host.ownerDocument;
  const section=doc.createElement('section');
  section.dataset.afterrunReview='';
  const el=(name,value)=>{
    const row=doc.createElement(name);row.textContent=value;return row;
  };
  section.append(el('h3','Nachlauf vergleichen'));
  const validMinutes=n=>Number.isSafeInteger(n)&&n>=5&&n<=30;
  if(!validMinutes(baseline)||!validMinutes(candidate)){
    section.append(el('p','Keine bestätigte Einstellung für diesen Regelbaustein.'));
    host.replaceChildren(section);return;
  }
  section.append(el('p',`Ausgangswert: ${baseline} Min. · Variante: ${candidate} Min.`));
  const data=doc.createElement('section');
  data.append(el('h4','Simulation mit aufgezeichneten Fällen'));
  if(!replay?.sufficient_coverage){
    data.append(el('p','Zu wenig vergleichbare Fälle. Keine Empfehlung.'));
  }else{
    const list=doc.createElement('dl');
    for(const [key,text] of [['shorter_empty_timer','Nachlauf kürzer bei leerer Zone'],
      ['longer_empty_timer','Nachlauf länger bei leerer Zone'],['return_coverage_changed','Rückkehr anders abgedeckt'],
      ['unchanged','Kein Unterschied'],['indeterminate','Nicht beurteilbar']]){
      const n=replay.counts?.[key];
      if(Number.isSafeInteger(n)&&n>=0)list.append(el('dt',text),el('dd',String(n)));
    }
    data.append(list);
  }
  data.append(el('p','Die Simulation verändert nichts und belegt keine Lichtschaltung.'));
  section.append(data);
  if(nearby)drawNearbyCaps(section,nearby);
  const observation=doc.createElement('section');
  observation.append(el('h4','Beobachtung nach Übernahme'));
  if(trial?.state==='helper_changed'||trial?.state==='binding_changed'){
    observation.append(el('p','Regel oder Helfer wurde verändert. Diese Testphase ist nicht mehr vergleichbar.'));
  }else if(trial?.applied===true&&Array.isArray(trial.observed_ids)){
    observation.append(el('p',`${trial.observed_ids.length} bestätigte Fälle nach der Übernahme im nativen Editor.`));
  }else{
    observation.append(el('p','Keine bestätigte Übernahme. Neue Fälle zählen nur zum Vergleich.'));
  }
  section.append(observation);
  host.replaceChildren(section);
}

/** Bind a read-only review to one exact native helper association. */
function exactAfterrun(rows, rule, helper, path){
  if(!/^automation\.[a-z0-9_]{1,128}$/.test(rule??'')||
     !/^input_number\.[a-z0-9_]{1,128}$/.test(helper??'')||
     !['action/0/choose/0/sequence/0','action/1/then/0'].includes(path)||
     !Array.isArray(rows))return null;
  const found=rows.filter(row=>row?.kind==='afterrun_minutes'&&row.rule===rule&&
    Array.isArray(row.step_paths)&&row.step_paths.includes(path));
  return found.length===1&&found[0].entity===helper&&Number.isSafeInteger(found[0].minutes)&&
    found[0].minutes>=5&&found[0].minutes<=30?found[0]:null;
}
export function mountExactAfterrunReview(host,{anchor,rule,helper,path,scope,readReview,isCurrent}){
  let generation=0;
  const invalidate=()=>{generation++;host.replaceChildren();};
  const request=async candidate=>{
    invalidate();
    const seq=generation;
    if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||!isCurrent()||!host.isConnected||
       !Number.isSafeInteger(candidate)||candidate<5||candidate>30)return false;
    const before=exactAfterrun(scope(),rule,helper,path);
    if(!before)return false;
    const baseline=before.minutes;
    let payload;
    try{payload=await readReview({anchor,rule,helper,path,candidate});}catch{return false;}
    if(seq!==generation||!isCurrent()||!host.isConnected)return false;
    const after=exactAfterrun(scope(),rule,helper,path);
    if(!after||after.minutes!==baseline||
       payload?.anchor!==anchor||payload.rule!==rule||payload.helper!==helper||payload.path!==path||
       payload.baseline!==baseline||payload.candidate!==candidate)return false;
    drawAfterrunReview(host,payload);
    return true;
  };
  return {request,invalidate};
}

/** One deliberate read-only simulation alongside the existing editor. */
export function mountAfterrunEditorComparison(host, options){
  const doc=host.ownerDocument;
  const root=doc.createElement('section'),out=doc.createElement('div'),status=doc.createElement('p');
  const label=doc.createElement('label'),input=doc.createElement('input'),compare=doc.createElement('button');
  label.textContent='Vergleichswert (Minuten) ';
  input.type='number';input.min='5';input.max='30';input.step='1';
  input.value=String(options.minutes);label.append(input);
  compare.type='button';compare.textContent='Nachlauf simulieren';
  status.setAttribute('role','status');
  root.append(label,compare,status,out);host.append(root);
  let generation=0,disposed=false;
  const live=()=>!disposed&&options.isCurrent()&&root.isConnected;
  const review=mountExactAfterrunReview(out,{...options,isCurrent:live});
  input.addEventListener('input',()=>{
    generation++;review.invalidate();status.textContent='';compare.disabled=false;
  });
  compare.onclick=async()=>{
    if(!live()||compare.disabled)return;
    const candidate=input.valueAsNumber,request=++generation;
    if(!Number.isInteger(candidate)||candidate<5||candidate>30){
      review.invalidate();status.textContent='Wähle einen ganzen Wert zwischen 5 und 30 Minuten.';return;
    }
    compare.disabled=true;status.textContent='Nachlaufvergleich wird gelesen …';
    const ok=await review.request(candidate);
    if(request!==generation||!live())return;
    compare.disabled=false;status.textContent=ok?'':'Für diesen Nachlauf ist kein geprüfter Vergleich verfügbar.';
  };
  return {dispose(){disposed=true;generation++;review.invalidate();root.remove();}};
}

/** Explicit local trial metadata form; never changes the native helper. */
export function mountAfterrunTrial(host,{anchor,rule,helper,path,minutes,isCurrent,readTrial}){
  const doc=host.ownerDocument,root=doc.createElement('section'),out=doc.createElement('p');
  const status=doc.createElement('p'),start=doc.createElement('button'),heading=doc.createElement('h3');
  heading.textContent='Nachlauf-Testphase';
  out.setAttribute('role','status');
  status.textContent='Eine Vormerkung ändert den Helfer nicht. Es läuft keine automatische Beobachtung.';
  const field=(title,value,min,max)=>{
    const label=doc.createElement('label'),input=doc.createElement('input');
    label.textContent=title+' ';input.type='number';input.min=String(min);input.max=String(max);
    input.step='1';input.value=String(value);label.append(input);root.append(label);return input;
  };
  root.append(heading,status);
  const candidate=field('Testwert (Minuten)',minutes<=5?6:minutes-1,5,30);
  const days=field('Dauer (Tage)',7,1,14);
  start.type='button';start.textContent='Testphase vormerken';start.disabled=true;
  root.append(start,out);host.append(root);
  let disposed=false,busy=false;
  const live=()=>!disposed&&root.isConnected&&isCurrent();
  const whole=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
  const formatter=new Intl.DateTimeFormat('de',{dateStyle:'short',timeStyle:'short'});
  async function send(operation,fields={}){
    if(!live()||busy)return;
    busy=true;start.disabled=true;
    out.textContent=operation==='open'?'Vormerkung wird gelesen …':'Vormerkung wird gespeichert …';
    let reply=null;
    try{reply=await readTrial({anchor,rule,helper,path,operation,...fields});}catch{/* no retry */}
    if(!live())return;
    busy=false;
    if(operation==='open'&&reply?.available===false){
      out.textContent='Keine Testphase vorgemerkt.';start.disabled=false;return;
    }
    const a=Date.parse(reply?.starts),b=Date.parse(reply?.expires);
    if(reply?.available!==true||!['metadata_only','expired'].includes(reply.state)||
       reply.applied!==false||reply.observed_count!==0||
       !whole(reply.baseline,5,30)||!whole(reply.candidate,5,30)||
       !Number.isFinite(a)||!Number.isFinite(b)||b<=a||
       (operation==='start'&&reply.candidate!==fields.candidate)){
      out.textContent=operation==='start'?
        'Vormerkung nicht bestätigt. Öffne den Regler erneut, um den gespeicherten Stand zu prüfen.':
        'Vormerkung konnte für diesen Regler nicht bestätigt werden.';
      return;
    }
    const expired=reply.state==='expired';
    out.textContent=(expired?'Vormerkung abgelaufen':'Testphase vorgemerkt')+
      ': '+reply.candidate+' Min. · '+formatter.format(a)+' bis '+formatter.format(b)+
      '. Kein Helferwert geändert, keine Beobachtungen erfasst.';
    start.disabled=!expired;
  }
  start.onclick=()=>{
    if(!live()||busy||start.disabled)return;
    const value=candidate.valueAsNumber, period=days.valueAsNumber;
    if(!whole(value,5,30)||value===minutes||!whole(period,1,14)){
      out.textContent='Wähle einen abweichenden ganzzahligen Testwert (5–30 Min.) und 1–14 Tage.';
      return;
    }
    void send('start',{candidate:value,days:period});
  };
  void send('open');
  return {dispose(){disposed=true;root.remove();}};
}


/** Nearby results must be produced by the scoped backend; no data is invented here. */
export function drawNearbyCaps(host,report){
  const validInt=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
  const indicative=report?.status==='indicative_preview'&&report.basis==='recorder_indicative'&&
    report.suggested_minutes===null;
  if((report?.status!=='preview'&&!indicative)||report.execution_available!==false||
     report.score_policy!=='short_return_80_unoccupied_hold_20_v1'||
     !validInt(report.baseline,1,120)||!validInt(report.maximum,report.baseline,120)||
     !validInt(report.cases,1,10000)||!validInt(report.returns,0,report.cases)||
     !Array.isArray(report.variants)||!validInt(report.variants.length,1,5))return null;
  let previous=null;
  for(const row of report.variants){
    if(!row||!validInt(row.minutes,Math.max(report.baseline,report.maximum-2),Math.min(120,report.maximum+2))||
       (previous!==null&&row.minutes!==previous+1)||!Number.isFinite(row.score)||row.score<0||row.score>100||
       !validInt(row.covered_returns,0,report.returns)||!validInt(row.missed_returns,0,report.returns)||
       row.covered_returns+row.missed_returns!==report.returns||
       !Number.isFinite(row.mean_unoccupied_seconds)||row.mean_unoccupied_seconds<0||
       row.mean_unoccupied_seconds>row.minutes*60)return null;
    previous=row.minutes;
  }
  const reference=report.variants.find(row=>row.minutes===report.maximum);
  if(!reference)return null;
  const doc=host.ownerDocument,el=(tag,text='')=>{
    const node=doc.createElement(tag);node.textContent=text;return node;
  };
  const out=el('section');out.dataset.afterrunNearby='';
  out.append(el('h3','Maximalen Nachlauf vergleichen'),
    el('p',`Basis: ${report.baseline} Min. · Obergrenze: ${report.maximum} Min. · gleiche ${report.cases} Fälle je Variante.`));
  if(indicative)out.append(el('p','Modell aus Recorder-Daten. Keine lückenlose Beobachtung und kein Übernahmevorschlag.'));
  out.append(el('p','Ein höherer Index ist im Modell günstiger: Erkannte Rückkehr zählt stärker als Nachlauf ohne Anwesenheit. Die Minuten sind berechnet; Stromverbrauch und Lichtschaltungen wurden damit nicht gemessen.'));
  const table=el('table'),caption=el('caption','Modellvergleich des Präsenz-Nachlaufs');
  const first=el('tr');
  for(const column of ['Obergrenze','Index (0–100)','Rückkehr abgedeckt','Nachlauf ohne Präsenz im Vergleich']){
    const cell=el('th',column);cell.scope='col';first.append(cell);
  }
  const header=el('thead'),body=el('tbody');header.append(first);table.append(caption,header,body);
  const number=new Intl.NumberFormat('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2});
  for(const row of report.variants){
    const tr=el('tr'),delta=row.minutes-report.maximum;
    const value=delta===0?'aktuell':delta>0?'+'+delta:'−'+Math.abs(delta);
    const head=el('th',`${row.minutes} Min. (${value})`);
    const difference=(row.mean_unoccupied_seconds-reference.mean_unoccupied_seconds)*report.cases/60;
    const oneDecimal=new Intl.NumberFormat('de-DE',{maximumFractionDigits:1});
    const modeledHold=delta===0?'Referenz':Math.abs(difference)<0.05?'Gleich':
      `${oneDecimal.format(Math.abs(difference))} Min. ${difference<0?'weniger':'mehr'}`;
    head.scope='row';tr.append(head,el('td',number.format(row.score)),
      el('td',`${row.covered_returns} von ${report.returns}`),el('td',modeledHold));body.append(tr);
  }
  const selected=report.variants.find(row=>row.minutes===report.suggested_minutes&&row.minutes!==report.maximum);
  out.append(table,el('p',selected?`Prüfvorschlag: ${selected.minutes} Min. · nichts automatisch übernommen.`:
    (indicative?'Keine Empfehlung aus dieser Recorder-Vorschau.':
      'Kein ausreichend besserer Wert. Aktuelle Obergrenze beibehalten.')));
  const example=report.example;
  const m=seconds=>number.format(seconds/60);
  if(example&&validInt(example.occupied_seconds,0,14*86400)&&validInt(example.recorded_timer_seconds,60,report.maximum*60)&&
     validInt(report.horizon_seconds,60,120*60)&&(example.return_within_window_seconds===null||
        validInt(example.return_within_window_seconds,0,report.horizon_seconds))){
    const returnText=example.return_within_window_seconds===null?
      `keine Rückkehr innerhalb von ${report.horizon_seconds/60} Min. erfasst`:
      `Rückkehr nach ${m(example.return_within_window_seconds)} Min.`;
    out.append(el('p',`Belegtes Beispiel: ${m(example.occupied_seconds)} Min. Anwesenheit, ${m(example.recorded_timer_seconds)} Min. aufgezeichneter Nachlauf, ${returnText}.`));
  }
  host.append(out);return out;
}

/** Automatically read around the current cap, never mutate the original automation. */
export function mountProgressiveCapComparison(host,{anchor,rule,helper,path,isCurrent,readComparison,currentMinutes,currentRange,openOriginal}){
  if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||
     !/^automation\.[a-z0-9_]{1,128}$/.test(rule??'')||
     !/^input_number\.[a-z0-9_]{1,128}$/.test(helper??'')||
     path!=='action/0/choose/6/sequence/0'||typeof readComparison!=='function')return null;
  const doc=host.ownerDocument,root=doc.createElement('section'),button=doc.createElement('button'),
    current=doc.createElement('p'),results=doc.createElement('div'),status=doc.createElement('p');
  let generation=0,disposed=false,minutes=null,range=null;
  const active=()=>!disposed&&root.isConnected&&isCurrent();
  const valid=value=>Number.isSafeInteger(value)&&value>=1&&value<=120;
  button.type='button';button.textContent='Vorschau neu berechnen';button.disabled=true;
  status.setAttribute('role','status');
  const unknown='Aktuelle Obergrenze nicht bestätigt.';
  current.textContent=unknown;
  root.append(current,button);
  let originalButton=null,originalStatus=null;
  if(typeof openOriginal==='function'){
    const original=originalButton=doc.createElement('button');
    originalStatus=doc.createElement('p');originalStatus.setAttribute('role','status');
    original.type='button';original.textContent='Aktuellen Helfer in Home Assistant öffnen';original.disabled=true;
    original.onclick=async()=>{
      if(!active()||!valid(minutes)||original.getAttribute('aria-disabled')==='true')return;
      const expected=minutes;
      original.setAttribute('aria-disabled','true');originalStatus.textContent='';
      let outcome='unavailable';
      try{outcome=await openOriginal(helper,original);}catch{/* exact proof unavailable */}
      original.removeAttribute('aria-disabled');
      if(!active()||expected!==minutes)return;
      originalStatus.textContent=outcome==='opened'?'Original in einem neuen Tab geöffnet.':
        outcome==='blocked'?'Neuer Tab wurde vom Browser blockiert.':
        outcome==='unavailable'?'Aktueller Helfer nicht bestätigt.':'';
    };
    root.append(original,originalStatus);
  }
  root.append(status,results);host.append(root);

  async function refresh(){
    if(!active()||!valid(minutes))return;
    const run=++generation,expected=minutes;
    button.disabled=false;button.setAttribute('aria-disabled','true');
    results.replaceChildren();status.textContent='Vergleich wird gelesen …';
    let reply=null;
    try{reply=await readComparison({anchor,rule,helper,path});}catch{/* no write or retry */}
    if(run!==generation||!active())return;
    button.removeAttribute('aria-disabled');
    const scoped=reply?.anchor===anchor&&reply.rule===rule&&reply.helper===helper&&reply.path===path&&
      reply.execution_available===false;
    const withinRange=range===null||reply?.comparison?.variants?.every?.(row=>
      Number.isInteger(row?.minutes)&&row.minutes>=range.min&&row.minutes<=range.max)===true;
    if(scoped&&withinRange&&['preview','indicative_preview'].includes(reply.status)&&reply.comparison?.status===reply.status&&
       reply.comparison.maximum===expected&&drawNearbyCaps(results,reply.comparison)){
      status.textContent='Nur Vorschau. Die Automation bleibt unverändert.';
    }else{
      status.textContent='Für diesen Regelschritt ist noch kein belegter Vergleich verfügbar.';
    }
  }

  function updateCurrentMinutes(value,bounds=null){
    const next=valid(value)?value:null;
    const nextRange=next!==null&&bounds?{min:bounds.min,max:bounds.max}:null;
    const sameRange=range?.min===nextRange?.min&&range?.max===nextRange?.max;
    if((next===minutes&&sameRange)||disposed)return;
    const rangeOnly=next===minutes&&next!==null;
    minutes=next;range=nextRange;
    if(originalButton){originalButton.disabled=next===null;originalStatus.textContent='';}
    current.textContent=next===null?unknown:'Aktuelle Obergrenze im HA-Helfer: '+next+' Min.';
    const run=++generation;
    results.replaceChildren();button.removeAttribute('aria-disabled');
    if(next===null){button.disabled=true;status.textContent='';return;}
    if(rangeOnly){
      button.disabled=false;status.textContent='Der zulässige Bereich hat sich geändert. Vorschau bei Bedarf neu berechnen.';
      return;
    }
    queueMicrotask(()=>{if(run===generation)void refresh();});
  }

  button.onclick=()=>{if(button.getAttribute('aria-disabled')!=='true')void refresh();};
  if(valid(currentMinutes))updateCurrentMinutes(currentMinutes,currentRange);
  return {updateCurrentMinutes,dispose(){disposed=true;generation++;root.remove();}};
}
