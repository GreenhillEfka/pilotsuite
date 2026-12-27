/** Read-only view for pilotsuite-motion-routes/1; no device/HA services. */
export function mountBrainMotionRoutes(host, {zones=[],zone=null,report=null,onOpenZone=null,onObservePair=null,isReviewCurrent=null}={}) {
  const doc=host.ownerDocument;
  const number=new Intl.NumberFormat('de-DE');
  const percent=new Intl.NumberFormat('de-DE',{style:'percent',maximumFractionDigits:0});
  function el(tag, text) {
    const node=doc.createElement(tag);
    if(text!==undefined) node.textContent=text;
    return node;
  }
  // Native select intrinsic width follows its longest option. A real HA
  // zone/room name must not make the entire Brain wider than its viewport.
  function field(text) {
    const label=el('label',text),select=el('select');
    label.style.display='block';
    Object.assign(select.style,{display:'block',maxInlineSize:'100%',minBlockSize:'44px',font:'inherit'});
    label.append(select);
    return {label,select};
  }
  const section=el('section');
  section.dataset.psMotionRoutes='';
  const heading=el('h3','Bewegungswege');
  const explanation=el('p','Pfeile zeigen zeitlich zusammenhängende Sensorfolgen, keine Personenwege. Eine häufige Folge bestätigt keine räumliche Verbindung.');
  const coverage=el('p');coverage.dataset.psMotionCoverage='';coverage.setAttribute('aria-live','polite');
  const frequencyReady='Balken und Prozentwerte zeigen den Anteil an allen beobachteten Abfolgen je Richtung für die gewählte Zone im Berichtszeitraum. Sie zeigen keine Live-Aktivität.';
  const frequencyUnknown='Ohne bestätigte Aufzeichnungen für beide Endpunkte gibt es keine vergleichbaren Richtungsanteile. Angezeigte Folgen sind historische Beobachtungen, keine Live-Aktivität.';
  const frequency=el('p',frequencyReady);
  const {label,select:chooser}=field('Habituszone');
  const status=el('p');
  status.setAttribute('role','status');
  const output=el('div');
  const openZone=el('button','Automationen der Zone öffnen');
  openZone.type='button';
  openZone.onclick=()=>{
    if(section.isConnected&&zoneNames.has(current)&&typeof onOpenZone==='function')onOpenZone(current,null,current);
  };
  section.append(heading,explanation,coverage,frequency,label,openZone,status,output);
  host.append(section);
  let current=zone, currentRoom='',disposePair=null,reviewBox=null,reviewButtons=[],proposalView=null;
  let reviewLease=false,pairGeneration=0;
  const authorityCurrent=()=>section.isConnected&&typeof isReviewCurrent==='function'&&isReviewCurrent()===true;
  const reviewCurrent=()=>reviewLease&&authorityCurrent();
  const closeReview=()=>{reviewBox?.remove();reviewBox=null;};
  const retirePair=()=>{pairGeneration++;const dispose=disposePair;disposePair=null;dispose?.();};
  const neutralProposal=proposal=>proposal.replaceChildren(el('h4','Vorschläge · Historische Sensorfolgen'),
    el('p','Aktuelle Zuordnung oder Freigabe nicht bestätigt. Lade die Bewegungswege erneut, um Vorschläge oder Lernabgleich zu prüfen.'));
  const invalidateReview=()=>{
    if(reviewCurrent()||!reviewLease)return;
    reviewLease=false;closeReview();for(const button of reviewButtons)button.hidden=true;
    retirePair();if(proposalView)neutralProposal(proposalView);
  };
  let zoneNames=new Map();
  const validCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=25000;
  // These are directional historical shares, not an inferred floor plan or live trace.
  const svgNS='http://www.w3.org/2000/svg';
  function directionalGraphic(out,incoming,outTotal,inTotal,confirmed){
    const svg=doc.createElementNS(svgNS,'svg');
    svg.setAttribute('viewBox','0 0 180 38');svg.setAttribute('width','180');svg.setAttribute('height','38');
    svg.setAttribute('aria-hidden','true');svg.dataset.psDirectionalRoute='';
    const stroke=(count,total,y,reverse)=>{
      const color=count?(reverse?'#b45309':'#087c8e'):'#88939d';
      const line=doc.createElementNS(svgNS,'line'),arrow=doc.createElementNS(svgNS,'path');
      line.setAttribute('x1','16');line.setAttribute('x2','164');line.setAttribute('y1',y);line.setAttribute('y2',y);
      line.setAttribute('stroke',color);line.setAttribute('stroke-width',count&&total?String(1+7*count/total):'1');
      line.setAttribute('stroke-linecap','round');
      if(!confirmed||!count)line.setAttribute('stroke-dasharray','5 4');
      arrow.setAttribute('d',reverse?`M 22 ${y-5} L 15 ${y} L 22 ${y+5}`:`M 158 ${y-5} L 165 ${y} L 158 ${y+5}`);
      arrow.setAttribute('fill','none');arrow.setAttribute('stroke',color);arrow.setAttribute('stroke-width','2');
      svg.append(line,arrow);
    };
    stroke(out,outTotal,10,false);stroke(incoming,inTotal,28,true);
    return svg;
  }

  function draw() {
    retirePair();closeReview();reviewButtons=[];proposalView=null;output.replaceChildren();
    if(!authorityCurrent())reviewLease=false;
    openZone.hidden=typeof onOpenZone!=='function'||!zoneNames.has(current);
    if(!openZone.hidden)
      openZone.setAttribute('aria-label','Automationen der Zone '+zoneNames.get(current)+' öffnen');
    const validReport=report?.schema==='pilotsuite-motion-routes/1'&&Array.isArray(report.zones);
    const assigned=report?.assigned_inputs,recorded=report?.recorded_inputs;
    const countsKnown=validReport&&Number.isSafeInteger(assigned)&&assigned>=0&&assigned<=48&&
      Number.isSafeInteger(recorded)&&recorded>=0&&recorded<=assigned;
    const noRecordings=countsKnown&&recorded===0;
    const zoneEvidence=new Map();
  const modernCoverage=Object.hasOwn(report??{},'zone_coverage'); let modernCoverageValid=false;
    if(countsKnown&&Array.isArray(report.zone_coverage)&&report.zone_coverage.length<=48){
      let sumAssigned=0,sumRecorded=0,valid=true;
      for(const row of report.zone_coverage){
        if(!row||!zoneNames.has(row.anchor)||zoneEvidence.has(row.anchor)||!Number.isSafeInteger(row.assigned)||
           row.assigned<1||row.assigned>48||!Number.isSafeInteger(row.recorded)||row.recorded<0||row.recorded>row.assigned||
           !Number.isSafeInteger(row.usable)||row.usable<0||row.usable>row.recorded){valid=false;break;}
        zoneEvidence.set(row.anchor,row.usable);
        sumAssigned+=row.assigned;sumRecorded+=row.recorded;
      }
      if(!valid||sumAssigned!==assigned||sumRecorded!==recorded)zoneEvidence.clear();
    else modernCoverageValid=true;
    }
    const usable=anchor=>(zoneEvidence.get(anchor)??0)>0;
    const coverageText=!countsKnown?'Aufzeichnungsabdeckung unbekannt. Keine Aussage über unbeobachtete Wege.':
      assigned===0?'Keine bestätigten zugeordneten Sensoren im Bericht. Keine Aussage über Bewegungen.':
      'Aufzeichnungen für '+number.format(recorded)+' von '+number.format(assigned)+' zugeordneten Sensoren im gesamten Bericht. '+
        (recorded===0?'Keine Aufzeichnungsreihe vorhanden. Keine Aussage über Bewegungen.':
          (recorded<assigned?number.format(assigned-recorded)+' ohne Aufzeichnungsreihe. ':'')+
          'Vorhandene Reihen belegen keine lückenlose Abdeckung. Keine Aussage über unbeobachtete Wege.');
    if(coverage.textContent!==coverageText)coverage.textContent=coverageText;
    frequency.textContent=frequencyReady;
    if(!current){
      status.textContent='Keine freigegebene Habituszone verfügbar.';
      return;
    }
    if(!validReport){
      status.textContent='Keine auswertbare Bewegungshistorie verfügbar.';
      return;
    }
    const missingStatus='Keine Aufzeichnungsreihe im Bericht; Bewegungen sind nicht beurteilbar.';
    const seen=new Map(), edges=[];
    for(const edge of report.zones){
      if(!edge||edge.a===edge.b||!zoneNames.has(edge.a)||!zoneNames.has(edge.b)||
         !validCount(edge.a_to_b)||!validCount(edge.b_to_a)||noRecordings&&(edge.a_to_b!==0||edge.b_to_a!==0))continue;
      if(edge.a!==current&&edge.b!==current)continue;
      const forward=edge.a===current;
      const other=forward?edge.b:edge.a;
      if(seen.has(other)){seen.set(other,null);continue;}
      seen.set(other,{
        other,confirmed:edge.confirmed===true,zeroKnown:usable(current)&&usable(other),
        out:forward?edge.a_to_b:edge.b_to_a,in:forward?edge.b_to_a:edge.a_to_b,
      });
    }
    edges.push(...[...seen.values()].filter(Boolean));
    const ambiguous=[...seen.values()].includes(null);
    if(ambiguous)output.append(el('p','Mehrdeutige Verbindungen sind aus dieser Ansicht ausgeschlossen.'));
    const unresolved=edges.some(edge=>!edge.zeroKnown&&(!edge.out||!edge.in));
    // A positive count is still historical evidence, but an explicitly contradictory
    // modern coverage receipt cannot support a comparison of direction shares.
    const compare=!unresolved&&!ambiguous&&(!modernCoverage||(modernCoverageValid&&edges.every(edge=>edge.zeroKnown)));
    if(!compare)frequency.textContent=frequencyUnknown;
    const outgoing=edges.reduce((n,edge)=>n+edge.out,0);
    const incoming=edges.reduce((n,edge)=>n+edge.in,0);
    status.textContent=noRecordings?missingStatus:unresolved?
      'Aufzeichnung für mindestens eine Richtung nicht bestätigt. Nur vorhandene Beobachtungen sind angegeben.':
      !edges.length?'Keine zonenübergreifende Sensorfolge in diesem Bericht belegt.':
      outgoing+incoming===0?
      '0 beobachtet aus vorhandenen Reihen. Keine Aussage über eine Sackgasse.':
      outgoing===0?'Nur Zufluss beobachtet. Kein beobachteter Abfluss ist kein Beweis für eine Sackgasse.':
      number.format(outgoing)+' Abfolgen hinaus, '+number.format(incoming)+' hinein.';
    const list=el('ul');
    if(edges.length)output.append(el('p','Historische Wegkarte: gewählte Zone links, Zielzone rechts. Oben hinaus, unten hinein. '+
      (compare?'Strichstärke entspricht dem jeweiligen Richtungsanteil. ':'Strichstärke bleibt gleich, solange nicht alle Richtungen vergleichbar sind. ')+
      'Grau zeigt keine belegte Folge. Gestrichelte Linien zeigen eine unbestätigte Verbindung, eine fehlende Aufzeichnung oder keine beobachtete Folge.'));
    const flow=(name,count,total,zeroKnown=false)=>{
      const row=el('div');
      const text=count?number.format(count)+(total?' ('+percent.format(count/total)+')':''):
        zeroKnown?'0 beobachtet aus vorhandenen Reihen':'Aufzeichnung nicht bestätigt';
      row.append(el('span',name+': '+text));
      if(total){
        const bar=el('meter');
        bar.min=0;bar.max=total;bar.value=count;
        bar.setAttribute('aria-hidden','true');
        row.append(' ',bar);
      }
      return row;
    };
    edges.sort((a,b)=>(b.in+b.out)-(a.in+a.out)||zoneNames.get(a.other).localeCompare(zoneNames.get(b.other),'de'));
    for(const edge of edges){
      const item=el('li');
      const name=zoneNames.get(edge.other);
      const jump=el('button',name);
      jump.type='button';
      jump.setAttribute('aria-label','Bewegungswege für '+name+' anzeigen');
      jump.onclick=()=>{
        selectZone(edge.other);
        chooser.focus({preventScroll:true});
      };
      item.append(jump,' · ',el('span',edge.confirmed?'Räumlich bestätigt':'Beobachtete Folge · räumlich nicht bestätigt'),
        el('div',zoneNames.get(current)+' ↔ '+name),directionalGraphic(edge.out,edge.in,compare?outgoing:0,compare?incoming:0,edge.confirmed),
        flow('Hinaus → '+name,edge.out,compare?outgoing:0,edge.zeroKnown),flow('Hinein ← '+name,edge.in,compare?incoming:0,edge.zeroKnown));
      if(edge.out>0&&(!modernCoverage||modernCoverageValid&&edge.zeroKnown)&&reviewCurrent()&&typeof onOpenZone==='function'){
        const source=current,destination=edge.other;
        const check=el('button','Übergabe prüfen');check.type='button';
        check.setAttribute('aria-label','Übergabe '+zoneNames.get(source)+' nach '+name+' prüfen');
        check.onclick=()=>{
          if(!reviewCurrent()||!check.isConnected||source!==current||!zoneNames.has(destination)){invalidateReview();return;}
          closeReview();
          const box=el('section');reviewBox=box;box.dataset.psHandoverReview='';
          const title=el('h4','Manueller Prüfplan · '+zoneNames.get(source)+' → '+zoneNames.get(destination));
          title.tabIndex=-1;
          box.append(title,el('p',number.format(edge.out)+' historische Sensorfolgen in dieser Richtung im geladenen Zeitraum. '+
            (edge.confirmed?'Räumlich bestätigt. ':'Räumliche Verbindung nicht bestätigt. ')+
            'Kein Nachweis von Abgang, Ankunft oder Personenweg. Keine qualifizierte automatische Übergabe.'),
            el('p','Keine Automation wird angelegt, gespeichert oder ausgelöst. Bestehende Regeln, Szenen und Nachlauf-Helfer zuerst im Originaleditor prüfen. Eine gleichwertige Regel nicht duplizieren.'));
          const guards=el('ul');for(const text of [
            'Auslöser: Zieleintritt und Quellabgang unabhängig prüfen.',
            'Bedingungen: Quelle bei weiterer oder unbekannter Belegung erhalten; Nachlauf und manuelle Sperren beachten.',
            'Aktionen: nur passende Originalszene und eindeutig zugeordnete Ziele prüfen. Geteilte Medien nicht übernehmen, gruppieren oder umschalten.',
            'Grenzen: unbekannte Voraussetzungen, Konflikte und Mehrfachauslösung prüfen; Vorschau vor getrenntem Speichern und Aktivieren.'
          ])guards.append(el('li',text));box.append(guards);
          for(const [role,key] of [['Quellzone',source],['Zielzone',destination]]){
            const open=el('button',role+' · Automationen und Szenen prüfen');open.type='button';
            open.onclick=()=>{if(reviewCurrent()&&box.isConnected&&reviewBox===box&&current===source&&zoneNames.has(key))onOpenZone(key,key===destination?{from:source,to:destination}:null,source);else invalidateReview();};
            box.append(open);
          }
          const close=el('button','Prüfplan schließen');close.type='button';close.onclick=()=>{if(reviewBox===box){closeReview();if(check.isConnected)check.focus({preventScroll:true});}};
          box.append(close);item.append(box);title.focus({preventScroll:true});
        };
        reviewButtons.push(check);item.append(check);
      }
      list.append(item);
    }
    if(edges.length)output.append(list);
    const proposal=el('section');proposalView=proposal;
    proposal.dataset.psMotionProposal='';
    proposal.append(el('h4','Vorschläge · Historische Sensorfolgen'));
    const review=report.proposal_review;
    const valid=(review?.schema==='pilotsuite-motion-proposals/1'&&review.status==='reconciled_observation'&&
      Number.isSafeInteger(review.observed_minutes)&&review.observed_minutes>=5&&review.observed_minutes<=15&&
      review.max_gap_seconds===45&&Array.isArray(review.proposals)&&review.proposals.length===2);
    const rowsForPair=valid?review.proposals:[];
    const validRow=row=>row&&row.from!==row.to&&zoneNames.has(row.from)&&zoneNames.has(row.to)&&
      validCount(row.observed_follows)&&row.observed_follows>=3&&validCount(row.counterexamples)&&
      validCount(row.censored)&&validCount(row.distinct_minute_bins)&&row.distinct_minute_bins>=2&&
      row.distinct_minute_bins<=review.observed_minutes+1&&row.distinct_minute_bins<=row.observed_follows&&
      row.next_analysis==='review_existing_zone_rules';
    const qualified=rowsForPair.length===2&&rowsForPair.every(validRow)&&
      rowsForPair[0].from===rowsForPair[1].to&&rowsForPair[0].to===rowsForPair[1].from;
    const selected=qualified&&reviewCurrent()?rowsForPair.filter(row=>row.from===current||row.to===current):[];
    if(!reviewCurrent()&&(qualified||report.finite_route_learning===true)){neutralProposal(proposal);}
    else if(!selected.length){
      proposal.append(el('p',review?.status==='repetition_insufficient'?
        'Kein Vorschlag: beidseitige Wiederholungen in getrennten Zeitabschnitten fehlen.':
        'Kein Vorschlag: vollständige zeitliche Abdeckung ist nicht nachgewiesen.'));
    }else{
      proposal.append(el('p','Abgeglichene Beobachtung über '+review.observed_minutes+
        ' Minuten, nur für diese Sensoren. Keine Personenwege oder Ursachen; auch unbeobachtete Bewegungen bleiben unbekannt.'));
      for(const row of selected){
        const label=zoneNames.get(row.from)+' → '+zoneNames.get(row.to);
        const box=el('div');
        box.append(el('strong',label),el('p',row.observed_follows+' passende Folgen · '+
          row.counterexamples+' Gegenbeispiele ohne passende Folge innerhalb von 45 s · '+
          row.censored+' am Fensterrand nicht bewertbar.'));
        if(typeof onOpenZone==='function'){
          const analyze=el('button','Vorhandene Regeln und Nachlauf-Helfer prüfen');
          analyze.type='button';
          analyze.setAttribute('aria-label','Vorhandene Regeln und Nachlauf-Helfer in '+zoneNames.get(row.to)+' prüfen');
          analyze.onclick=()=>{if(analyze.isConnected&&reviewCurrent()&&zoneNames.has(row.to))onOpenZone(row.to,null,current);else if(analyze.isConnected)invalidateReview();};
          box.append(analyze);
        }
        proposal.append(box);
      }
    }
    if(reviewCurrent()&&report.finite_route_learning===true&&typeof onObservePair==='function'&&zoneNames.size>1){
      const {label,select:peer}=field('Zweite Habituszone für den Lernabgleich');
      const blank=el('option','Zone wählen');blank.value='';peer.append(blank);
      for(const [key,name] of zoneNames)if(key!==current){
        const option=el('option',name);option.value=key;peer.append(option);
      }
      proposal.append(label);
      const slot=el('div');proposal.append(slot);
      peer.onchange=()=>{
        if(!peer.isConnected)return;
        if(!reviewCurrent()){invalidateReview();return;}
        const selectedPeer=peer.value;retirePair();slot.replaceChildren();peer.value=selectedPeer;
        if(selectedPeer&&zoneNames.has(selectedPeer)&&selectedPeer!==current){
          const selectedZone=current,generation=pairGeneration;
          const pairCurrent=()=>reviewCurrent()&&peer.isConnected&&slot.isConnected&&generation===pairGeneration&&
            current===selectedZone&&peer.value===selectedPeer;
          const reviewZone=typeof onOpenZone==='function'?(anchor,pair)=>{
            if(pairCurrent())onOpenZone(anchor,pair,selectedZone);
            else if(peer.isConnected&&generation===pairGeneration)invalidateReview();
          }:null;
          const dispose=onObservePair(selectedZone,selectedPeer,slot,reviewZone,pairCurrent);
          disposePair=()=>{dispose?.();slot.replaceChildren();peer.value='';};
        }
      };
    }
    output.append(proposal);
    const details=el('details');
    details.append(el('summary','Teilräume'));
    const rows=el('ul'), placeEdges=[], roomNames=new Set();
    for(const edge of Array.isArray(report.places)?report.places:[]){
      if(!edge||!zoneNames.has(edge.a?.zone)||!zoneNames.has(edge.b?.zone)||
         (edge.a.zone!==current&&edge.b.zone!==current)||!validCount(edge.a_to_b)||!validCount(edge.b_to_a)||noRecordings&&(edge.a_to_b!==0||edge.b_to_a!==0))continue;
      placeEdges.push(edge);
      for(const p of [edge.a,edge.b])
        if(p.zone===current&&typeof p.room==='string'&&p.room)roomNames.add(p.room);
    }
    if(!roomNames.has(currentRoom))currentRoom='';
    const roomStatus=el('p');
    roomStatus.setAttribute('aria-live','polite');
    function drawSubrooms() {
      rows.replaceChildren();
      let confirmed=0, observed=0;
      for(const edge of placeEdges){
        if(currentRoom&&![edge.a,edge.b].some(p=>p.zone===current&&p.room===currentRoom))continue;
        const name=p=>[zoneNames.get(p.zone),typeof p.room==='string'?p.room:''].filter(Boolean).join(' / ');
        const a=name(edge.a),b=name(edge.b);
        const item=el('li');
        if(edge.confirmed===true)confirmed++;else observed++;
        item.append(el('strong',a+' ↔ '+b), ' · ', edge.confirmed===true?'Räumlich bestätigt':'Nur beobachtet · räumlich nicht bestätigt',
          flow(a+' → '+b,edge.a_to_b,0),flow(b+' → '+a,edge.b_to_a,0));
        rows.append(item);
      }
      roomStatus.textContent=confirmed+' räumlich bestätigt · '+observed+' nur beobachtet';
    }
    if(placeEdges.length){
      if(roomNames.size){
        const {label:roomLabel,select:roomSelect}=field('Teilraum');
        for(const name of ['',...[...roomNames].sort((a,b)=>a.localeCompare(b,'de'))]){
          const option=el('option',name||'Alle Teilräume');
          option.value=name;roomSelect.append(option);
        }
        roomSelect.value=currentRoom;
        roomSelect.onchange=()=>{currentRoom=roomSelect.value;drawSubrooms();};
        details.append(roomLabel);
      }
      drawSubrooms();
      details.open=!edges.length||!!currentRoom;
      details.append(roomStatus,rows);output.append(details);
      if(!edges.length&&!noRecordings)status.textContent='Keine zonenübergreifende Verbindung in diesem Bericht. Wege innerhalb der Zone stehen unten.';
    }else if(!edges.length&&!noRecordings){
      status.textContent='Keine bestätigte Verbindung und keine beobachtete Sensorfolge für diese Zone.';
    }
  }
  function update(nextReport,nextZones=zones) {
    report=nextReport;zones=nextZones;
    // Only the explicit fresh report update can establish a new review lease.
    reviewLease=authorityCurrent();
    zoneNames=new Map(zones.filter(row=>typeof row?.key==='string'&&row.key&&typeof row.label==='string'&&row.label)
      .map(row=>[row.key,row.label]));
    if(!zoneNames.has(current)){current=zoneNames.keys().next().value??null;currentRoom='';}
    chooser.replaceChildren();
    for(const [key,name] of zoneNames) {
      const option=el('option',name);
      option.value=key;
      chooser.append(option);
    }
    chooser.value=current??'';
    chooser.disabled=!current;
    draw();
  }
  function selectZone(anchor){
    if(!zoneNames.has(anchor))return false;
    if(current!==anchor||currentRoom){current=anchor;currentRoom='';chooser.value=current;draw();}
    return true;
  }
  chooser.onchange=()=>selectZone(chooser.value);
  update(report);
  return {update,selectZone,invalidateReview,stopObservation:()=>{retirePair();closeReview();invalidateReview();},destroy:()=>{reviewLease=false;retirePair();closeReview();section.remove();}};
}

/** Manual, non-runnable proposal; no claimed complete duplicate/causal proof. */
export function manualHandoverSceneDraft({from,to,scene,comparison,rules}){
  const binary=/^binary_sensor\.[a-z0-9_]{1,128}$/;
  const light=/^light\.[a-z0-9_]{1,128}$/;
  const ruleId=/^automation\.[a-z0-9_]{1,128}$/;
  if(typeof from!=='string'||typeof to!=='string'||!binary.test(from)||!binary.test(to)||from===to||
     typeof scene?.entity!=='string'||!/^scene\.[a-z0-9_]{1,128}$/.test(scene?.entity??'')||scene.from_dashboard===true||scene.dry_only===true||
     typeof scene.revision!=='string'||!/^[a-f0-9]{64}$/.test(scene.revision)||!Number.isInteger(scene.targets)||scene.targets<1||scene.targets>32||
     comparison?.entity!==scene.entity||comparison.revision!==scene.revision||comparison.dry_only===true||
     !Array.isArray(comparison.rows)||comparison.rows.length!==scene.targets||!Array.isArray(rules)||rules.length>64)return null;
  const leaves=new Set();
  for(const row of comparison.rows){
    if(typeof row?.entity!=='string'||!light.test(row.entity)||leaves.has(row.entity)||!['changed','unchanged'].includes(row.status)||
       !['on','off'].includes(row.current?.state)||!['on','off'].includes(row.target?.state))return null;
    leaves.add(row.entity);
  }
  const known=new Set(),matches=[];
  for(const rule of rules){
    if(typeof rule?.entity!=='string'||!ruleId.test(rule.entity)||known.has(rule.entity)||!Array.isArray(rule.targets)||rule.targets.length>64||
       rule.targets.some(target=>typeof target!=='string'))return null;
    known.add(rule.entity);
    if(rule.targets.some(target=>target===scene.entity||leaves.has(target)))matches.push(rule.entity);
  }
  if(matches.length)return {status:'review_existing',ruleIds:matches.slice(0,3),more:matches.length>3};
  // Even an empty topology projection has incomplete global coverage. Do not
  // pretend this is a conflict-free automation, produce YAML, or grant control.
  return {status:'manual_preview',apply_supported:false,coverage:'visible_literal_targets_only',
    trigger:{trigger:'state',entity_id:to,from:'off',to:'on'},
    condition:{condition:'state',entity_id:from,state:'off'},
    action:{action:'scene.turn_on',target:{entity_id:scene.entity}},
    required_manual_guard:'not_selected',source_shutdown:false,scene_revision:scene.revision};
}
