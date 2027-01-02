'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S='binary_sensor.local_input', T='timer.local_hold';
function fixture(){
  const mk=(domain,entity_id,device_id,i,state)=>{
    const row={domain,entity_id,device_id,snapshot_id:'snap',member_id:'registry:'+String(i).repeat(32)};
    const link={member_id:row.member_id,entity_id,registry_row:{id:row.member_id.slice(9)},stock_member:{state}};
    return {row,link};
  };
  const s=mk('binary_sensor',S,'physical-device',1,'off'),t=mk('timer',T,null,2,'idle');
  const scope={zone_id:'zone',tag:'zone_tag',snapshot_id:'snap'};
  const detail={managed:false,revision:'a'.repeat(64),fixed_timer_path:{
    zone_id:scope.zone_id,label_id:scope.tag,revision:'a'.repeat(64),
    source:{entity_id:S,member_id:s.row.member_id},timer:{entity_id:T,member_id:t.row.member_id},
    branches:{on:'timer.cancel',off:'timer.start'},timer_state:'idle',idle_duration_seconds:300,
    status:'configured_partial',all_writers_proven:false,write_supported:false
  }};
  const local=new Map([[S,s.row],[T,t.row]]),links=new Map([[S,s.link],[T,t.link]]);
  return {scope,detail,local,links,p:detail.fixed_timer_path,s,t};
}
function invoke(fn,f){return fn(f.scope,f.detail,f.local,f.links);}
test('Festtimer bindet genau den nativen lokalen Teilpfad und nicht die Anwesenheitsrolle',async()=>{
  const {fixedTimerBinding}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const f=fixture(),v=invoke(fixedTimerBinding,f);
  assert.equal(v.path,f.p);assert.equal(v.source,f.s.row);assert.equal(v.timer,f.t.row);
  for(const state of ['active','paused','unknown','unavailable']){
    const q=fixture();
    q.p.timer_state=state;q.t.link.stock_member.state=state;q.p.idle_duration_seconds=null;
    assert.equal(invoke(fixedTimerBinding,q).path.idle_duration_seconds,null);
  }
  f.p.idle_duration_seconds=null;
  assert.ok(invoke(fixedTimerBinding,f));
});
test('Festtimer verwirft Drift, Ausweichen aus der Zone und unbewiesene Grunddauer',async()=>{
  const {fixedTimerBinding}=await import('../pilotsuite/web/ha-zone-data.mjs');
  for(const change of [
    f=>f.p.zone_id='other',f=>f.p.label_id='other',f=>f.p.revision='b'.repeat(64),
    f=>f.detail.managed=true,f=>f.p.extra=true,f=>f.p.status='confirmed',
    f=>f.p.all_writers_proven=true,f=>f.p.write_supported=true,
    f=>f.p.branches.on='timer.start',f=>f.p.branches.off='timer.cancel',
    f=>f.p.source.member_id=f.p.timer.member_id,f=>f.p.source.entity_id='binary_sensor.foreign',
    f=>f.s.row.device_id=null,f=>f.s.row.snapshot_id='old',f=>f.s.link.member_id='stale',
    f=>f.s.link.entity_id='binary_sensor.foreign',f=>f.s.link.registry_row.id='b'.repeat(32),
    f=>f.s.link.stock_member.state='unavailable',
    f=>f.t.row.device_id='physical-device',f=>f.t.row.domain='sensor',
    f=>f.t.link.stock_member.state='active',f=>{f.t.link.stock_member.state='active';f.p.timer_state='active';},
    ...[0,-1,2.1,Infinity,2147483648,'300'].map(v=>f=>f.p.idle_duration_seconds=v)
  ]){
    const f=fixture();change(f);assert.equal(invoke(fixedTimerBinding,f),null,String(change));
  }
});
test('Festtimer-Recheck akzeptiert nur die gebundene Antwort ohne neue Dauer oder Wirkung',async()=>{
  const {fixedTimerReviewMatches}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const {p}=fixture();
  const reply=()=>({status:'fixed_timer_review',zone_id:p.zone_id,label_id:p.label_id,path:structuredClone(p)});
  assert.equal(fixedTimerReviewMatches(reply(),p),true);
  for(const mutate of [
    r=>r.status='selection_expired',r=>r.zone_id='outside',r=>r.label_id='other',r=>r.extra=true,
    r=>r.path.source.member_id='stale',r=>r.path.timer.entity_id='timer.foreign',
    r=>r.path.revision='b'.repeat(64),r=>r.path.branches.on='timer.start',
    r=>r.path.idle_duration_seconds=360,r=>r.path.timer_state='active',
    r=>r.path.status='confirmed',r=>r.path.all_writers_proven=true,r=>r.path.write_supported=true,
    r=>r.path.actual_runtime=300
  ]){
    const r=reply();mutate(r);assert.equal(fixedTimerReviewMatches(r,p),false,String(mutate));
  }
  const r=reply();r.path.status='unknown';assert.equal(fixedTimerReviewMatches(r,r.path),false);
});
