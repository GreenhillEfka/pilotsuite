/* Presentation only: all authority, freshness, and writes belong to the native host. */
export const visualCss = `
.ps-v-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.75rem}
.ps-v-tile{background:var(--card-background-color,#fff);color:var(--primary-text-color,#133237);
 border:1px solid var(--divider-color,#a9bbbd);border-radius:1rem;padding:1rem;min-width:0;overflow-wrap:anywhere}
.ps-v-tile h3,.ps-v-tile h4{margin:0 0 .4rem}.ps-v-tile p{margin:.4rem 0}
.ps-v-tile button{min-height:44px;margin-inline-end:.4rem;border:1px solid currentColor}
.ps-v-tile button:focus-visible,.ps-v-tile input:focus-visible{outline:3px solid var(--primary-color,#007568);outline-offset:3px}
.ps-v-tile input[type=range]{display:block;width:100%;margin:.6rem 0;accent-color:var(--primary-color,#007568)}
.ps-v-state{font-weight:700}.ps-v-data{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.3rem .6rem;margin:.5rem 0}
.ps-v-data dd{margin:0;text-align:end;font-weight:650}.ps-v-data dt{min-width:0}
`;
const kinds={temperature:['🌡','Temperatur'],humidity:['💧','Luftfeuchte'],illuminance:['☀','Helligkeit']};
const status={on:'Ein',off:'Aus',playing:'Wiedergabe',paused:'Pausiert',idle:'Bereit',
  unavailable:'Offline',unknown:'Unbekannt'};
function element(tag,text){
  const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;
}
function icon(symbol){
  const node=element('span',symbol+' ');node.setAttribute('aria-hidden','true');return node;
}
export function zoneSummary({name,presence,readings=[]}){
  const tile=element('article');tile.className='ps-v-tile';tile.append(element('h3',name));
  const live=element('p',presence==='on'?'Anwesend':presence==='off'?'Frei':'Anwesenheit unbekannt');
  live.className='ps-v-state';tile.append(live);
  const list=element('dl');list.className='ps-v-data';
  for(const row of readings){
    if(!kinds[row.kind]||!Number.isFinite(row.value)||typeof row.unit!=='string')continue;
    const [sign,label]=kinds[row.kind],dt=element('dt');
    dt.append(icon(sign),element('span',row.name||label));dt.title=label;
    const value=new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(row.value);
    list.append(dt,element('dd',value+' '+row.unit));
  }
  if(list.childElementCount)tile.append(list);
  else tile.append(element('p','Keine bestätigten Raumwerte.'));
  return tile;
}
export function deviceTile(row,{dispatch}={}){
  const tile=element('article');tile.className='ps-v-tile';
  tile.append(element('h4',row.name),element('p',status[row.state]||'Status nicht bestätigt'));
  const commands=[];
  const message=element('p','');message.setAttribute('role','status');
  const current=()=>tile.isConnected&&typeof dispatch==='function';
  async function send(action,value){
    if(!current()||commands.some(control=>control.disabled))return;
    commands.forEach(control=>{control.disabled=true});
    message.textContent='Auftrag wird geprüft …';
    try{
      const answer=await dispatch(action,value);
      if(tile.isConnected)message.textContent=answer?.status==='submitted'?'Auftrag übergeben. Wirkung noch nicht bestätigt.':'Auftrag nicht bestätigt.';
    }catch{if(tile.isConnected)message.textContent='Auftrag nicht bestätigt.'}
    finally{commands.forEach(control=>{control.disabled=false})}
  }
  // Reject inferred capability: the host must set explicit, currently approved manual operations.
  if(typeof dispatch==='function'&&row.manual?.confirmed===true&&['on','off'].includes(row.state)){
    for(const [action,label] of [['turn_on','Ein'],['turn_off','Aus']]){
      if(!row.manual.actions?.includes(action))continue;
      const button=element('button',label);button.type='button';
      button.setAttribute('aria-label',row.name+': '+label);
      button.setAttribute('aria-pressed',String((action==='turn_on')===(row.state==='on')));
      button.onclick=()=>send(action);commands.push(button);tile.append(button);
    }
    if(row.manual.actions?.includes('set_brightness')&&Number.isInteger(row.brightness)&&row.brightness>=1&&row.brightness<=100){
      const label=element('label','Helligkeit · '+row.brightness+' %');
      const slider=element('input');Object.assign(slider,{type:'range',min:1,max:100,step:1,value:row.brightness});
      slider.setAttribute('aria-label',row.name+': Helligkeit');
      // Deliberate commit only: no dispatch while dragging, rerendering or announcing.
      slider.addEventListener('change',()=>send('set_brightness',slider.valueAsNumber));
      label.append(slider);commands.push(slider);tile.append(label);
    }
  }
  if(!commands.length)tile.append(element('p',row.reason||'Bedienung nicht freigegeben.'));
  tile.append(message);
  return tile;
}
