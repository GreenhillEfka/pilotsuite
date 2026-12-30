// Reuse the current member projection and the existing device history binding.
// Only a deliberate selection may request one series or open the HA original.
export function selectedMeasurement(zone,member,reply){
  const {zone_id,snapshot_id,revision}=zone.scope;
  const raw=zone.input;
  const row=raw.deviceContent.entity_metadata.find(x=>x.member_id===member);
  const reading=raw.scopeAliasInput.preparation.registry_member_links.find(x=>x.member_id===member)?.stock_member;
  const {start_us,end_us}=reply?.window??{};
  if(!row||row.domain!=='sensor'||reply?.status!=='history'||reply.entity_id!==row.entity_id||
     !reading?.unit||reply.unit!==reading.unit||!Array.isArray(reply.samples)||reply.samples.length>1500||
     !Number.isSafeInteger(start_us)||!Number.isSafeInteger(end_us)||end_us-start_us!==7200000000)
    throw new Error('history_unavailable');
  const module_id='Messverlauf',request_id='history:'+member;
  const context={scope:{zone_id,revision,snapshot_id,module_id},member_id:member,
    reference_id:null,source_id:'HA Recorder',time_basis:'unix_epoch_us',unit:reading.unit};
  const samples=reply.samples.map(({timestamp_us,status,value,unit},i)=>({
    context,sample_id:request_id+'-'+i,timestamp_us,status,value,unit}));
  const request={request_id,context,window:{start_us,end_us},carry_in:null,
    coverage:[{context,start_us,end_us,status:'unknown'}],samples};
  return {...raw,scopeAliasInput:{...raw.scopeAliasInput,module_ids:[...raw.scopeAliasInput.module_ids,module_id]},
    appRequests:{...raw.appRequests,historyRequests:[request],
      styxSelection:{scope:context.scope,historySelection:{member_id:member,request_id}}},
    deviceContent:{...raw.deviceContent,historyBindings:[{member_id:member,request_id}]}};
}

export async function readMeasurement(body, signal){
  const r=await fetch('./history',{method:'POST',credentials:'same-origin',mode:'same-origin',
    headers:{'X-PilotSuite-View':'zones','Content-Type':'application/json'},
    body:JSON.stringify(body),redirect:'error',cache:'no-store',signal});
  const data=await r.json();
  if(!r.ok||data.status!=='history')throw new Error(data.status||'history_unavailable');
  return data;
}

export function memberTools(root,zone,view,current,load){
  if(!view.layout_ref||!root.querySelectorAll)return;
  const doc=root.ownerDocument;
  const metadata=zone.input.deviceContent.entity_metadata;
  const rows=new Map(metadata.map(r=>[r.member_id,r]));
  const controls=new Map();
  for(const card of root.querySelectorAll('li.ps-device-inventory__member-row[data-member-id]')){
    const member_id=card.getAttribute('data-member-id'), row=rows.get(member_id);
    if(!row||controls.has(member_id))continue;
    const entity_id=row.entity_id;
    const fields=()=>({ref:view.layout_ref,zone_id:zone.scope.zone_id,label_id:zone.scope.tag,member_id,entity_id});
    const tools=doc.createElement('div'),form=doc.createElement('form'),submit=doc.createElement('button');
    tools.className='ps-tools';
    form.method='post';form.target='_blank';form.rel='noopener';form.action='./original';
    for(const [name,value] of Object.entries(fields())){
      const input=doc.createElement('input');input.type='hidden';input.name=name;input.value=value;
      form.append(input);
    }
    form.onsubmit=e=>{if(!current()||!card.isConnected)e.preventDefault();};
    submit.type='submit';submit.textContent='In Home Assistant öffnen';
    submit.setAttribute('aria-label',row.label+' · In Home Assistant öffnen (neuer Tab)');
    form.append(submit);tools.append(form);controls.set(member_id,submit);
    const reading=zone.input.scopeAliasInput.preparation.registry_member_links.find(x=>x.member_id===member_id)?.stock_member;
    if(row.domain==='sensor'&&reading?.unit){
      const b=doc.createElement('button'),note=doc.createElement('span');
      b.type='button';b.textContent='Verlauf · 2 Stunden';
      b.setAttribute('aria-label',row.label+' · Messverlauf der letzten zwei Stunden');
      note.setAttribute('role','status');
      b.onclick=async()=>{
        if(!current()||!card.isConnected||b.getAttribute('aria-busy')==='true')return;
        b.focus({preventScroll:true});
        b.setAttribute('aria-busy','true');note.textContent='Verlauf wird geladen …';
        try{
          await load(fields(),b);
        }catch{
          if(current()&&card.isConnected)note.textContent='Verlauf nicht bestätigt. Bitte aktualisiere die Ansicht.';
        }finally{
          if(current()&&card.isConnected)b.setAttribute('aria-busy','false');
        }
      };
      controls.set(member_id,b);tools.append(b,note);
    }
    const figure=card.querySelector('.ps-device-inventory__history');
    if(figure)card.insertBefore(tools,figure);else card.append(tools);
  }
  return controls;
}
