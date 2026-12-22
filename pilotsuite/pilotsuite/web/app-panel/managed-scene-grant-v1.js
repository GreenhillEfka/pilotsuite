const ANCHOR=/^binary_sensor\.[a-z0-9_]{1,220}$/;
const RULE=/^automation\.[a-z0-9_]{1,220}$/;
const UID=/^pilotsuite_[a-f0-9]{32}$/;
const DEVICE=/^[a-f0-9]{32}$/;
const RECEIPT=/^[a-zA-Z0-9_-]{32}$/;

export function mountManagedSceneGrant(host,{anchor,rules,catalog,actor,deviceId,isCurrent,request}){
  if(!ANCHOR.test(anchor)||!actor||!isCurrent()||typeof request!=='function'||
    catalog?.schema!=='pilotsuite/managed-scene-catalog/1'||catalog.status!=='available'||
    catalog.authorized!==true||catalog.anchor!==anchor||catalog.actor!==actor||
    !Array.isArray(catalog.rows)||catalog.rows.length>128||!Array.isArray(rules)||rules.length>128)return null;
  const clean=(rows,key,pattern,check)=>{
    const seen=new Set(),out=[];
    for(const row of rows){
      const id=row?.[key],label=row?.name;
      if(typeof id!=='string'||!pattern.test(id)||seen.has(id)||typeof label!=='string'||
        !label.trim()||label.length>160||!check(row))continue;
      seen.add(id);out.push({id,label});
    }
    return out;
  };
  const eligible=clean(rules,'entity',RULE,()=>true),scenes=clean(catalog.rows,'uid',UID,row=>row.zone===anchor);
  if(!eligible.length||!scenes.length)return null;
  const doc=host.ownerDocument,make=(tag,text='')=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const section=make('section'),status=make('p'),controls=make('div'),confirmation=make('div');
  status.setAttribute('role','status');
  section.append(make('h3','Szene für eine Automation freigeben'),
    make('p','Wähle die vorhandene Regel und ihren genauen Schritt. Hier wird keine Szene gestartet.'));
  const choose=(title,rows)=>{
    const label=make('label',title),select=make('select'),none=make('option','Bitte auswählen');
    none.value='';select.append(none);
    for(const row of rows){const option=make('option',row.label);option.value=row.id;select.append(option);}
    label.append(select);section.append(label);return select;
  };
  const rule=choose('Automation',eligible),scene=choose('Verwaltete Szene',scenes);
  const number=make('input'),label=make('label','Schrittnummer in der Automation (ab 1)');
  number.type='number';number.min='1';number.max='128';number.step='1';
  label.append(number);section.append(label,controls,confirmation,status);
  const snippet=make('details'),yaml=make('pre');
  snippet.append(make('summary','Geräteaktion für den HA-Editor anzeigen'),
    make('p','Den Ausschnitt als eigenen Aktionsschritt in Home Assistant einfügen. Er wird hier weder gespeichert noch ausgeführt.'),yaml);
  snippet.hidden=true;
  if(typeof deviceId==='string'&&DEVICE.test(deviceId))section.append(snippet);
  const showSnippet=()=>{
    if(!snippet.isConnected||!scenes.some(row=>row.id===scene.value)){
      snippet.hidden=true;snippet.open=false;yaml.textContent='';return;
    }
    snippet.hidden=false;
    yaml.textContent=['- domain: pilotsuite_single_action','  type: activate_enrolled_managed_scene',
      '  device_id: '+deviceId,'  scene_uid: '+scene.value].join('\n');
  };
  const button=(label,fn,parent=controls)=>{
    const item=make('button',label);item.type='button';item.onclick=fn;parent.append(item);return item;
  };
  let epoch=0,busy=false;
  const live=()=>section.isConnected&&isCurrent();
  const selection=()=>{
    const n=number.valueAsNumber;
    if(!eligible.some(row=>row.id===rule.value)||!scenes.some(row=>row.id===scene.value)||
      !Number.isInteger(n)||n<1||n>128)return null;
    return {anchor,automation:rule.value,scene_uid:scene.value,step:n-1};
  };
  function reset(){
    epoch++;busy=false;confirmation.replaceChildren();status.textContent='';showSnippet();sync();
  }
  for(const field of [rule,scene,number])field.addEventListener('input',reset);
  async function send(operation,scope,extra={}){
    if(!live()||busy||JSON.stringify(scope)!==JSON.stringify(selection()))return null;
    const generation=++epoch;
    busy=true;sync();
    try{
      const payload=await request({operation,...scope,...extra});
      return live()&&generation===epoch?payload:null;
    }catch{
      if(live()&&generation===epoch)status.textContent='Freigabe konnte nicht bestätigt werden.';
      return null;
    }finally{
      if(live()&&generation===epoch){busy=false;sync();}
    }
  }
  const exact=(result,scope)=>result?.anchor===scope.anchor&&result.automation===scope.automation&&
    result.scene_uid===scope.scene_uid&&result.step===scope.step;
  const inspect=button('Freigabe prüfen',async()=>{
    const scope=selection();if(!scope)return;
    const response=await send('status',scope);
    if(!response)return;
    status.textContent=exact(response,scope)&&response.status==='enrolled'?'Freigabe gespeichert.':
      response.status==='stale'?'Freigabe ist veraltet. Bitte zuerst widerrufen.':'Keine gültige Freigabe bestätigt.';
  });
  const preview=button('Freigabe vorbereiten',async()=>{
    const scope=selection();if(!scope)return;
    confirmation.replaceChildren();
    const response=await send('preview',scope);
    if(!response)return;
    if(!exact(response,scope)||response.status!=='preview'||!RECEIPT.test(response.proof)){
      status.textContent='Regelschritt und Szene stimmen nicht eindeutig überein.';return;
    }
    status.textContent='Freigabe vorbereitet. Noch nichts gespeichert oder geschaltet.';
    button('Freigabe speichern',async()=>{
      confirmation.replaceChildren();
      const saved=await send('confirm',scope,{proof:response.proof,confirmed:true});
      if(!saved)return;
      status.textContent=exact(saved,scope)&&saved.status==='enrolled'?'Freigabe gespeichert. Kein Start ausgelöst.':
        'Speicherung wurde nicht bestätigt. Freigabe erneut prüfen.';
    },confirmation);
  });
  const revoke=button('Widerruf vorbereiten',()=>{
    const scope=selection();if(!scope||!live()||busy)return;
    confirmation.replaceChildren();
    button('Freigabe widerrufen',async()=>{
      confirmation.replaceChildren();
      const result=await send('revoke',scope,{confirmed:true});
      if(result)status.textContent=result.status==='revoked'?'Freigabe widerrufen.':'Widerruf wurde nicht bestätigt.';
    },confirmation);
  });
  function sync(){
    for(const item of [inspect,preview,revoke])item.disabled=busy||!selection();
  }
  host.append(section);sync();
  return section;
}
