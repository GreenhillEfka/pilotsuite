/*
 * Optional native Styx conversation layout (not wired to a live provider).
 * The host must supply an already authorized, text-only provider catalogue
 * and use the existing HA session. This component does not fetch or discover
 * providers, receive credentials, or collect household/zone context.
 */
let instance=0;
const key=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9_.-]{0,95}$/.test(value);
const agentKey=value=>typeof value==='string'&&/^conversation\.[a-z0-9_]{1,128}$/.test(value);
const label=value=>typeof value==='string'&&value.trim()&&value.length<=100;
function choices(config){
  if(config?.available!==true||typeof config.send!=='function'||!Array.isArray(config.providers))return new Map();
  const providers=new Map();
  for(const provider of config.providers.slice(0,20)){
    if(!key(provider?.id)||!label(provider.name)||!['local','external'].includes(provider.scope)||
       providers.has(provider.id)||!Array.isArray(provider.agents))continue;
    const agents=new Map();
    for(const agent of provider.agents.slice(0,20)){
      if(agentKey(agent?.id)&&label(agent.name)&&agent.textOnly===true&&!agents.has(agent.id))agents.set(agent.id,agent.name);
    }
    if(agents.size)providers.set(provider.id,{name:provider.name,scope:provider.scope,agents});
  }
  return providers;
}

export function createStyxConversationWorkspace({document,local,conversation,active=()=>true,standalone=false}){
  const providers=choices(conversation);
  // No Chat label, login, placeholder or request when the provider facet has
  // not been verified. Reuse the original read-only view exactly as given.
  if(!providers.size)return {element:local,dispose(){}};
  const e=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el;};
  const button=text=>{const el=e('button',text);el.type='button';return el;};
  const wrap=e('div'),stylesheet=e('style'),navigation=e('nav'),localMode=button(standalone?'Chat schließen':'Zonenauskunft'),chatMode=button('Chat');
  navigation.setAttribute('aria-label','Styx-Modus');
  navigation.className='ps-styx-modes';navigation.append(localMode,chatMode);
  stylesheet.textContent=`
    .ps-styx-modes,.ps-styx-chat-select{display:flex;flex-wrap:wrap;gap:.45rem}
    .ps-styx-modes{margin:0 0 .75rem}.ps-styx-modes button,.ps-styx-chat-form button{min-height:44px}
    .ps-styx-modes button[aria-pressed=true]{border:2px solid currentColor;font-weight:700}
    .ps-styx-chat-select>label{flex:1 1 11rem;min-width:0}
    .ps-styx-chat-form label{display:grid;gap:.25rem;min-width:0}
    .ps-styx-chat-form select,.ps-styx-chat-form textarea{box-sizing:border-box;width:100%;min-width:0;min-height:44px;
      padding:.45rem .6rem;font:inherit;font-size:max(16px,1em);color:var(--primary-text-color,#153135);
      border:1px solid var(--divider-color,#9baeb9);border-radius:var(--ps-radius-control,11px);background:var(--card-background-color,#fff)}
    .ps-styx-chat-form textarea{resize:vertical}.ps-styx-chat-form [role=status]{min-height:1.55em}
    .ps-styx-answer{white-space:pre-wrap;overflow-wrap:anywhere}
  `;
  const localPanel=e('section'),chat=e('section'),heading=e('h2','Styx · Chat'),
    about=e('p','Freier Textchat ohne Zugriff auf Zonen, Geräte oder Automationen.'),back=button(standalone?'Chat schließen':'Zur Zonenauskunft');
  chat.setAttribute('aria-label','Styx-Chat');heading.tabIndex=-1;
  localPanel.append(local);wrap.append(stylesheet,navigation,localPanel,chat);
  const form=e('form'),providerLabel=e('label','Anbieter'),provider=e('select'),
    agentLabel=e('label','Agent'),agent=e('select'),draftLabel=e('label','Deine Nachricht'),draft=e('textarea'),
    scope=e('p'),status=e('p'),answer=e('p'),send=button('Nachricht senden');
  const option=(value,text)=>{const item=e('option',text);item.value=value;return item;};
  provider.append(option('','Anbieter wählen'));
  for(const [id,row] of providers)provider.append(option(id,row.name+(row.scope==='local'?' · lokal':' · extern')));
  agent.append(option('','Agent wählen'));agent.disabled=true;
  draft.maxLength=4000;draft.rows=4;
  draft.placeholder='Nur den Text eingeben, den du teilen möchtest.';
  send.type='submit';send.disabled=true;
  form.className='ps-styx-chat-form';
  form.setAttribute('aria-label','Nachricht an ausgewählten Styx-Anbieter');
  scope.id='ps-styx-chat-scope-'+(++instance);
  draft.setAttribute('aria-describedby',scope.id);
  status.setAttribute('role','status');answer.className='ps-styx-answer';
  providerLabel.append(provider);agentLabel.append(agent);draftLabel.append(draft);
  const selection=e('div');selection.className='ps-styx-chat-select';selection.append(providerLabel,agentLabel);
  form.append(selection,scope,draftLabel,send,status,answer);
  chat.append(heading,about,back,form);
  let mode='local',busy=false,disposed=false,sequence=0,viewRevision=0;
  const usable=()=>!disposed&&wrap.isConnected&&active();
  const selected=()=>providers.get(provider.value);
  const permitted=()=>!!selected()?.agents.has(agent.value);
  const refresh=()=>{
    const row=selected();
    scope.textContent=!row?'Wähle Anbieter und Agent, um zu sehen, wohin dein Text gesendet wird.':
      (row.scope==='external'
        ?'Beim Senden verlässt ausschließlich der eingegebene Text dein Home-Assistant-System und geht an '+row.name+'.'
        :'Beim Senden geht ausschließlich der eingegebene Text an den lokalen Anbieter '+row.name+'.')+
      ' Keine Zonendaten und kein automatischer Anbieterwechsel.';
    provider.disabled=busy;agent.disabled=busy||!row;draft.disabled=busy;
    send.disabled=busy||!permitted()||!draft.value.trim();
  };
  const display=(next,focus=false)=>{
    if(next!==mode){
      viewRevision++;
      if(busy)status.textContent='';
    }
    mode=next;
    localPanel.hidden=mode!=='local';chat.hidden=mode!=='chat';
    localMode.hidden=standalone;
    localMode.setAttribute('aria-pressed',String(mode==='local'));chatMode.setAttribute('aria-pressed',String(mode==='chat'));
    if(focus)(mode==='chat'?heading:(standalone?chatMode:localMode)).focus({preventScroll:true});
  };
  localMode.onclick=back.onclick=()=>{if(usable())display('local',true);};
  chatMode.onclick=()=>{if(usable())display('chat',true);};
  provider.onchange=()=>{
    viewRevision++;
    agent.replaceChildren(option('','Agent wählen'));
    for(const [id,name] of selected()?.agents??[])agent.append(option(id,name));
    answer.textContent='';status.textContent='';refresh();
  };
  agent.onchange=()=>{viewRevision++;answer.textContent='';status.textContent='';refresh();};
  draft.oninput=refresh;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!usable()||mode!=='chat'||busy||!permitted())return;
    const text=draft.value.trim();
    if(!text||text.length>4000)return;
    const request=++sequence,revision=viewRevision,selection={provider:provider.value,agent:agent.value,text};
    const sameRequest=()=>usable()&&request===sequence;
    const mayShow=()=>sameRequest()&&mode==='chat'&&revision===viewRevision&&
      selection.provider===provider.value&&selection.agent===agent.value;
    busy=true;status.textContent='Nachricht wird gesendet …';answer.textContent='';refresh();
    try{
      const result=await conversation.send(selection);
      if(!mayShow())return;
      if(typeof result?.text!=='string'||!result.text.trim()||result.text.length>24000)throw Error();
      // Responses are untrusted presentation text, not markup or commands.
      answer.textContent=result.text;status.textContent='Antwort erhalten.';
      draft.value='';
    }catch{
      if(mayShow())status.textContent='Keine Antwort bestätigt. Dein Entwurf bleibt hier. Es wurde nichts automatisch erneut gesendet.';
    }finally{
      // A stale result cannot update either mode, but its original
      // request still owns the busy lock until it actually settles.
      if(sameRequest()){busy=false;refresh();}
    }
  };
  refresh();display('local');
  return {element:wrap,dispose(){
    disposed=true;sequence++;draft.value='';answer.textContent='';status.textContent='';provider.selectedIndex=0;
    agent.replaceChildren(option('','Agent wählen'));send.disabled=true;
  }};
}
