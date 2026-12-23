/* Private UI prototype. No Home Assistant or provider transport is connected. */
let nextId=0;
const label=value=>typeof value==='string'&&!!value.trim()&&value.length<=100;
const usableCatalogue=result=>result?.available===true&&
  typeof result.catalogue==='string'&&/^[A-Za-z0-9_-]{32}$/.test(result.catalogue)&&
  Array.isArray(result.providers)&&result.providers.slice(0,20).some(p=>
    typeof p?.id==='string'&&/^[a-z0-9][a-z0-9_.-]{0,95}$/.test(p.id)&&
    label(p.name)&&['local','external'].includes(p.scope)&&Array.isArray(p.agents)&&
    p.agents.slice(0,20).some(a=>a?.textOnly===true&&label(a.name)&&
      typeof a.id==='string'&&/^conversation\.[a-z0-9_]{1,128}$/.test(a.id)));

export function createStyxProviderDisclosure({document,enabled,check,onAvailable,onWithdraw=()=>{},active=()=>true}){
  if(enabled!==true||typeof check!=='function'||typeof onAvailable!=='function')return null;
  const make=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const id='ps-styx-provider-'+(++nextId);
  const section=make('section'),title=make('h2','Optionaler Textchat'),hint=make('p',
    'Die Prüfung liest nur die Freigaben in Home Assistant. Sie sendet keine Nachricht an einen Anbieter.');
  const button=make('button','Verfügbare Textanbieter prüfen'),status=make('p');
  title.id=id;hint.id=id+'-help';
  section.setAttribute('aria-labelledby',id);
  button.type='button';button.setAttribute('aria-describedby',hint.id);
  button.className='ps-styx-provider-check';
  const style=make('style','.ps-styx-provider-check{box-sizing:border-box;max-width:100%;min-height:44px;white-space:normal;overflow-wrap:anywhere;text-align:start}.ps-styx-provider-check[aria-disabled=true]{opacity:.75}');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
  section.append(style,title,hint,button,status);
  let busy=false,disposed=false,sequence=0;
  const current=()=>!disposed&&section.isConnected&&active();
  button.onclick=async()=>{
    if(!current()||busy)return;
    const request=++sequence,still=()=>request===sequence&&current();
    busy=true;button.setAttribute('aria-disabled','true');
    status.textContent='Verfügbare Textanbieter werden geprüft …';
    try{
      onWithdraw(); // Any prior catalogue no longer represents this check.
      const result=await check();
      if(!still())return;
      if(result?.available===false){
        status.textContent='Zurzeit ist kein freigegebener Textanbieter bestätigt. Die Zonenauskunft bleibt verfügbar.';
      }else if(usableCatalogue(result)){
        onAvailable(result);
        if(still())status.textContent='Textanbieter verfügbar. Öffne Chat, um Anbieter und Agent zu wählen.';
      }else throw Error('catalogue');
    }catch{
      if(still())status.textContent='Textanbieter konnten nicht geprüft werden. Die Zonenauskunft bleibt verfügbar.';
    }finally{
      if(!disposed&&request===sequence){
        busy=false;button.removeAttribute('aria-disabled');button.textContent='Textanbieter erneut prüfen';
      }
    }
  };
  return {element:section,withdraw(message){
    if(disposed)return;sequence++;busy=false;onWithdraw();
    button.removeAttribute('aria-disabled');button.textContent='Textanbieter erneut prüfen';
    status.textContent=message;
  },dispose(){disposed=true;sequence++;button.onclick=null;}};
}
