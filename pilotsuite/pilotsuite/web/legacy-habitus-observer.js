/*
 * Pure, volatile, read-only fallback for legacy HA. Adapter supplies one already
 * authorized, ordered state stream, a coherent initial cut, monotonic milliseconds,
 * and a stable opaque scope token bound to the same connection + exact zone +
 * readable direct members. It must cancel on gaps, disconnect, or scope changes.
 * State order is not evidence of manual origin, cause, or an optimization.
 */
const ANCHOR=/^binary_sensor\.[a-z0-9_]{1,128}$/;
const LIGHT=/^light\.[a-z0-9_]{1,128}$/;
const MAX_WINDOW=30*60*1000;
const ARRIVAL_WINDOW=120*1000;
const MAX_TRANSITIONS=4096;
const known=state=>state==='on'||state==='off';
const validTime=time=>Number.isSafeInteger(time)&&time>=0;

export function startLegacyHabitusObservation({
  optedIn,anchor,lights,scopeToken,baseline,now,durationMs,
}={}){
  if(optedIn!==true||typeof anchor!=='string'||!ANCHOR.test(anchor)||
    !Array.isArray(lights)||lights.length<1||lights.length>32||
    lights.some(id=>typeof id!=='string'||!LIGHT.test(id))||new Set(lights).size!==lights.length||
    typeof scopeToken!=='object'||scopeToken===null||!(baseline instanceof Map)||
    !validTime(now)||!Number.isSafeInteger(durationMs)||durationMs<1000||durationMs>MAX_WINDOW||
    !validTime(now+durationMs))return null;

  const ids=[anchor,...lights];
  if(baseline.size!==ids.length||ids.some(id=>!known(baseline.get(id))))return null;
  const states=new Map(ids.map(id=>[id,baseline.get(id)]));
  const deadline=now+durationMs;
  let closed=false,last=now,transitions=0,presenceStarts=0,lightOns=0,
    completePresenceWindows=0,windowsWithLightOn=0,pending=null;
  function cancel(){
    closed=true;states.clear();pending=null;transitions=presenceStarts=lightOns=0;
    completePresenceWindows=windowsWithLightOn=0;
  }
  function check(time,token){
    if(closed)return false;
    if(token!==scopeToken||!validTime(time)||time<last){cancel();return false;}
    last=time;return true;
  }
  function settle(time){
    if(!pending||time<pending.endsAt)return;
    ++completePresenceWindows;
    if(pending.withLight)++windowsWithLightOn;
    pending=null;
  }
  function observe(change,time,token){
    if(!check(time,token))return false;
    if(change==null){cancel();return false;} // ordered-stream gap sentinel
    const {entity,before,after}=change;
    if(!states.has(entity)||time>=deadline)return false;
    settle(time);
    if(!known(before)||!known(after)||states.get(entity)!==before){cancel();return false;}
    if(before===after)return false;
    if(++transitions>MAX_TRANSITIONS){cancel();return false;}
    states.set(entity,after);
    if(entity===anchor){
      // Drop short or overlapping presence episodes; only uninterrupted windows count.
      pending=null;
      if(after==='on'){
        ++presenceStarts;
        if(time+ARRIVAL_WINDOW<=deadline)pending={endsAt:time+ARRIVAL_WINDOW,withLight:false};
      }
    }else if(after==='on'){
      ++lightOns;
      if(pending)pending.withLight=true;
    }
    return true;
  }
  function finish(time,token){
    if(!check(time,token)||time<deadline)return null;
    settle(deadline);
    const result=Object.freeze({presenceStarts,lightOns,completePresenceWindows,windowsWithLightOn});
    cancel();return result;
  }
  return Object.freeze({observe,finish,cancel});
}
