/*
 * Unregistered UI prototype. The host supplies independently verified,
 * permission-scoped receipts; this component neither correlates raw Recorder
 * state changes nor establishes provenance or permissions from browser input.
 */
let serial=0;
const receiptPattern=/^[A-Za-z0-9_-]{32}$/;
const messages=Object.freeze({
  turn_on:'Die Regelspur belegt einen Einschalt-Schritt.',
  turn_off:'Die Regelspur belegt einen Ausschalt-Schritt.',
});
const keys=(value,expected)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).length===expected.length&&expected.every(key=>Object.hasOwn(value,key));

// The backend attaches an opaque token to its own timeline row. Do not pass an
// event/provenance tuple into this UI or try to reassess that binding here.
export function createZoneTimelineRunProof({document,receipt,read,active=()=>true}){
  if(typeof read!=='function'||typeof receipt!=='string'||!receiptPattern.test(receipt))return null;
  const el=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node;};
  const action=(text,handler)=>{const b=el('button',text);b.type='button';b.onclick=handler;return b;};
  const container=el('div'),idRef='ps-timeline-run-'+(++serial);
  const title=el('h4','Laufbeleg'),outcome=el('p'),panel=el('section');
  title.tabIndex=-1;title.id=idRef+'-title';
  panel.id=idRef;panel.hidden=true;panel.setAttribute('aria-labelledby',title.id);
  outcome.setAttribute('role','status');
  let sequence=0,busy=false,closed=false,withdrawn=false,retry=false;
  const current=()=>!closed&&container.isConnected&&active();
  const close=action('Zurück zum Ereignis',()=>{
    if(!current())return;
    sequence++;panel.hidden=true;
    open.setAttribute('aria-expanded','false');
    open.textContent=withdrawn?'Laufbeleg nicht verfügbar':retry?'Laufbeleg erneut prüfen':'Laufbeleg öffnen';
    open.focus({preventScroll:true});
  });
  const result=el('div');
  const open=action('Laufbeleg öffnen',async()=>{
    if(!current()||busy||withdrawn||!panel.hidden)return;
    const generation=++sequence,still=()=>generation===sequence&&current()&&!panel.hidden;
    busy=true;open.setAttribute('aria-disabled','true');open.setAttribute('aria-expanded','true');
    result.replaceChildren();outcome.textContent='Laufbeleg wird gelesen …';panel.hidden=false;
    try{
      const answer=await read({receipt});
      if(!still())return;
      if(keys(answer,['status'])&&answer.status==='unavailable'){
        withdrawn=true;
        outcome.textContent='Laufbeleg nicht mehr verfügbar. Die Ursache bleibt offen; Zeitleiste neu öffnen.';
        return;
      }
      if(!keys(answer,['status','action'])||answer.status!=='verified'||
         typeof answer.action!=='string'||!Object.hasOwn(messages,answer.action))throw Error('receipt');
      // Deliberately render only local text for a closed action enum. Even
      // provider/server free text is not an output field of this view.
      result.append(el('p',messages[answer.action]));
      outcome.textContent='Beleg gelesen. Keine Gerätewirkung daraus abgeleitet.';
      retry=false;
      const focus=document.activeElement,root=container.getRootNode();
      if(focus===open||root.activeElement===open)title.focus({preventScroll:true});
    }catch{
      if(still()){
        retry=true;
        outcome.textContent='Kein eindeutig passender Laufbeleg verfügbar. Die Ursache bleibt offen.';
      }
    }finally{
      if(current()){
        busy=false;
        if(!withdrawn)open.removeAttribute('aria-disabled');
      }
    }
  });
  open.setAttribute('aria-controls',idRef);open.setAttribute('aria-expanded','false');
  const style=el('style','.ps-timeline-run-proof button{box-sizing:border-box;min-height:44px;max-width:100%;white-space:normal;overflow-wrap:anywhere}.ps-timeline-run-proof{overflow-wrap:anywhere}');
  container.className='ps-timeline-run-proof';
  panel.append(title,outcome,result,close);container.append(style,open,panel);
  return {element:container,dispose(){closed=true;sequence++;open.onclick=close.onclick=null;}};
}
