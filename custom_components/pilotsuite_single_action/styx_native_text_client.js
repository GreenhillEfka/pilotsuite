/* Existing authenticated Home Assistant session; never a direct provider request. */
const catalogueKey=/^[A-Za-z0-9_-]{32}$/;
const agentKey=/^conversation\.[a-z0-9_]{1,128}$/;
const providers=new Set(['ollama','openai_conversation']);

export function createStyxNativeTextClient({hass,isCurrent}){
  if(hass?.user?.is_admin!==true||typeof hass.callWS!=='function'||typeof isCurrent!=='function')return null;
  const ws=hass.callWS.bind(hass);
  let epoch=0,token=null,choices=new Set(),pending=false,disposed=false;
  const active=()=>!disposed&&isCurrent();
  const revoke=()=>{epoch++;token=null;choices.clear();};
  return {
    async check(){
      if(!active()||pending)throw Error('Styx unavailable');
      revoke();
      const request=epoch;
      pending=true;
      try{
        const reply=await ws({type:'pilotsuite_single_action/styx_text_catalogue'});
        if(!active()||request!==epoch)throw Error('Styx unavailable');
        if(reply?.available===false)return {available:false};
        if(reply?.available!==true||!catalogueKey.test(reply.catalogue)||!Array.isArray(reply.providers))
          throw Error('Styx unavailable');
        const approved=[];
        for(const row of reply.providers.slice(0,20)){
          if(!providers.has(row?.id)||!Array.isArray(row.agents))continue;
          const agents=row.agents.slice(0,20).filter(a=>a?.textOnly===true&&typeof a.id==='string'&&agentKey.test(a.id));
          if(!agents.length)continue;
          for(const agent of agents)choices.add(row.id+'/'+agent.id);
          approved.push({id:row.id,name:row.name,scope:'external',agents});
        }
        if(!approved.length)return {available:false};
        token=reply.catalogue;
        return {available:true,catalogue:token,providers:approved};
      }finally{pending=false;}
    },
    async send({provider,agent,text}={}){
      if(!active()||pending||!token||!choices.has(provider+'/'+agent)||typeof text!=='string'||
          !text.trim()||text.length>4000)throw Error('Styx unavailable');
      const request=epoch;
      const request_id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
      pending=true;
      try{
        const result=await ws({type:'pilotsuite_single_action/styx_text_send',
          catalogue:token,provider,agent,request_id,text:text.trim(),confirmed:true});
        if(!active()||request!==epoch)throw Error('Styx unavailable');
        return result;
      }finally{pending=false;}
    },
    revoke,
    dispose(){disposed=true;revoke();},
  };
}
