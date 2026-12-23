/** Read-only view for pilotsuite-motion-routes/1; no device/HA services. */
export function mountBrainMotionRoutes(host, {zones=[],zone=null,report=null,onOpenZone=null,onObservePair=null}={}) {
  const doc=host.ownerDocument;
  const number=new Intl.NumberFormat('de-DE');
  const percent=new Intl.NumberFormat('de-DE',{style:'percent',maximumFractionDigits:0});
  function el(tag, text) {
    const node=doc.createElement(tag);
    if(text!==undefined) node.textContent=text;
    return node;
  }
  const section=el('section');
  section.dataset.psMotionRoutes='';
  const heading=el('h3','Bewegungswege');
  const explanation=el('p','Pfeile zeigen zeitlich zusammenhängende Sensorfolgen, keine Personenwege. Eine häufige Folge bestätigt keine räumliche Verbindung.');
  const frequency=el('p','Balken und Prozentwerte zeigen den Anteil an allen beobachteten Abfolgen je Richtung für die gewählte Zone im Berichtszeitraum. Sie zeigen keine Live-Aktivität.');
  const chooser=el('select');
  const label=el('label','Habituszone ');
  label.append(chooser);
  const status=el('p');
  status.setAttribute('role','status');
  const output=el('div');
  const openZone=el('button','Automationen der Zone öffnen');
  openZone.type='button';
  openZone.onclick=()=>{
    if(section.isConnected&&zoneNames.has(current)&&typeof onOpenZone==='function')onOpenZone(current);
  };
  section.append(heading,explanation,frequency,label,openZone,status,output);
  host.append(section);
  let current=zone, currentRoom='',disposePair=null;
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
    disposePair?.();disposePair=null;output.replaceChildren();
    openZone.hidden=typeof onOpenZone!=='function'||!zoneNames.has(current);
    if(!openZone.hidden)
      openZone.setAttribute('aria-label','Automationen der Zone '+zoneNames.get(current)+' öffnen');
    if(!current){
      status.textContent='Keine freigegebene Habituszone verfügbar.';
      return;
    }
    if(report?.schema!=='pilotsuite-motion-routes/1'||!Array.isArray(report.zones)){
      status.textContent='Keine auswertbare Bewegungshistorie verfügbar.';
      return;
    }
    const seen=new Map(), edges=[];
    for(const edge of report.zones){
      if(!edge||edge.a===edge.b||!zoneNames.has(edge.a)||!zoneNames.has(edge.b)||
         !validCount(edge.a_to_b)||!validCount(edge.b_to_a))continue;
      if(edge.a!==current&&edge.b!==current)continue;
      const forward=edge.a===current;
      const other=forward?edge.b:edge.a;
      if(seen.has(other)){seen.set(other,null);continue;}
      seen.set(other,{
        other,confirmed:edge.confirmed===true,
        out:forward?edge.a_to_b:edge.b_to_a,in:forward?edge.b_to_a:edge.a_to_b,
      });
    }
    edges.push(...[...seen.values()].filter(Boolean));
    if([...seen.values()].includes(null))output.append(el('p','Mehrdeutige Verbindungen sind aus dieser Ansicht ausgeschlossen.'));
    const outgoing=edges.reduce((n,edge)=>n+edge.out,0);
    const incoming=edges.reduce((n,edge)=>n+edge.in,0);
    status.textContent=!edges.length?'Keine Bewegung zwischen dieser und anderen Zonen erfasst.':
      outgoing+incoming===0?
      'Verbindung vorhanden, aber keine Bewegung beobachtet. Keine Aussage über eine Sackgasse.':
      outgoing===0?'Nur Zufluss beobachtet. Kein beobachteter Abfluss ist kein Beweis für eine Sackgasse.':
      number.format(outgoing)+' Abfolgen hinaus, '+number.format(incoming)+' hinein.';
    const list=el('ul');
    if(edges.length)output.append(el('p','Historische Wegkarte: gewählte Zone links, Zielzone rechts. Oben hinaus, unten hinein. Strichstärke entspricht dem jeweiligen Richtungsanteil; Grau bedeutet keine Beobachtung, gestrichelt keine bestätigte Verbindung oder keine Beobachtung.'));
    const flow=(name,count,total)=>{
      const row=el('div');
      row.append(el('span',name+': '+number.format(count)+(total?' ('+percent.format(count/total)+')':'')));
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
        current=edge.other;currentRoom='';chooser.value=current;draw();
        chooser.focus({preventScroll:true});
      };
      item.append(jump,' · ',el('span',edge.confirmed?'Räumlich bestätigt':'Beobachtete Folge · räumlich nicht bestätigt'),
        el('div',zoneNames.get(current)+' ↔ '+name),directionalGraphic(edge.out,edge.in,outgoing,incoming,edge.confirmed),
        flow('Hinaus → '+name,edge.out,outgoing),flow('Hinein ← '+name,edge.in,incoming));
      list.append(item);
    }
    if(edges.length)output.append(list);
    const proposal=el('section');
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
    const selected=qualified?rowsForPair.filter(row=>row.from===current||row.to===current):[];
    if(!selected.length){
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
          analyze.onclick=()=>{if(section.isConnected&&zoneNames.has(row.to))onOpenZone(row.to);};
          box.append(analyze);
        }
        proposal.append(box);
      }
    }
    if(report.finite_route_learning===true&&typeof onObservePair==='function'&&zoneNames.size>1){
      const label=el('label','Zweite Habituszone für den Lernabgleich ');
      const peer=el('select');const blank=el('option','Zone wählen');blank.value='';peer.append(blank);
      for(const [key,name] of zoneNames)if(key!==current){
        const option=el('option',name);option.value=key;peer.append(option);
      }
      label.append(peer);proposal.append(label);
      const slot=el('div');proposal.append(slot);
      peer.onchange=()=>{
        const selectedPeer=peer.value;disposePair?.();disposePair=null;slot.replaceChildren();peer.value=selectedPeer;
        if(peer.value&&zoneNames.has(peer.value)&&peer.value!==current)
          {
            const dispose=onObservePair(current,peer.value,slot,onOpenZone);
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
         (edge.a.zone!==current&&edge.b.zone!==current)||!validCount(edge.a_to_b)||!validCount(edge.b_to_a))continue;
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
        const roomLabel=el('label','Teilraum '),roomSelect=el('select');
        for(const name of ['',...[...roomNames].sort((a,b)=>a.localeCompare(b,'de'))]){
          const option=el('option',name||'Alle Teilräume');
          option.value=name;roomSelect.append(option);
        }
        roomSelect.value=currentRoom;
        roomSelect.onchange=()=>{currentRoom=roomSelect.value;drawSubrooms();};
        roomLabel.append(roomSelect);details.append(roomLabel);
      }
      drawSubrooms();
      details.open=!edges.length||!!currentRoom;
      details.append(roomStatus,rows);output.append(details);
      if(!edges.length)status.textContent='Keine zonenübergreifende Verbindung in diesem Bericht. Wege innerhalb der Zone stehen unten.';
    }else if(!edges.length){
      status.textContent='Keine bestätigte Verbindung und keine beobachtete Sensorfolge für diese Zone.';
    }
  }
  function update(nextReport,nextZones=zones) {
    report=nextReport;zones=nextZones;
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
  chooser.onchange=()=>{current=chooser.value;currentRoom='';draw();};
  update(report);
  return {update,stopObservation:()=>{disposePair?.();disposePair=null;},destroy:()=>{disposePair?.();section.remove();}};
}
