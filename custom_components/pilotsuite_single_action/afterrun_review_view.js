/** Review-only presentation. Start/apply remain in the native helper editor. */
export function drawAfterrunReview(host,{baseline,candidate,replay,trial,nearby,quality,observed_return_gaps:observed}={}){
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
  drawQuality(section,quality,baseline,candidate,replay);
  if(observed)drawObservedGaps(section,observed,baseline,candidate);
  else if(observed===null)section.append(el('p','Aufgezeichnete Präsenz-Rückkehrabstände derzeit nicht verfügbar.'));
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

/** Only this exact paired qualified contract may display a 1–10 index. */
function drawQuality(host,report,baseline,candidate,replay){
  const doc=host.ownerDocument,section=doc.createElement('section'),create=(tag,text)=>{const node=doc.createElement(tag);node.textContent=text;return node;};
  section.setAttribute('aria-label','Nachlauf-Qualitätsindex');
  section.append(create('h4','Nachlauf-Qualitätsindex (1–10)'));
  const integer=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
  const valid=report?.schema==='pilotsuite/afterrun-quality/1'&&report.policy==='return_80_empty_hold_20_v1'&&
    report.execution_available===false&&integer(report.qualified,0,256)&&integer(report.returns,0,report.qualified)&&
    integer(report.no_action,0,report.qualified)&&integer(report.excluded,0,256)&&
    report.returns+report.no_action===report.qualified&&report.excluded+report.qualified<=256;
  function variant(row,minutes){
    if(row?.minutes!==minutes||!integer(row.score,1,10)||!integer(row.covered_returns,0,report.returns)||
       row.missed_returns!==report.returns-row.covered_returns||!integer(row.empty_hold_permille,0,1000))return false;
    const denominator=100000*report.returns;
    const numerator=denominator+9*(80000*row.covered_returns+20*(1000-row.empty_hold_permille)*report.returns);
    return row.score===Math.floor((2*numerator+denominator)/(2*denominator));
  }
  const consistent=valid&&report.baseline&&report.candidate&&
    (candidate>baseline?report.candidate.covered_returns>=report.baseline.covered_returns&&report.candidate.empty_hold_permille>=report.baseline.empty_hold_permille:
      candidate<baseline?report.candidate.covered_returns<=report.baseline.covered_returns&&report.candidate.empty_hold_permille<=report.baseline.empty_hold_permille:
      report.candidate.covered_returns===report.baseline.covered_returns&&report.candidate.empty_hold_permille===report.baseline.empty_hold_permille);
  if(valid&&consistent&&replay?.sufficient_coverage===true&&integer(replay.eligible,report.qualified,256)&&
     report.status==='qualified_preview'&&report.qualified>=8&&report.returns>=3&&report.no_action>=3&&
     variant(report.baseline,baseline)&&variant(report.candidate,candidate)){
    section.append(create('p',report.qualified+' qualifizierte Fälle · '+report.returns+' Rückkehr · '+report.no_action+' ohne Rückkehr/externen Eingriff · '+report.excluded+' ausgeschlossen.'));
    for(const [name,row] of [['Original',report.baseline],['Variante',report.candidate]]){
      section.append(create('p',name+' · '+row.minutes+' Min.: '+row.score+'/10 · '+row.covered_returns+' von '+report.returns+' Rückkehrfällen abgedeckt · '+(row.empty_hold_permille/10).toLocaleString('de-DE',{maximumFractionDigits:1})+' % Leerzeitanteil.'));
    }
    section.append(create('p','Bewertung: 80 % Rückkehrabdeckung und 20 % geringer Leerzeitanteil auf denselben vollständigen Fällen. Kein Nachweis einer Lichtwirkung oder Energieersparnis. Kein automatischer Eingriff.'));
  }else{
    section.append(create('p','Kein Qualitätsindex: unabhängige vollständige Timer-, Helfer-, Laufspur- und Rückkehr-/No-Action-Belege fehlen oder reichen nicht aus.'));
    if(valid&&report.status==='insufficient_evidence'&&report.baseline===null&&report.candidate===null){
      section.append(create('p',report.qualified+' qualifizierte Fälle · '+report.returns+' Rückkehr · '+report.no_action+' ohne Rückkehr/externen Eingriff · '+report.excluded+' ausgeschlossen.'));
    }
  }
  host.append(section);
}

/** Observed closed presence-signal gaps, never completed timers or score. */
function observedGaps(report,baseline,candidate){
  const validNumber=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
  if(report?.schema!=='pilotsuite/afterrun-observed-gaps/1'||report.source!=='ha_recorder'||report.baseline!==baseline||
     !Array.isArray(report.grid)||report.grid.length!==3||!report.grid.every(Number.isSafeInteger)||
     !validNumber(report.observed,0,1500)||!validNumber(report.gaps,0,1500)||typeof report.initial_sample!=='boolean'||
     typeof report.start!=='string'||typeof report.end!=='string'||Date.parse(report.end)-Date.parse(report.start)!==7200000||
     !Array.isArray(report.variants)||report.variants.length!==5)return null;
  const [min,max,step]=report.grid;
  const eligible=n=>step>0&&n>=Math.max(5,min)&&n<=Math.min(30,max)&&(n-min)%step===0;
  const valid=(row,n)=>row?.minutes===n&&row.eligible===eligible(n)&&
    (row.eligible&&report.observed>0?validNumber(row.covered,0,report.observed):row.covered===null);
  if(!eligible(baseline)||!eligible(candidate)||!report.variants.every((row,i)=>row?.offset===i-2&&valid(row,baseline+i-2))||
     !valid(report.selected,candidate))return null;
  const rows=[...report.variants,report.selected].filter(row=>row.covered!==null).sort((a,b)=>a.minutes-b.minutes);
  if(rows.some((row,i)=>i>0&&(row.covered<rows[i-1].covered||row.minutes===rows[i-1].minutes&&row.covered!==rows[i-1].covered)))return null;
  return report;
}
export function drawObservedGaps(host,report,baseline,candidate){
  const data=observedGaps(report,baseline,candidate);if(!data)return;
  const doc=host.ownerDocument,section=doc.createElement('section'),create=(tag,text)=>{const node=doc.createElement(tag);node.textContent=text;return node;};
  section.setAttribute('aria-label','Aufgezeichnete Präsenz-Rückkehrabstände');
  section.append(create('h4','Aufgezeichnete Präsenz-Rückkehrabstände · 2 Stunden'),
    create('p',data.observed?`Geschlossene aufgezeichnete Intervalle: ${data.observed}.`:'Keine auswertbaren aufgezeichneten Intervalle.'),
    create('p','Nur zeitliche Aus→Ein-Abstände am heutigen Originalregler. Kein Nachweis der damaligen Einstellung, eines Timerendes, von Lichtwirkung oder Energieersparnis. Keine Qualitätsbewertung.'));
  if(data.gaps||!data.initial_sample)section.append(create('p','Erkannte Lücken oder fehlende Startprobe; keine Aussage über vollständige Erfassung.'));
  const list=doc.createElement('ul'),base=data.variants[2];
  for(const row of [...data.variants,...(Math.abs(candidate-baseline)>2?[data.selected]:[])]){
    const label=row.minutes===baseline?'Aktueller Basiswert':row.offset===undefined?'Gewählter Vergleichswert':(row.offset>0?'+':'−')+Math.abs(row.offset)+' Min.';
    const count=!row.eligible?'Nicht im gültigen Helferraster':row.covered===null?'Keine auswertbaren Beispiele':`${row.covered} von ${data.observed} innerhalb der Schwelle`;
    let delta='';if(row.minutes!==baseline&&row.covered!==null&&base.covered!==null){const d=row.covered-base.covered;delta=d===0?' · Gleich viele wie beim Basiswert':` · ${Math.abs(d)} ${d>0?'mehr':'weniger'} als beim Basiswert`;}
    list.append(create('li',`${label} · ${row.minutes} Min. · ${count}${delta}`));
  }
  section.append(list);host.append(section);
}
function basisKey(basis){return basis?JSON.stringify(basis):null;}
// Enumerate only the existing comparison range against the actual helper grid.
function comparisonBasis(readBasis,helper,minutes){
  if(typeof readBasis!=='function')return null;
  try{
    const b=readBasis();
    if(b?.helper!==helper||b.minutes!==minutes||!Array.isArray(b.grid)||b.grid.length!==3||
       !b.grid.every(Number.isSafeInteger)||b.grid[2]<=0||
       typeof b.reported!=='string'||!Number.isFinite(Date.parse(b.reported)))return null;
    const [min,max,step]=b.grid;
    if(minutes<Math.max(5,min)||minutes>Math.min(30,max)||
       !Number.isSafeInteger(minutes-min)||(minutes-min)%step!==0)return null;
    return {helper,minutes,grid:[min,max,step],reported:b.reported};
  }catch{return null;}
}
function comparisonCandidate(basis,n){
  if(!basis||!Number.isSafeInteger(n))return false;
  const [min,max,step]=basis.grid;
  return n>=Math.max(5,min)&&n<=Math.min(30,max)&&Number.isSafeInteger(n-min)&&(n-min)%step===0;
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
export function mountExactAfterrunReview(host,{anchor,rule,helper,path,scope,readReview,isCurrent,readBasis}){
  let generation=0;
  const invalidate=()=>{generation++;host.replaceChildren();};
  const request=async candidate=>{
    invalidate();
    const seq=generation;
    if(!/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor??'')||!isCurrent()||!host.isConnected||
       !Number.isSafeInteger(candidate)||candidate<5||candidate>30)return false;
    const before=exactAfterrun(scope(),rule,helper,path);
    if(!before)return false;
    const baseline=before.minutes,basis=comparisonBasis(readBasis,helper,baseline);
    if(readBasis&&(!basis||!comparisonCandidate(basis,candidate)))return false;
    let payload;
    try{payload=await readReview({anchor,rule,helper,path,candidate});}catch{return false;}
    if(seq!==generation||!isCurrent()||!host.isConnected)return false;
    const after=exactAfterrun(scope(),rule,helper,path);
    if(!after||after.minutes!==baseline||
       payload?.anchor!==anchor||payload.rule!==rule||payload.helper!==helper||payload.path!==path||
       payload.baseline!==baseline||payload.candidate!==candidate)return false;
    if(readBasis&&basisKey(comparisonBasis(readBasis,helper,baseline))!==basisKey(basis))return false;
    if(payload.observed_return_gaps&&(!basis||!observedGaps(payload.observed_return_gaps,baseline,candidate)||
      basis.grid.some((n,i)=>n!==payload.observed_return_gaps.grid[i])))return false;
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
  let generation=0,disposed=false,displayBasis=null,pending=false;
  root.dataset.psAfterrunComparison='';
  const live=()=>!disposed&&options.isCurrent()&&root.isConnected&&!doc.hidden;
  const review=mountExactAfterrunReview(out,{...options,isCurrent:live});
  const currentBasis=()=>comparisonBasis(options.readBasis,options.helper,options.minutes);
  const unavailable='Aktueller Nachlauf-Helfer nicht bestätigt. Öffne den Regler erneut.';
  const refreshGrid=basis=>{
    const set=(key,value)=>{if(input[key]!==value)input[key]=value;};
    if(!basis){if(options.readBasis)for(const key of ['min','max','step'])set(key,'');return;}
    const values=Array.from({length:26},(_,i)=>i+5).filter(n=>comparisonCandidate(basis,n));
    set('min',String(values[0]));set('max',String(values.at(-1)));set('step',String(basis.grid[2]));
  };
  const controls=basis=>{
    const missing=!!options.readBasis&&!basis;
    const disabled=!live()||missing;
    if(input.disabled!==disabled)input.disabled=disabled;
    if(compare.disabled!==(disabled||pending))compare.disabled=disabled||pending;
    if(missing&&status.textContent!==unavailable)status.textContent=unavailable;
    else if(!missing&&status.textContent===unavailable)status.textContent='';
  };
  const clear=(basis=currentBasis())=>{
    generation++;displayBasis=null;pending=false;review.invalidate();status.textContent='';refreshGrid(basis);controls(basis);
  };
  input.addEventListener('input',()=>clear());
  root.syncAfterrun=()=>{
    const basis=currentBasis();
    if((!live()||(options.readBasis&&!basis))&&(!input.disabled||pending||displayBasis!==null)||
       (displayBasis!==null&&basisKey(basis)!==displayBasis))clear(basis);
    else{refreshGrid(basis);controls(basis);}
  };
  root.syncAfterrun();
  const visibility=()=>root.syncAfterrun();doc.addEventListener('visibilitychange',visibility);
  const observer=new MutationObserver(()=>{if(!root.isConnected)dispose();});observer.observe(host.getRootNode(),{childList:true,subtree:true});
  function dispose(){if(disposed)return;disposed=true;clear();observer.disconnect();doc.removeEventListener('visibilitychange',visibility);root.remove();}
  compare.onclick=async()=>{
    if(!live()||compare.disabled)return;
    const basis=currentBasis();refreshGrid(basis);
    if(options.readBasis&&!basis){clear(basis);return;}
    const candidate=input.valueAsNumber,request=++generation;
    if(!Number.isInteger(candidate)||candidate<5||candidate>30){
      review.invalidate();status.textContent='Wähle einen ganzen Wert zwischen 5 und 30 Minuten.';return;
    }
    if(basis&&!comparisonCandidate(basis,candidate)){
      clear(basis);status.textContent='Wähle einen Wert im gültigen Helferraster ('+input.min+'–'+input.max+' Min., Schritt '+input.step+').';return;
    }
    displayBasis=basisKey(basis);pending=true;controls(basis);status.textContent='Nachlaufvergleich wird gelesen …';
    const ok=await review.request(candidate);
    if(request!==generation)return;
    const latest=currentBasis();
    if(!live()||(options.readBasis&&(!latest||basisKey(latest)!==displayBasis))){clear(latest);return;}
    pending=false;controls(latest);status.textContent=ok?'':'Für diesen Nachlauf ist kein geprüfter Vergleich verfügbar.';
  };
  return {dispose};
}

/** Explicit local trial metadata form; never changes the native helper. */
export function mountAfterrunTrial(host,{anchor,rule,helper,path,isCurrent,readBasis,readTrial}){
  const doc=host.ownerDocument,root=doc.createElement('section'),out=doc.createElement('p');
  const status=doc.createElement('p'),start=doc.createElement('button'),heading=doc.createElement('h3');
  heading.textContent='Nachlauf-Testphase';
  out.setAttribute('role','status');
  status.textContent='Eine Vormerkung ändert den Helfer nicht. Es läuft keine automatische Beobachtung.';
  const whole=(value,min,max)=>Number.isInteger(value)&&value>=min&&value<=max;
  const validBasis=value=>value?.helper===helper&&whole(value.minutes,5,30)&&
    Array.isArray(value.grid)&&value.grid.length===3&&value.grid.every(Number.isSafeInteger)&&
    value.grid[2]>0&&value.minutes>=value.grid[0]&&value.minutes<=value.grid[1]&&
    (value.minutes-value.grid[0])%value.grid[2]===0&&typeof value.reported==='string'&&
    Number.isFinite(Date.parse(value.reported));
  const read=()=>{try{const value=readBasis?.();return validBasis(value)?{
    helper:value.helper,minutes:value.minutes,grid:[...value.grid],reported:value.reported}:null;}catch{return null;}};
  const frozen=read(),frozenKey=basisKey(frozen);
  const grid=frozen?.grid??[5,30,1],lower=Math.max(grid[0],grid[0]+Math.ceil((5-grid[0])/grid[2])*grid[2]),
    upper=Math.min(grid[1],grid[0]+Math.floor((30-grid[0])/grid[2])*grid[2]);
  const validCandidate=value=>!!frozen&&whole(value,5,30)&&value!==frozen.minutes&&
    value>=lower&&value<=upper&&(value-grid[0])%grid[2]===0;
  const initial=[frozen?.minutes-grid[2],frozen?.minutes+grid[2]].find(validCandidate);
  const draft=[];
  const lockDraft=locked=>{
    start.disabled=locked;
    for(const [label,input] of draft){label.hidden=locked;input.disabled=locked;}
  };
  const field=(title,value,min,max,step=1)=>{
    const label=doc.createElement('label'),input=doc.createElement('input');
    label.textContent=title+' ';input.type='number';input.min=String(min);input.max=String(max);
    input.step=String(step);input.value=value===undefined?'':String(value);label.append(input);draft.push([label,input]);root.append(label);return input;
  };
  root.append(heading,status);
  const candidate=field('Testwert (Minuten)',initial,lower,upper,grid[2]);
  const days=field('Dauer (Tage)',7,1,14);
  start.type='button';start.textContent='Testphase vormerken';lockDraft(true);
  root.dataset.psAfterrunComparison='';
  root.append(start,out);host.append(root);
  let disposed=false,busy=false,invalidated=false,generation=0,acceptedBasis=null;
  const live=()=>!disposed&&root.isConnected&&isCurrent()&&!doc.hidden;
  const sameBasis=()=>!!frozen&&live()&&basisKey(read())===frozenKey;
  const invalidMessage='Aktuelle Minutenbasis oder Freigabe nicht mehr bestätigt. Öffne den Regler erneut, um eine eventuell gespeicherte Vormerkung zu prüfen.';
  const invalidate=()=>{
    if(invalidated)return;
    invalidated=true;generation++;busy=false;acceptedBasis=null;lockDraft(true);status.textContent='';out.textContent=invalidMessage;
  };
  root.syncAfterrun=()=>{if(!sameBasis())invalidate();};
  const hidden=()=>{if(doc.hidden)invalidate();};
  doc.addEventListener('visibilitychange',hidden);
  const observer=new MutationObserver(()=>{if(!root.isConnected)dispose();});
  observer.observe(host.getRootNode(),{childList:true,subtree:true});
  function dispose(){if(disposed)return;disposed=true;generation++;observer.disconnect();doc.removeEventListener('visibilitychange',hidden);root.remove();}
  const formatter=new Intl.DateTimeFormat('de',{dateStyle:'short',timeStyle:'short'});
  // Compare exact UTC timestamp (including microseconds), not Date's rounded
  // milliseconds. A server-confirmed OPEN must describe the same live basis.
  const utcStamp=value=>{
    const m=typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
    return m&&Number.isFinite(Date.parse(value))?m[1]+'.'+(m[2]??'').padEnd(6,'0')+'Z':null;
  };
  const serverBasis=value=>value&&Object.keys(value).sort().join(',')==='digest,grid,minutes,reported'&&
    /^[a-f0-9]{64}$/.test(value.digest??'')&&value.minutes===frozen?.minutes&&
    Array.isArray(value.grid)&&value.grid.length===3&&value.grid.every((n,i)=>n===frozen.grid[i])&&
    utcStamp(value.reported)!==null&&utcStamp(value.reported)===utcStamp(frozen.reported)?value.digest:null;
  const noBasis=' Keine aktuelle serverseitige Basisbestätigung; neue Vormerkung nicht verfügbar.';
  async function send(operation,fields={}){
    if(invalidated||busy)return;
    if(!sameBasis()){invalidate();return;}
    const request=++generation;
    busy=true;lockDraft(true);
    out.textContent=operation==='open'?'Vormerkung wird gelesen …':'Vormerkung wird gespeichert …';
    let reply=null;
    try{reply=await readTrial({anchor,rule,helper,path,operation,basis_protocol:1,...fields});}catch{/* no retry */}
    if(request!==generation||disposed)return;
    if(!sameBasis()){invalidate();return;}
    busy=false;
    if(operation==='open'&&reply?.available===false){
      // The Store also returns available:false when it cannot verify the current basis.
      const exact=typeof reply==='object'&&!Array.isArray(reply)&&Reflect.ownKeys(reply).length===3&&
        ['available','basis_protocol','basis'].every(key=>Object.hasOwn(reply,key))&&
        reply.basis_protocol===1&&typeof reply.basis?.digest==='string';
      acceptedBasis=exact?serverBasis(reply.basis):null;
      out.textContent=acceptedBasis?'Keine Testphase vorgemerkt.':
        'Vormerkung konnte für diesen Regler nicht bestätigt werden.'+noBasis;
      lockDraft(!acceptedBasis||initial===undefined);return;
    }
    if(operation==='open')acceptedBasis=reply?.basis_protocol===1?serverBasis(reply.basis):null;
    const a=Date.parse(reply?.starts),b=Date.parse(reply?.expires);
    if(reply?.available!==true||!['metadata_only','expired'].includes(reply.state)||
       reply.applied!==false||reply.observed_count!==0||
       !whole(reply.baseline,5,30)||!whole(reply.candidate,5,30)||
       !Number.isFinite(a)||!Number.isFinite(b)||b<=a||b-a>14*86400000||
       (operation==='start'&&(reply.basis_protocol!==1||reply.state!=='metadata_only'||reply.baseline!==frozen.minutes||
        reply.candidate!==fields.candidate||!validCandidate(reply.candidate)))){
      out.textContent=operation==='start'?
        'Vormerkung nicht bestätigt. Öffne den Regler erneut, um den gespeicherten Stand zu prüfen.':
        'Vormerkung konnte für diesen Regler nicht bestätigt werden.';
      return;
    }
    const expired=reply.state==='expired';
    out.textContent=(expired?'Vormerkung abgelaufen':'Testphase vorgemerkt')+
      ': '+reply.candidate+' Min. · '+formatter.format(a)+' bis '+formatter.format(b)+
      '. '+(operation==='open'?'Damals vorgemerkter Ausgangswert: '+reply.baseline+' Min. (kein aktueller Messwert). ':
        'Ausgangswert: '+reply.baseline+' Min. ')+'Kein Helferwert geändert, keine Beobachtungen erfasst.';
    if(operation==='open'&&!acceptedBasis)out.textContent+=noBasis;
    if(!expired&&acceptedBasis){
      status.textContent='Aktuelle Minutenbasis: '+frozen.minutes+' Min.';
      out.textContent+=' Nur vorgemerkt. Die Automatik bleibt unverändert. Nach Ablauf den Regler erneut öffnen.';
    }
    lockDraft(!acceptedBasis||!expired||initial===undefined);
  }
  start.onclick=()=>{
    if(invalidated||busy||start.disabled||!acceptedBasis)return;
    if(!sameBasis()){invalidate();return;}
    const value=candidate.valueAsNumber, period=days.valueAsNumber;
    if(!validCandidate(value)||!whole(period,1,14)){
      out.textContent='Wähle einen abweichenden ganzzahligen Testwert im gültigen Helferraster (5–30 Min.) und 1–14 Tage.';
      return;
    }
    void send('start',{candidate:value,days:period,expected_basis:acceptedBasis});
  };
  if(sameBasis())void send('open');else invalidate();
  return {dispose};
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
