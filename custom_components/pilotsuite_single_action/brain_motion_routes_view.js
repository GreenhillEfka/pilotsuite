/** Read-only view for pilotsuite-motion-routes/1; no device/HA services. */
export function mountBrainMotionRoutes(host, {zones=[],zone=null,report=null,onOpenZone=null}={}) {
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
  let current=zone, currentRoom='';
  let zoneNames=new Map();
  const validCount=n=>Number.isSafeInteger(n)&&n>=0;

  function draw() {
    output.replaceChildren();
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
    const seen=new Set(), edges=[];
    for(const edge of report.zones){
      if(!edge||edge.a===edge.b||!zoneNames.has(edge.a)||!zoneNames.has(edge.b)||
         !validCount(edge.a_to_b)||!validCount(edge.b_to_a))continue;
      if(edge.a!==current&&edge.b!==current)continue;
      const forward=edge.a===current;
      const other=forward?edge.b:edge.a;
      if(seen.has(other))continue;
      seen.add(other);
      edges.push({
        other,confirmed:edge.confirmed===true,
        out:forward?edge.a_to_b:edge.b_to_a,in:forward?edge.b_to_a:edge.a_to_b,
      });
    }
    const outgoing=edges.reduce((n,edge)=>n+edge.out,0);
    const incoming=edges.reduce((n,edge)=>n+edge.in,0);
    status.textContent=!edges.length?'Keine Bewegung zwischen dieser und anderen Zonen erfasst.':
      outgoing+incoming===0?
      'Verbindung vorhanden, aber keine Bewegung beobachtet. Keine Aussage über eine Sackgasse.':
      outgoing===0?'Nur Zufluss beobachtet. Kein beobachteter Abfluss ist kein Beweis für eine Sackgasse.':
      number.format(outgoing)+' Abfolgen hinaus, '+number.format(incoming)+' hinein.';
    const list=el('ul');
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
        flow('Hinaus → '+name,edge.out,outgoing),flow('Hinein ← '+name,edge.in,incoming));
      list.append(item);
    }
    if(edges.length)output.append(list);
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
  return {update,destroy:()=>section.remove()};
}
