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

// BEGIN SHARED STYX LOCAL MOUNT
function mountStyxLocalWorkspace(parent,{document=parent?.ownerDocument,draft='',focus=false,isCurrent,exampleAnchor=null,allowSettings=false,legacy=null,typed=null,presetLabel=null}={}){
    const local=document.createElement('section'),outcome=document.createElement('div');
    local.setAttribute('aria-label','Lokale Zonenauskunft');
    outcome.setAttribute('aria-live','polite');
    const typedMode=typed!==null,own=(row,key)=>{try{
      const d=row&&typeof row==='object'&&Object.getOwnPropertyDescriptor(row,key);
      return d?.enumerable===true&&Object.hasOwn(d,'value')?d.value:undefined;
    }catch{return undefined;}};
    const anchor=typedMode?own(typed,'anchor'):null,zoneName=typedMode?own(typed,'name'):null,read=typedMode?own(typed,'read'):null;
    const validTyped=typedMode&&typeof anchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(anchor)&&
      typeof zoneName==='string'&&zoneName.trim()&&zoneName.length<=128&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(zoneName)&&typeof read==='function';
    let typedIntent=null,typedFlight=null,typedResult=null,retired=false,mountRoot=null;
    const current=()=>{
      if(!typedMode)return local.isConnected&&isCurrent();
      try{
        if(!retired&&validTyped&&typeof isCurrent==='function'&&isCurrent()===true&&document.hidden!==true&&parent.isConnected===true&&
          local.isConnected===true&&local.ownerDocument===document&&local.parentNode===parent&&local.getRootNode()===mountRoot&&
          form.parentNode===local&&outcome.parentNode===local&&examples.parentNode===form&&input.parentNode===form&&submit.parentNode===form&&
          !parent.hidden&&!local.hidden&&!examples.hidden&&!input.hidden&&!submit.hidden)return true;
      }catch{}
      retired=true;typedIntent=null;typedFlight=null;typedResult=null;return false;
    };
    const form=document.createElement('form'),label=document.createElement('label'),input=document.createElement('input');
    const submit=document.createElement('button'),hint=document.createElement('p'),examples=document.createElement('div');
    label.textContent='Frage zur Zone';label.htmlFor='ps-native-question';
    input.id=label.htmlFor;input.type='text';input.required=true;input.maxLength=2500;input.value=draft;input.style.fontSize='max(16px,1em)';
    hint.id='ps-native-question-hint';
    hint.textContent='Verwende den vollständigen Namen des Home-Assistant-Bereichs. Die lokale Auskunft prüft Präsenzsignale, eindeutig zugeordnete aktuelle Messwerte (Temperatur, Luftfeuchtigkeit, Lux, Raumausleuchtung) und vorhandene Gerätefunktionen oder gemeldete Ein-/Aus-Zustände eindeutig zugeordneter Geräte. Die Beispiele setzen nur Text ein. Freier Chat und Anbietereinstellungen sind nicht Teil dieser Auskunft.';
    if(typedMode)hint.textContent='Wähle für die ausgewählte Habitus-Zone Präsenzsignal, Temperatur, Luftfeuchtigkeit oder Lux und prüfe die Auskunft. Geänderte Texte erfordern eine erneute Vorlagenauswahl. Kein Modell, keine Schaltung.';
    input.setAttribute('aria-describedby',hint.id);
    submit.type='submit';submit.textContent='Auskunft prüfen';
    examples.setAttribute('role','group');examples.setAttribute('aria-label','Beispielfragen einsetzen');
    const presenceTemplate='Ist die Präsenz in [Bereich] aktiv?';
    const exampleQuestions=[
      ['Präsenzsignal',presenceTemplate],
      ['Lichtfunktionen','Was kann das Licht in [Bereich]?'],
      ['Lichtzustand','Ist das Licht in [Bereich] an?'],
      ['Temperatur','Wie ist die Temperatur in [Bereich]?'],
      ['Luftfeuchtigkeit','Wie ist die Luftfeuchtigkeit in [Bereich]?'],
      ['Lux','Wie hoch ist der Lux-Messwert in [Bereich]?'],
      ['Raumausleuchtung','Wie ist die Raumausleuchtung in [Bereich]?'],
    ];
    const typedKinds=new Map([['Präsenzsignal','presence'],['Temperatur','temperature'],['Luftfeuchtigkeit','humidity'],['Lux','illuminance']]);
    for(const [caption,question] of exampleQuestions){
      if(typedMode&&!typedKinds.has(caption))continue;
      const example=document.createElement('button');example.type='button';example.textContent=caption;
      if(typedMode&&!validTyped)example.disabled=true;
      example.onclick=event=>{
        if(!current())return;
        if(typedMode){
          if(event?.isTrusted!==true||event.currentTarget!==example||example.parentNode!==examples||!example.isConnected||example.hidden||example.disabled||form.hidden||reading)return;
          // Only a new deliberate preset formats the current display label.
          const display=typeof presetLabel==='function'?presetLabel():zoneName;
          if(typeof display!=='string'||!display.trim()||display.length>320||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(display))return;
          const filled=question.replace('[Bereich]',()=> '„'+display+'“');
          typedIntent={kind:typedKinds.get(caption),question:filled,preset:example};
          input.value=filled;input.setCustomValidity('');input.focus();
          input.setSelectionRange(filled.length,filled.length);return;
        }
        input.value=question;input.setCustomValidity('');input.focus();
        const start=question.indexOf('[Bereich]');input.setSelectionRange(start,start+'[Bereich]'.length);
      };
      examples.append(example);
    }
    input.oninput=()=>{if(typedMode)typedIntent=null;input.setCustomValidity('');};
    if(typedMode&&!validTyped)submit.disabled=true;
    form.append(label,input,hint,examples,submit);
    const action=(caption,run)=>{
      const button=document.createElement('button');button.type='button';button.textContent=caption;
      const result=typedResult;
      button.onclick=event=>{
        if(!current())return;
        if(typedMode&&(!result||result!==typedResult||outcome.children[0]!==result||button.parentNode!==outcome))return;
        run(event,button);
      };outcome.append(button);
    };
    const edit=(value,preset=null)=>{
      if(typedMode){typedIntent=null;typedResult=null;}
      outcome.replaceChildren();form.hidden=false;input.value=value;
      input.setCustomValidity('');if(preset)preset.focus();else input.focus({preventScroll:true});
    };
    let reading=false;
    const typedReply=(value,kind)=>{
      if(!value||typeof value!=='object'||Array.isArray(value)||Reflect.ownKeys(value).length!==3)return null;
      const code=own(value,'code'),answer=own(value,'answer'),choices=own(value,'choices');
      return (['measurement_unavailable','ambiguous','unknown','read_denied','type'].includes(code)||code===(kind==='presence'?'presence':'measurement'))&&
        typeof answer==='string'&&answer.length<=4096&&answer.endsWith(' Kein Geräteauftrag.')&&
        Array.isArray(choices)&&choices.length===0&&Reflect.ownKeys(choices).length===1?{code,answer,choices:[]}:null;
    };
    const inquire=async(question,selection,intent=null,event=null)=>{
      if(!current()||reading)return;
      if(typedMode&&!intent)return;
      reading=true;
      if(typedMode)typedFlight=intent;else form.hidden=true;
      const message=document.createElement('p');message.textContent='Aktuelle Zuordnung wird geprüft …';
      if(typedMode)typedResult=message;
      outcome.replaceChildren(message);
      // Only this exact synchronous typed flight loses its witness on
      // an observed withdrawal. Restoring a control cannot revive it;
      // a later deliberate preset and submit may mint a fresh flight.
      let flightInvalid=false;
      const inFlight=()=>{
        if(flightInvalid)return false;
        try{
          if(current()&&typedFlight===intent&&reading&&!form.hidden&&!submit.disabled&&intent?.preset.parentNode===examples&&
             intent.preset.isConnected&&!intent.preset.hidden&&!intent.preset.disabled)return true;
        }catch{}
        flightInvalid=true;return false;
      };
      try{
        // Direct mode is a synchronous selected local read in the exact
        // trusted form submit turn. No free prompt, native dialog or provider
        // callback is passed. The owner separately checks current actor/lease.
        let result;
        if(typedMode){
          if(!inFlight()||event?.isTrusted!==true||event.currentTarget!==form||event.target!==form||event.submitter!==submit)return;
          result=typedReply(read(Object.freeze({anchor,kind:intent.kind}),
            Object.freeze({preset:intent.preset,submitter:submit,event,isCurrent:inFlight})),intent.kind);
          if(!inFlight())return;
          if(!result)throw Error('typed dialog');
        }else result=await legacy.dialog(question,selection);
        if(!current())return;
        if(typeof result?.answer!=='string'||!Array.isArray(result.choices))throw Error('dialog');
        message.textContent=result.answer;message.dataset.verdict=result.code;
        for(const row of result.choices)action(row.name,()=>void inquire(question,row.selection));
        if(typedMode&&(result.code==='measurement'||result.code==='presence')){
          const {preset,kind}=intent;
          action('Messwert neu wählen',(click,button)=>{
            if(click?.isTrusted!==true||click.currentTarget!==button||button.parentNode!==outcome||!button.isConnected||
               button.hidden||button.disabled||outcome.hidden||!form.hidden||preset.parentNode!==examples||
               !preset.isConnected||preset.hidden||preset.disabled||typedKinds.get(preset.textContent)!==kind)return;
            edit('',preset);
          });
        }else action('Frage bearbeiten',()=>edit(question));
        action('Neue Frage',()=>edit(''));
        if(!typedMode&&allowSettings&&legacy.settingsAnchor())action('Einstellungen der zuletzt geöffneten Zone',()=>legacy.openSettings());
        if(typedMode)form.hidden=true;
      }catch{
        if(typedMode&&!inFlight())return;
        if(!current())return;
        if(typedMode)form.hidden=true;
        message.textContent='Auskunft derzeit nicht verfügbar. Es wurde nichts erneut angefragt.';
        action('Frage bearbeiten',()=>edit(question));
      }finally{if(typedMode&&typedFlight===intent)typedFlight=null;reading=false;}
    };
    form.onsubmit=event=>{
      const prevented=typedMode&&event.defaultPrevented;
      event.preventDefault();
      const question=input.value.trim();
      if(!current()||!question||question.length>2500)return;
      if(typedMode){
        if(prevented||event.isTrusted!==true||event.currentTarget!==form||event.target!==form||event.submitter!==submit||submit.disabled||form.hidden||reading)return;
        const intent=typedIntent;
        if(!intent||intent.question!==input.value||intent.preset.parentNode!==examples||!intent.preset.isConnected||intent.preset.hidden||intent.preset.disabled){
          typedIntent=null;input.setCustomValidity('Wähle den gewünschten Messwert erneut mit einer Vorlage.');input.reportValidity();return;
        }
        typedIntent=null;void inquire(question,null,intent,event);return;
      }
      if(question.includes('[Bereich]')){
        input.setCustomValidity('Ersetze [Bereich] durch den Namen deines Home-Assistant-Bereichs.');
        input.reportValidity();return;
      }
      void inquire(question);
    };
    local.append(form,outcome);parent.append(local);
    if(typedMode)mountRoot=local.getRootNode();
    const exampleCurrent=()=>current()&&legacy.exampleCurrent();
    if(!typedMode&&typeof exampleAnchor==='string'&&/^binary_sensor\.[a-z0-9_]{1,128}$/.test(exampleAnchor)){
      void legacy.example(exampleAnchor).then(data=>{
        const example=data?.styx_presence_example;
        if(!exampleCurrent()||typeof example?.area!=='string'||!example.area||example.area.length>120||
           example.draft!=='„'+example.area+'“: Ist das Präsenzsignal aktiv?')return;
        const use=document.createElement('button');
        use.type='button';use.textContent='Aktuelle Zone einsetzen';
        use.setAttribute('aria-label','Aktuelle Zone einsetzen: '+example.area);
        use.onclick=()=>{
          if(!exampleCurrent()||form.hidden)return;
          // Preserve the explicitly selected preset intent. The same
          // authorized room receipt only fills text; submit rechecks it.
          const selected=exampleQuestions.find(([,question])=>question===input.value)?.[1];
          if(selected&&selected!==presenceTemplate){
            if(example.area.includes('[Bereich]'))return;
            input.value=selected.replace('[Bereich]',()=> '„'+example.area+'“');
          }else input.value=example.draft;
          input.setCustomValidity('');
          input.focus({preventScroll:true});
          input.setSelectionRange(input.value.length,input.value.length);
        };
        examples.append(use);
      }).catch(()=>{});
    }
    if(focus)input.focus({preventScroll:true});
    return {setDraft(value){if(!current()||reading||typeof value!=='string'||value.length>2500)return false;edit(value);return true;},
      dispose(){if(typedMode){retired=true;typedIntent=null;typedFlight=null;typedResult=null;}local.remove();input.value='';outcome.replaceChildren();}};
}
// END SHARED STYX LOCAL MOUNT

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

// The sole exported workspace factory also exposes the same local-only mount.
Object.defineProperty(createStyxConversationWorkspace,'mountLocal',{value:mountStyxLocalWorkspace});
