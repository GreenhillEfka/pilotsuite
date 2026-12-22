/** Inert until the host supplies an actor- and zone-scoped, authorized reader. */
export function mountProfileSummary(host,{read,active=()=>true,onFocusLost}={}){
  const doc=host.ownerDocument,make=(tag,text='')=>{
    const node=doc.createElement(tag);node.textContent=text;return node;
  };
  const card=make('section'),title=make('h3','PilotSuite-Profil'),status=make('p');
  const help=make('p','Gespeicherte Auswertungseinstellungen der PilotSuite-App. Home-Assistant-Zuordnungen und Gerätesteuerung bleiben getrennt.');
  status.setAttribute('role','status');
  card.setAttribute('aria-label','PilotSuite-Profil');
  card.append(title,help,status);
  host.append(card);
  const unavailable='Gespeichertes Profil nicht verfügbar. Ob ein Profil vorhanden ist, bleibt offen.';
  let live=true,busy=false,button;
  const current=()=>live&&card.isConnected&&active();
  const dispose=()=>{live=false;card.remove();};
  dispose.refreshScope=()=>{
    if(!live||active())return;
    const focused=button&&button.getRootNode()?.activeElement===button;
    dispose();
    if(focused&&host.isConnected&&typeof onFocusLost==='function')onFocusLost();
  };
  if(typeof read!=='function'){status.textContent=unavailable;return dispose;}
  button=make('button','Profil anzeigen');
  button.type='button';status.before(button);
  button.onclick=async()=>{
    if(!current()||busy)return;
    busy=true;button.setAttribute('aria-disabled','true');status.textContent='Profil wird gelesen …';
    try{
      const answer=await read();
      if(!current())return;
      if(answer?.status==='matched'&&typeof answer.name==='string'&&answer.name.trim()
          &&answer.name.length<=80&&typeof answer.evaluation_active==='boolean'){
        status.textContent=answer.name+' · Auswertung '+(answer.evaluation_active?'aktiv.':'pausiert.');
      }else if(answer?.status==='empty'){
        status.textContent='Für diese Zone ist kein PilotSuite-Profil gespeichert.';
      }else if(answer?.status==='ambiguous'){
        status.textContent='Für diese Zone ist kein Profil eindeutig zugeordnet.';
      }else status.textContent=unavailable;
    }catch{if(current())status.textContent=unavailable;}
    finally{
      busy=false;if(current())button.removeAttribute('aria-disabled');
    }
  };
  return dispose;
}
