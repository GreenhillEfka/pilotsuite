'use strict';
// The same native timer can serve more than one zone, with no second clock.
const test=require('node:test');
const assert=require('node:assert/strict');
const eid='timer.after',mid='registry:'+'c'.repeat(32);
const end='2026-01-01T10:07:01+01:00';
const idle={duration:'0:07:00',last_transition:'cancelled'};
const stamp=n=>'2026-01-01T09:00:00.'+String(n).padStart(6,'0')+'Z';
const sample=(i,state,attributes={})=>({entity_id:eid,member_id:mid,device_id:null,
  last_updated:stamp(i),state,attributes});

async function setup({value_origin='timer',state='idle',attributes=idle,at=stamp(0)}={}){
  const {prepareHaZones,acceptReadings}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id}));
  const entities=[],states=[];
  function add(id,entity_id,tags,value,attrs){
    entities.push({id:id.repeat(32),entity_id,labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state:value,last_updated:at,attributes:{friendly_name:'Nachlauf',...attrs}});
  }
  for(const tag of ['a','b'])add(tag,'binary_sensor.'+tag,['habitus_zone',tag],'off',{device_class:'occupancy'});
  add('c',eid,['a','b'],state,attributes);
  if(value_origin)entities.at(-1).value_origin=value_origin;
  add('d','timer.other',['b'],'paused',{remaining:'0:01:00'});
  entities.at(-1).value_origin='timer';
  const {zones}=prepareHaZones({labels,entities,states,areas:[],devices:[]},'snap');
  assert.equal(zones.length,2);
  const local=zones.map(zone=>{
    const row=zone.input.deviceContent.entity_metadata.find(r=>r.entity_id===eid);
    const record=zone.input.scopeAliasInput.native_observations.records.find(s=>s.member_id===mid);
    const link=zone.input.scopeAliasInput.preparation.registry_member_links.find(l=>l.member_id===mid);
    return {zone,row,record,link};
  });
  const send=(...events)=>acceptReadings(zones,events);
  return {zones,local,send,acceptReadings};
}

test('Ein Timerbericht aktualisiert Karte, Ruheminuten und denselben Beleg in beiden Zonen',async()=>{
  const {local,send,zones,acceptReadings}=await setup();
  const peer=zones[1].input.deviceContent.entity_metadata.find(r=>r.entity_id==='timer.other');
  const check=(state,when,caption,minutes)=>{
    for(const {zone,row,record,link} of local){
      assert.equal(zone.cardReadings.get(row),caption);
      assert.equal(zone.idleMinutes.get(row),minutes);
      assert.equal(link.stock_member.state,state);
      assert.equal(record.record.entity.state,state);
      assert.equal(record.record.reported_at,when);
      assert.equal(record.record.entity.entity_id,eid);
    }
    assert.equal(zones[1].cardReadings.get(peer),'Pausiert · Restzeit 0:01:00');
  };
  check('idle',stamp(0),'Inaktiv · Zuletzt abgebrochen',7);
  let seq=0;
  for(const [state,fields,text,minutes] of [
    ['active',{finishes_at:end},'Aktiv gemeldet · Geplantes Ende 01.01.2026 10:07:01 UTC+01:00'],
    ['paused',{remaining:'0:00:47'},'Pausiert · Restzeit 0:00:47'],
    ['paused',{remaining:'0:00:00'},'Pausiert · Restzeit 0:00:00'],
    ['idle',{duration:'0:07:00',last_transition:'finished'},'Inaktiv · Zuletzt beendet',7],
    ['unavailable',{}],
    ['idle',idle,'Inaktiv · Zuletzt abgebrochen',7],
    ['unknown',{}],
    ['idle',{duration:'0:08:00'},'Inaktiv',8],
    ['idle',{},'Inaktiv']
  ]){
    const next=sample(++seq,state,fields);
    assert.deepEqual([...send(next)],[[mid,{state}]]);
    check(state,next.last_updated,text,minutes);
    const repeats=new Set();
    assert.equal(acceptReadings(zones,[next],repeats).size,0);
    assert.deepEqual([...repeats],[mid]);
    assert.equal(send(sample(seq,'active')).size,0);
    assert.equal(send(sample(seq-1,'idle',idle)).size,0);
    check(state,next.last_updated,text,minutes);
  }
});

test('Nach Wiederherstellung oder bloßer Annahme bleibt der Timer bis zum frischen Bericht neutral',async()=>{
  for(const flag of ['restored','assumed_state']){
    const {local,send}=await setup({attributes:{...idle,[flag]:true}});
    for(const {zone,row,link} of local){
      assert.equal(link.stock_member.state,'unknown');
      assert.ok(!zone.idleMinutes.has(row)&&!zone.cardReadings.has(row));
    }
    assert.equal(send(sample(0,'idle',idle)).size,0);
    assert.equal(send(sample(1,'idle',idle)).size,1);
    for(const {zone,row} of local)assert.equal(zone.idleMinutes.get(row),7);
  }
});

test('Keine Übernahme bei fremdem Timer, doppelter Meldung, falscher Zeit oder vermischten Zuständen',async()=>{
  const update=sample(1,'active',{finishes_at:end});
  for(const opts of [{value_origin:'template'},{value_origin:null},{at:'2026-01-01T09:00:00'}]){
    assert.equal((await setup(opts)).send(update).size,0);
  }
  const {send,local}=await setup();
  assert.equal(send(update,update).size,0);
  for(const wrong of [
    {entity_id:'timer.other'},{member_id:'registry:'+'f'.repeat(32)},{device_id:'foreign'},
    {last_updated:'2026-02-30T12:00:00Z'},{last_updated:'2026-01-01T10:00:00'},
    {state:'paused'},{state:'unavailable'},{state:'idle'},{state:'finished'},{foreign:true},
    {attributes:{finishes_at:'2026-02-30T12:00:00Z'}},{attributes:{remaining:'0:00:02'}},
    {state:'idle',attributes:{duration:'0:01:45'}},{state:'paused',attributes:{remaining:'0:60:00'}}
  ])assert.equal(send({...update,...wrong}).size,0,JSON.stringify(wrong));
  for(const {zone,row,record} of local){
    assert.equal(zone.idleMinutes.get(row),7);
    assert.equal(record.record.reported_at,stamp(0));
  }
  assert.equal(send(update).size,1);
});

test('Eine ersetzte lokale Zuordnung nimmt am gemeinsamen Timerbericht nicht mehr teil',async()=>{
  for(const replace of [
    ({zone,link})=>zone.deviceLinks.delete(link),
    ({zone,record})=>{
      const rows=zone.input.scopeAliasInput.native_observations.records;
      rows[rows.indexOf(record)]={...record};
    },
    ({zone})=>{zone.input.scopeAliasInput.preparation={...zone.input.scopeAliasInput.preparation};},
    ({link})=>{link.registry_row.id='d'.repeat(32);}
  ]){
    const {local:[a,b],send}=await setup();
    replace(a);
    assert.equal(send(sample(1,'active',{finishes_at:end})).size,1);
    assert.equal(a.link.stock_member.state,'idle');
    assert.equal(a.zone.idleMinutes.get(a.row),7);
    assert.equal(b.link.stock_member.state,'active');
    assert.ok(!b.zone.idleMinutes.has(b.row));
  }
});
