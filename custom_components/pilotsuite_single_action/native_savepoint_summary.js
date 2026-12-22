/** Read-only UI. The host supplies an authorized metadata source, if any. */
export function mountSavepointSummary(host,{read,active=()=>true,timeZone,onFocusLost}={}){
  const doc=host.ownerDocument;
  const make=(tag,text='')=>{
    const node=doc.createElement(tag);
    node.textContent=text;
    return node;
  };
  const title=make('h4','PilotSuite-Speicherpunkte');
  const help=make('p','Speicherpunkte der PilotSuite-App sind keine Home-Assistant-Sicherung. Hier wird nichts wiederhergestellt.');
  const result=make('p');
  result.setAttribute('role','status');
  host.append(title,help,result);
  let live=true,busy=false;
  const current=()=>live&&host.isConnected&&active();
  let button;
  const dispose=()=>{live=false;host.replaceChildren();};
  dispose.refreshScope=()=>{
    if(!live||active())return;
    live=false;
    const hadFocus=button&&host.getRootNode()?.activeElement===button;
    button?.remove();
    result.textContent='';
    if(hadFocus&&host.isConnected&&typeof onFocusLost==='function')onFocusLost();
  };
  const report=summary=>{
    if(summary?.status!=='available'||!Number.isInteger(summary.count)||summary.count<0||
       !Number.isInteger(summary.unreadable_count)||summary.unreadable_count<0||
       summary.count+summary.unreadable_count>64){
      result.textContent='Speicherpunktübersicht nicht verfügbar. Anzahl und letzter Speicherpunkt unbekannt.';
      return;
    }
    if(summary.unreadable_count){
      result.textContent='Mindestens ein Speicherpunkt ist nicht lesbar oder mit dieser Version nicht kompatibel.';
      return;
    }
    if(summary.count===0&&summary.latest_at===null){
      result.textContent='Keine lokalen PilotSuite-Speicherpunkte vorhanden.';
      return;
    }
    const timestamp=typeof summary.latest_at==='string'&&summary.latest_at.length<=64&&
      /(?:Z|[+-]\d{2}:\d{2})$/.test(summary.latest_at)?new Date(summary.latest_at):null;
    if(summary.count===0||!timestamp||!Number.isFinite(timestamp.getTime())){
      result.textContent='Anzahl und letzter Speicherpunkt konnten nicht geprüft werden.';
      return;
    }
    let display;
    try{display=new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'short',timeZone}).format(timestamp);}
    catch{result.textContent='Zeitpunkt des letzten Speicherpunkts konnte nicht angezeigt werden.';return;}
    result.textContent=summary.count===1?'1 lokaler Speicherpunkt · erstellt '+display+'.':
      summary.count+' lokale Speicherpunkte · zuletzt '+display+'.';
  };
  if(typeof read!=='function'){
    result.textContent='PilotSuite-App nicht verbunden. Anzahl und letzter Speicherpunkt unbekannt.';
    return dispose;
  }
  button=make('button','Speicherpunkte anzeigen');
  button.type='button';
  result.before(button);
  button.onclick=async()=>{
    if(!current()||busy)return;
    busy=true;
    button.setAttribute('aria-disabled','true');
    result.textContent='Speicherpunkte werden gelesen …';
    try{
      const answer=await read();
      if(current())report(answer);
    }catch{if(current())report(null);}
    finally{
      busy=false;
      if(current())button.removeAttribute('aria-disabled');
    }
  };
  return dispose;
}
