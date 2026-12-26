/** Standalone Companion save status. No activation/commands, polling or retry. */
const TOKEN=/^[a-zA-Z0-9_-]{32}$/;
const UID=/^pilotsuite_[a-f0-9]{32}$/;
const NATIVE_SCENE=/^scene\.[a-z0-9_]{1,248}$/;
const MSG={
  ready:'Übernimm den geprüften Entwurf als Szene. Speichern schaltet nichts.',
  submitting:'Szene wird gespeichert …',
  stored_registration_pending:'Gespeichert. Home Assistant hat die Szene noch nicht als verfügbar bestätigt.',
  storage_unconfirmed:'Speichern nicht bestätigt. Bitte Status prüfen, nicht erneut speichern.',
  refresh_required:'Vorschau nicht mehr gültig. Bitte neu prüfen.',
  available:'Szene in Home Assistant verfügbar.',
  checking:'Verfügbarkeit wird geprüft …',
};

export function mountManagedSceneSaveStatus(host,{submit,read}={}){
  const doc=host.ownerDocument;
  const root=doc.createElement('section');
  root.className='ps-managed-scene-save-status';
  const notice=doc.createElement('p');notice.setAttribute('role','status');
  root.append(notice);host.append(root);
  let current=null, closed=false;
  const spent=new Set();
  const valid=job=>!closed&&current===job;
  const button=(label,action)=>{
    const el=doc.createElement('button');el.type='button';el.textContent=label;el.onclick=action;return el;
  };

  function render(){
    root.replaceChildren(notice);
    if(!current){notice.textContent='Kein geprüfter Szenenentwurf.';return;}
    const job=current;
    notice.textContent=MSG[job.status];
    if(job.status==='ready'&&typeof submit==='function')
      root.append(button('Szene speichern',()=>void save(job)));
    if(['stored_registration_pending','storage_unconfirmed'].includes(job.status)&&typeof read==='function')
      root.append(button('Status prüfen',()=>void check(job)));
  }

  async function save(job){
    if(!valid(job)||job.status!=='ready'||spent.has(job.receipt))return;
    if(spent.size>=128){job.status='refresh_required';render();return;}
    spent.add(job.receipt);
    job.status='submitting';
    render();
    let result=null;
    try{result=await submit({anchor:job.anchor,receipt:job.receipt,confirmed:true});}
    catch{}
    if(!valid(job))return;
    if(result?.status==='stored_registration_pending'&&UID.test(result.sceneUid??'')){
      job.uid=result.sceneUid;job.status='stored_registration_pending';
    }else if(['refresh_required','unavailable'].includes(result?.status)){
      job.status='refresh_required';
    }else{
      if(result?.status==='storage_unconfirmed'&&UID.test(result.sceneUid??''))job.uid=result.sceneUid;
      job.status='storage_unconfirmed';
    }
    render();
  }

  async function check(job){
    if(!valid(job)||!['stored_registration_pending','storage_unconfirmed'].includes(job.status))return;
    const fallback=job.status;
    job.status='checking';render();
    let result=null;
    try{result=await read({anchor:job.anchor,receipt:job.receipt,sceneUid:job.uid});}
    catch{}
    if(!valid(job))return;
    const same=result?.anchor===job.anchor&&result?.receipt===job.receipt&&
      UID.test(result?.sceneUid??'')&&(!job.uid||result.sceneUid===job.uid);
    if(same&&result.status==='available'&&NATIVE_SCENE.test(result.entity??'')){
      job.uid=result.sceneUid;job.status='available';
    }else if(same&&result.status==='stored_registration_pending'){
      job.uid=result.sceneUid;job.status='stored_registration_pending';
    }else job.status=fallback;
    render();
  }

  render();
  return {
    /** Supply a server-issued, fixed-selection receipt, not a local token. */
    open({anchor,receipt}={}){
      if(closed)return;
      if(current?.anchor===anchor&&current?.receipt===receipt)return;
      current=typeof anchor==='string'&&anchor&&typeof receipt==='string'&&TOKEN.test(receipt)?
        {anchor,receipt,uid:null,status:spent.has(receipt)?'storage_unconfirmed':'ready'}:null;
      render();
    },
    // A deliberate new snapshot may replace a draft or finalized result,
    // never an in-flight or uncertain/still-unregistered storage receipt.
    canReplace(){return !closed&&(!current||['ready','refresh_required','available'].includes(current.status));},
    close(){if(!closed){current=null;render();}},
    destroy(){closed=true;current=null;spent.clear();root.remove();},
  };
}
