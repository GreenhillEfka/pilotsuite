'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
  const file=path.resolve(__dirname,'../pilotsuite/pilotsuite/web/legacy-zone-history.js');
  const {normalizeLegacyZoneHistory:normalize,normalizeLegacyHabitusHistory:associate}=await import('data:text/javascript;base64,'+fs.readFileSync(file).toString('base64'));
  const anchor='binary_sensor.room',light='light.desk',other='light.shelf';
  const scope={anchor,lights:[light,other],names:{[light]:'Tischlampe'},start:0,end:7200000};
  const rows={[anchor]:[{s:'off',lu:1},{s:'on',lu:2},{s:'on',lu:3}],
    [light]:[{state:'on',last_updated:'1970-01-01T00:00:01.000Z',entity_id:light},{s:'unavailable',lu:2},
      {s:'off',lu:3},{s:'off',lu:4},{s:'on',lu:5},{s:'off',lu:6},{s:'on',lu:6},{s:'off',lu:7}]};
  const result=normalize(rows,scope);
  assert.deepEqual(result,{zone:anchor,timeline:[
    {at:'1970-01-01T00:00:05.000Z',label:'Tischlampe · Ein',kind:'Beobachtet'},
    {at:'1970-01-01T00:00:02.000Z',label:'Zonenpräsenz · Anwesend',kind:'Beobachtet'}
  ],actions:[],gaps:3,truncated:false});
  assert.equal(normalize({...rows,'light.foreign':[]},scope),null);
  assert.equal(normalize(rows,{...scope,end:7200001}),null);
  assert.equal(normalize({...rows,[light]:Array(1501).fill({s:'on',lu:1})},scope),null);
  assert.deepEqual(normalize({},scope),{zone:anchor,timeline:[],actions:[],gaps:3,truncated:false});
  assert.equal(normalize({...rows,[light]:[{s:'on',lu:1},{s:'off',lu:'broken'},{s:'on',lu:3}]},scope).timeline.length,1);
  const clipped=normalize({[anchor]:Array.from({length:200},(_,i)=>({s:i%2?'on':'off',lu:i}))},scope);
  assert.equal(clipped.timeline.length,160);assert(clipped.truncated);
  const exact={anchor,entity:light,start:0,end:7200000};
  const presence=(s,lu,a={})=>({s,lu,a:{device_class:'occupancy',...a}});
  const lamp=(s,lu,a={})=>({s,lu,a});
  const evidence={
    [anchor]:[presence('off',1),presence('on',10),presence('off',90),presence('on',100),
      presence('unknown',120),presence('off',190),presence('on',200),presence('off',350),presence('on',400)],
    [light]:[lamp('off',2),lamp('on',50),lamp('off',80),lamp('on',121),lamp('off',190),
      lamp('on',200),lamp('off',360),lamp('on',521)],
  };
  assert.deepEqual(associate(evidence,exact),{entity:light,paired:1,gaps:1});
  assert.equal(associate({...evidence,'light.foreign':[]},exact),null);
  assert.equal(associate({...evidence,[light]:[lamp('off',100),lamp('on',90)]},exact),null);
  assert.equal(associate({...evidence,[light]:[lamp('off',2),lamp('on',50,{restored:true})]},exact).paired,0);
  assert.equal(associate({...evidence,[light]:[lamp('off',2),lamp('on',50),lamp('off',50)]},exact).paired,0);
  console.log('Legacy zone history normalization checks passed.');
})().catch(err=>{console.error(err);process.exitCode=1;});
