const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
  const file=path.join(__dirname,'../pilotsuite/pilotsuite/web/legacy-habitus-observer.js');
  const {startLegacyHabitusObservation:start}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
  const anchor='binary_sensor.room',light='light.desk',other='light.other',token={};
  const baseline=new Map([[anchor,'off'],[light,'off']]);
  const options={optedIn:true,anchor,lights:[light],scopeToken:token,baseline,now:0,durationMs:300000};
  const change=(entity,before,after)=>({entity,before,after});
  for(const opt of [{optedIn:false},{durationMs:1800001},{lights:[light,light]},{anchor:'sensor.room'},
    {baseline:new Map([[anchor,'off'],[light,'unknown']])}])
    assert.equal(start({...options,...opt}),null);
  let run=start(options);
  assert(!run.observe(change(other,'off','on'),1,token));
  assert(run.observe(change(anchor,'off','on'),1000,token));
  assert(run.observe(change(light,'off','on'),2000,token));
  assert(!run.observe(change(light,'on','on'),3000,token));
  assert.equal(run.finish(299999,token),null);
  assert.deepEqual(run.finish(300000,token),{presenceStarts:1,lightOns:1,completePresenceWindows:1,windowsWithLightOn:1});
  assert.equal(run.finish(300001,token),null);
  for(const invalid of [
    r=>r.cancel(),
    r=>r.observe(null,2,token),
    r=>r.observe(change(light,'off','on'),2,{}),
    r=>r.observe(change(light,'unavailable','on'),2,token),
    r=>r.observe(change(light,'on','off'),2,token),
    r=>r.observe(change(light,'off','on'),0,token),
  ]){
    run=start(options);
    run.observe(change(anchor,'off','on'),1,token);
    invalid(run);
    assert.equal(run.finish(300000,token),null);
  }
  run=start(options);
  run.observe(change(anchor,'off','on'),1000,token);
  run.observe(change(anchor,'on','off'),2000,token); // interrupted, no completed window
  run.observe(change(light,'off','on'),3000,token);  // pre-existing at next arrival
  run.observe(change(anchor,'off','on'),4000,token);
  run.observe(change(anchor,'on','off'),125000,token);
  run.observe(change(anchor,'off','on'),299000,token); // truncated by deadline
  assert.deepEqual(run.finish(300000,token),{presenceStarts:3,lightOns:1,completePresenceWindows:1,windowsWithLightOn:0});
  console.log('Legacy Habitus observation checks passed.');
})().catch(err=>{console.error(err);process.exitCode=1;});
