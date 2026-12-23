/** Testable read adapter. Dormant: host must resolve an already-authorized HA Ingress root. */
const app='0d79c5e8_pilotsuite';
const rootPattern=/^\/api\/hassio_ingress\/[A-Za-z0-9_-]{16,128}\/?$/;
const unavailable=()=>({status:'unavailable'});

export function createSavepointReader({currentActor,resolveAuthorizedRoot,fetchLocal}){
  return async()=>{
    const actor=currentActor();
    if(actor?.admin!==true||typeof actor.id!=='string'||!/^[a-f0-9]{32}$/.test(actor.id)||!actor.connection)return unavailable();
    const current=()=>{
      const next=currentActor();
      return next?.admin===true&&next.id===actor.id&&next.connection===actor.connection;
    };
    try{
      const info=await resolveAuthorizedRoot(app);
      if(!current()||info?.slug!==app||info.state!=='started'||
         typeof info.root!=='string'||!rootPattern.test(info.root))return unavailable();
      const path=info.root.replace(/\/$/,'')+'/api/v1/maintenance/savepoint-summary';
      const response=await fetchLocal(path,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',
        headers:{'X-PilotSuite-Expected-Actor':actor.id}});
      if(!current()||!response.ok||!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')??''))return unavailable();
      const value=await response.json();
      if(!current()||value?.status!=='available'||value.actor_bound!==true||
         Object.keys(value).some(key=>!['status','count','unreadable_count','latest_at','actor_bound'].includes(key))||!Number.isInteger(value.count)||
         !Number.isInteger(value.unreadable_count)||value.count<0||value.unreadable_count<0||
         value.count+value.unreadable_count>64||
         !(value.latest_at===null||(typeof value.latest_at==='string'&&value.latest_at.length<=64)))return unavailable();
      return {status:'available',count:value.count,unreadable_count:value.unreadable_count,latest_at:value.latest_at};
    }catch{return unavailable();}
  };
}
