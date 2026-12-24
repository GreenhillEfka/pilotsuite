const binary=/^(?:input_boolean|binary_sensor)\.[a-z0-9_]{1,128}$/;
const light=/^light\.[a-z0-9_]{1,128}$/;
function blocks(result){
  if(result?.status!=='preview'||result.apply_supported!==false)return null;
  const d=result.definition;
  if(!Array.isArray(d?.triggers)||d.triggers.length!==1||!Array.isArray(d.conditions)||d.conditions.length>8||
     !Array.isArray(d.actions)||d.actions.length!==1)return null;
  const [trigger]=d.triggers,[action]=d.actions,targets=action?.target?.entity_id;
  if(trigger?.trigger!=='state'||typeof trigger.entity_id!=='string'||!binary.test(trigger.entity_id)||
     trigger.from!=='off'||trigger.to!=='on'||action?.action!=='light.turn_on'||
     !Array.isArray(targets)||targets.length<2||targets.length>16||
     targets.some(id=>typeof id!=='string'||!light.test(id))||new Set(targets).size!==targets.length||
     d.conditions.some(row=>row?.condition!=='state'||typeof row.entity_id!=='string'||
       !binary.test(row.entity_id)||!['on','off'].includes(row.state)))return null;
  return {trigger,conditions:d.conditions,targets};
}

export function scopedHabitusDraft(cap,{anchor,actor,members,sensors}){
  if(typeof actor!=='string'||!actor||cap?.schema!=='pilotsuite/habitus-preview/1'||
     cap.anchor!==anchor||cap.actor!==actor||cap.authorized!==true||typeof cap.revision!=='string'||
     !/^[a-zA-Z0-9_-]{1,128}$/.test(cap.revision))return null;
  const valid=blocks(cap.preview);
  if(!valid)return null;
  const assigned=new Set((Array.isArray(members)?members:[]).map(row=>row?.entity));
  const readable=new Set([anchor,...assigned,...(Array.isArray(sensors)?sensors:[]).map(row=>row?.entity)]);
  if(!readable.has(valid.trigger.entity_id)||
     valid.conditions.some(row=>!readable.has(row.entity_id))||valid.targets.some(id=>!assigned.has(id)))return null;
  return {revision:cap.revision,preview:cap.preview};
}

function buildYaml(data,targets){
  const guardLines=data.conditions.map(row=>'  - condition: state\n    entity_id: '+row.entity_id+'\n    state: "'+row.state+'"');
  return ['alias: Habitus - Licht bei Anwesenheit','triggers:','  - trigger: state',
    '    entity_id: '+data.trigger.entity_id,'    from: "off"','    to: "on"',
    ...(guardLines.length?['conditions:',...guardLines]:['conditions: []']),
    'actions:','  - action: light.turn_on','    target:','      entity_id:',
    ...targets.map(entity=>'        - '+entity),'mode: single',''].join('\n');
}

export function mountHabitusNativePreview(host,{getCurrentZone,readPreview,labelFor=entity=>entity,recheckDraft=null}){
  const document=host.ownerDocument;
  let revision=0;
  const elem=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
  const section=elem('section','');section.setAttribute('aria-label','Habitus-Regelvorschlag');
  const status=elem('p','');status.setAttribute('role','status');
  const content=elem('div','');section.append(elem('h3','Habitus-Regelvorschlag'),status,content);host.append(section);
  function clear(){status.textContent='';for(const field of content.querySelectorAll('textarea'))field.value='';content.replaceChildren();section.hidden=true;}
  function invalidate(){revision++;clear();}
  invalidate();
  return {invalidate, async show(zone,suggestion){
    const request=++revision;
    const current=()=>request===revision&&section.isConnected&&getCurrentZone()===zone;
    clear();
    if(!current())return false;
    section.hidden=false;
    status.textContent='Vorschlag wird geprüft …';
    let data;
    try{data=blocks(await readPreview({zone,suggestion}));}catch{data=null;}
    if(!current()){
      if(request===revision)invalidate();
      return false;
    }
    if(!data){status.textContent='Für diesen Vorschlag ist keine geprüfte Vorschau verfügbar.';return false;}
    const name=entity=>{const label=labelFor(entity);return typeof label==='string'&&label.trim()?label:entity;};
    const guards=elem('ul',''),targets=elem('ul','');
    for(const row of data.conditions)guards.append(elem('li',name(row.entity_id)+' · '+(row.state==='on'?'Ein':'Aus')));
    for(const entity of data.targets)targets.append(elem('li',name(entity)));
    content.append(elem('h4','Auslöser'),elem('p',name(data.trigger.entity_id)+' · Aus → Ein'),
      elem('h4','Bedingungen'),data.conditions.length?guards:elem('p','Keine zusätzlichen Bedingungen'),
      elem('h4','Lichter einschalten'),targets);
    if(typeof recheckDraft==='function'){
      const form=elem('fieldset',''),legend=elem('legend','Ziele für den YAML-Entwurf');
      const explain=elem('p','Mindestens zwei bereits belegte Leuchten auswählen. Nichts wird gespeichert oder aktiviert.');
      const prepare=elem('button','Geprüften YAML-Entwurf vorbereiten');prepare.type='button';
      const result=elem('label','Ungespeicherter YAML-Entwurf');
      const yaml=elem('textarea','');yaml.readOnly=true;yaml.rows=12;result.append(yaml);result.hidden=true;
      const feedback=elem('p','');feedback.setAttribute('role','status');
      const inputs=new Map();
      form.append(legend,explain);
      for(const id of data.targets){
        const label=elem('label',''),input=elem('input','');input.type='checkbox';input.checked=true;
        label.append(input,' '+name(id));form.append(elem('div',''));form.lastChild.append(label);
        inputs.set(id,input);
      }
      const selected=()=>[...inputs].filter(([,input])=>input.checked).map(([id])=>id);
      let version=0;
      form.addEventListener('change',()=>{
        version++;yaml.value='';result.hidden=true;prepare.disabled=selected().length<2;feedback.textContent='';
      });
      prepare.onclick=async()=>{
        if(!current()||prepare.disabled)return;
        const editing=version,picked=selected();
        prepare.disabled=true;feedback.textContent='Beleg und Zuordnung werden neu gelesen …';
        yaml.value='';result.hidden=true;
        try{
          const latest=blocks(await recheckDraft({zone,suggestion}));
          if(!current()||editing!==version)return;
          if(!latest||JSON.stringify(latest)!==JSON.stringify(data)||
             picked.some(id=>!latest.targets.includes(id))){
            feedback.textContent='Beleg oder Zonenzuordnung hat sich geändert. Kein YAML-Entwurf vorbereitet.';return;
          }
          yaml.value=buildYaml(latest,picked);result.hidden=false;yaml.focus();
          feedback.textContent='YAML zum Kopieren vorbereitet. Keine Automation gespeichert oder aktiviert.';
        }catch{
          if(current()&&editing===version)feedback.textContent='Entwurf nicht bestätigt. Nichts geändert.';
        }finally{if(current())prepare.disabled=selected().length<2;}
      };
      content.append(form,prepare,feedback,result);
    }
    status.textContent='Ungespeichert · reine Vorschau';return true;
  }};
}
