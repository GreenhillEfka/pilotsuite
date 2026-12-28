'use strict';
// Actual stock Core + original HA host. Supervisor Ingress metadata and
// trusted-peer boundary are test-only simulations, never a deployment proof.
const assert=require('node:assert/strict');
const {webkit,devices}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const {spawn}=require('node:child_process'),readline=require('node:readline'),path=require('node:path');
const root=path.resolve(__dirname,'..'),prefix='PILOTSUITE_PROTOCOL:',width=Number(process.env.PROBE_WIDTH||1280);
const mainApp=process.argv.includes('--main-app'),slug='0d79c5e8_pilotsuite';
const directAuthContract=process.argv.includes('--direct-auth-contract');
const directStyxMenu=process.argv.includes('--direct-styx-menu');
const styxModule='assets/app-panel/styx_conversation_workspace.js';
const styxModulePin=Object.freeze({bytes:21553,sha256:'f74fb425a5c6862ecb67587b5de0b5492f0d25b33ffac0bffad93338662b8f26'});
// Current product fixture generation is qualified against the exact full
// 137-file App metadata, not merely a panel marker or a historical pin.
// This helper reads no stock state and does not change any allowed request.
const currentFixtureAssetIdentity=Object.freeze({bytes:19646,sha256:'f44a72aecd5078430a5b91dcc8013c993bbd966d8b255cc84aff70c5dd76908d',manifest:'3b03cb6925a4aa5d6a8c56ddc6851a2c376ab50b5d4b13b6027b7a5c0e9c9c89',generation:'da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613',panel:'301cf9aa6b29bed08296ae9f4bf47d7e1809139d5dce92d17cc0c9d567ea354c'});
function exactCurrentFixtureMetadata(raw){
 assert(Buffer.isBuffer(raw)&&raw.length===currentFixtureAssetIdentity.bytes);
 assert.equal(require('node:crypto').createHash('sha256').update(raw).digest('hex'),currentFixtureAssetIdentity.sha256);
 const meta=JSON.parse(raw.toString('utf8'));
 assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');
 assert.equal(meta.sha256,currentFixtureAssetIdentity.manifest);assert.equal(meta.panel_sha256,currentFixtureAssetIdentity.panel);
 assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');assert.equal(meta.app_panel_generation?.generation,currentFixtureAssetIdentity.generation);
 assert(Array.isArray(meta.files)&&meta.files.length===137&&new Set(meta.files.map(row=>row.path)).size===137);
 return meta;
}
const miniMode=process.argv.includes('--brain-mini-complete');
const currentMiniStock=process.argv.includes('--current-mini-stock');
const houseOverview=process.argv.includes('--house-overview');
const houseShared=process.argv.includes('--house-shared-switches');
const brainMode=miniMode?'complete':['complete','partial'].find(mode=>process.argv.includes('--brain-'+mode))??null;
const afterrunMode=process.argv.includes('--direct-afterrun-compare');
const afterrunFixture=afterrunMode?require('./app_direct_afterrun_fixture_helpers.cjs'):null;
const observationModes=['--zone-observation','--zone-observation-no-profile','--zone-observation-stale'];
const observationMode=observationModes.find(mode=>process.argv.includes(mode))??null;
if(process.argv.slice(2).some(arg=>arg.startsWith('--zone-observation'))&&!observationMode)throw Error('Invalid selected observation fixture mode');
const observationAssetPath='assets/legacy-zone-history.js',observationAssetPin={bytes:26373,sha256:'7d5b9256c1670fbd72c36b007a4a1c6b69c10fa4c8e64632e976884cda95b6b2'};
// Explicit opt-in current pin; preserve the historical selection above.
const currentObservationAssetPin=Object.freeze({bytes:38793,sha256:'a8cbb924e765d53f21e6bc9efdfabe152f138db387c4b1f83212140f80aacb8e'});
const observationExpectedPin=currentMiniStock?currentObservationAssetPin:observationAssetPin;
const observationHash=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex');
const observationRelevant='binary_sensor.direct_fixture_observation_motion',observationIgnored='binary_sensor.direct_fixture_observation_ignored';
function validateObservationSeed(seed,anchor,temperature){
 assert(editorExact(seed,['mode','label_id','root','relevant','ignored','temperature','events','ignored_events'])&&seed.mode===observationMode&&seed.label_id==='direct_fixture_zone');
 for(const [role,id,kind] of [['root',anchor,'occupancy'],['relevant',observationRelevant,'motion'],['ignored',observationIgnored,'motion'],['temperature',temperature,'temperature']]){
  const row=seed[role];assert(editorExact(row,['entity_id','registry_id','platform','unique_id','device_class'])&&row.entity_id===id&&row.device_class===kind&&
   row.platform==='protocol_test'&&row.unique_id==='direct_fixture_'+id.split('direct_fixture_')[1]&&/^[a-f0-9]{32}$/.test(row.registry_id));
 }
 assert.equal(new Set(['root','relevant','ignored','temperature'].map(role=>seed[role].registry_id)).size,4);
 for(const [key,states] of [['events',['off','on','off','unknown','on']],['ignored_events',['off','on']]]){
  assert(Array.isArray(seed[key]));assert.deepEqual(seed[key].map(row=>row.state),states);
  assert(seed[key].every((row,i)=>editorExact(row,['state','at_us','recorder_seconds'])&&Number.isSafeInteger(row.at_us)&&row.at_us>0&&
   typeof row.recorder_seconds==='number'&&Number.isFinite(row.recorder_seconds)&&row.recorder_seconds>0&&
   (!i||row.at_us>seed[key][i-1].at_us&&row.recorder_seconds>seed[key][i-1].recorder_seconds)));
 }
}
function observationInspectBody(raw,seed){
 let body;try{body=JSON.parse(raw);}catch{return false;}
 if(JSON.stringify(body)!==raw||!editorExact(body,['operation','label_id','nonce','anchor','candidates'])||body.operation!=='inspect'||body.label_id!==seed.label_id||
    !/^[a-f0-9]{32}$/.test(body.nonce)||!Array.isArray(body.candidates)||body.candidates.length!==2)return false;
 const matches=(value,row)=>editorExact(value,['entity','digest'])&&value.entity===row.entity_id&&value.digest===observationHash(Buffer.concat([
  Buffer.from('PilotSuite motion candidate identity v1\0'),Buffer.from(JSON.stringify([body.nonce,'binary_sensor',row.platform,row.unique_id]))]));
 return matches(body.anchor,seed.root)&&[seed.relevant,seed.ignored].every(row=>body.candidates.filter(value=>matches(value,row)).length===1);
}
function observationHistoryPacket(r,raw,seed){
 const keys=['id','type','entity_ids','start_time','end_time','include_start_time_state','minimal_response','no_attributes','significant_changes_only'];
 return editorExact(r,keys)&&r.type==='history/history_during_period'&&Number.isSafeInteger(r.id)&&r.id>0&&JSON.stringify(r)===raw&&
  Array.isArray(r.entity_ids)&&r.entity_ids.length===1&&r.entity_ids[0]===seed.relevant.entity_id&&
  typeof r.start_time==='string'&&typeof r.end_time==='string'&&Number.isFinite(Date.parse(r.start_time))&&Number.isFinite(Date.parse(r.end_time))&&
  new Date(Date.parse(r.start_time)).toISOString()===r.start_time&&new Date(Date.parse(r.end_time)).toISOString()===r.end_time&&
  Date.parse(r.end_time)-Date.parse(r.start_time)===21600000&&Math.abs(Date.now()-Date.parse(r.end_time))<12000&&
  seed.events.every(event=>event.at_us>Date.parse(r.start_time)*1000&&event.at_us<Date.parse(r.end_time)*1000&&
   event.recorder_seconds>Date.parse(r.start_time)/1000&&event.recorder_seconds<Date.parse(r.end_time)/1000)&&
  r.include_start_time_state===true&&r.minimal_response===false&&r.no_attributes===false&&r.significant_changes_only===false;
}
function observationHistoryResult(row,seed){
 if(row?.type!=='result'||row.success!==true||!editorExact(row.result,[seed.relevant.entity_id]))return false;
 const rows=row.result[seed.relevant.entity_id];
 return Array.isArray(rows)&&rows.length===seed.events.length&&rows.every((sample,i)=>
  sample?.s===seed.events[i].state&&Object.keys(sample).every(key=>['s','lu','a','lc','ei','c','lr'].includes(key))&&
  // Core independently correlated these exact producer floats to State UTC
  // microseconds before the read; never ask the product decoder to grade itself.
  typeof sample.lu==='number'&&Number.isFinite(sample.lu)&&sample.lu===seed.events[i].recorder_seconds&&
  (!Object.hasOwn(sample,'lc')||typeof sample.lc==='number'&&Number.isFinite(sample.lc)&&sample.lc===seed.events[i].recorder_seconds)&&
  (!Object.hasOwn(sample,'ei')||sample.ei===seed.relevant.entity_id)&&sample.a?.device_class==='motion');
}

// Exact independent opt-in for stock configuration UI, no saves or activation.
const editorCases=Object.freeze({
 '--rule-original':Object.freeze({kind:'automation',section:'rules',entity:'automation.route_manual_existing_fixture',id:'fixture_manual_route_existing',name:'Route manual existing fixture',tag:'ha-automation-editor',asset:'62225.dc36554a705fe837.js',assetSHA:'e9b7290a396a6c07feed4ddc06939f0cd6c32d1db65e5bcbc4590bf5667dc133',edit:false}),
 '--scene-original':Object.freeze({kind:'scene',section:'scenes',entity:'scene.route_manual_arrival_fixture',id:'fixture_manual_route_arrival',name:'Route manual arrival fixture',tag:'ha-scene-editor',asset:'86722.bf1cfe8bbb065e28.js',assetSHA:'3c2a0288c04ab8d5e8f9ad86952b5cfd5688c25274b7b381dd8e73e91401e401',edit:false}),
 '--rule-original-editor':Object.freeze({kind:'automation',section:'rules',entity:'automation.route_manual_existing_fixture',id:'fixture_manual_route_existing',name:'Route manual existing fixture',tag:'ha-automation-editor',asset:'62225.dc36554a705fe837.js',assetSHA:'e9b7290a396a6c07feed4ddc06939f0cd6c32d1db65e5bcbc4590bf5667dc133',edit:true}),
 '--scene-original-editor':Object.freeze({kind:'scene',section:'scenes',entity:'scene.route_manual_arrival_fixture',id:'fixture_manual_route_arrival',name:'Route manual arrival fixture',tag:'ha-scene-editor',asset:'86722.bf1cfe8bbb065e28.js',assetSHA:'3c2a0288c04ab8d5e8f9ad86952b5cfd5688c25274b7b381dd8e73e91401e401',edit:true})
});
const editorRoute=spec=>'/config/'+spec.kind+'/edit/'+spec.id;
const editorAPI=spec=>'/api/config/'+spec.kind+'/config/'+spec.id;
const editorExact=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
function editorRegistryAnswer(value,spec,registry,area){
 return value?.entity_id===spec.entity&&value.id===registry&&value.unique_id===spec.id&&
  value.platform===(spec.kind==='automation'?'automation':'homeassistant')&&value.area_id===area&&
  value.hidden_by===null&&value.disabled_by===null&&Array.isArray(value.labels)&&value.labels.length===1&&value.labels[0]==='direct_fixture_zone';
}
function editorSelectedRead(r,raw,spec,phase){
 if(!spec||!Number.isSafeInteger(r?.id)||r.id<=0||JSON.stringify(r)!==raw||!editorExact(r,['id','type','entity_id'])||r.entity_id!==spec.entity)return false;
 return r.type==='config/entity_registry/get'||phase==='editor'&&spec.kind==='automation'&&r.type==='automation/config';
}
function editorConfigRequest(u,method,frame,main,body,spec,phase){
 return !!spec?.edit&&phase==='editing'&&method==='GET'&&frame===main&&!body&&u.pathname===editorAPI(spec)&&!u.search&&!u.hash;
}
function editorExpectedConfig(spec){
 return spec.kind==='automation'?{id:spec.id,alias:spec.name,triggers:[{trigger:'event',event_type:'pilot_manual_route_never_fired'}],actions:[{stop:'inert fixture'}]}:
  {id:spec.id,name:spec.name,entities:{'light.direct_fixture_light':{state:'on',color_mode:'onoff'}}};
}
function editorCounts(spec){return spec.edit?{proofs:3,watches:8,lists:2,offs:8,moduleReads:2}:{proofs:2,watches:4,lists:1,offs:4,moduleReads:1};}
// END EXACT STOCK RULE/SCENE ORIGINAL FIXTURE
// Exact opt-ins for registered stock label Settings. No custom label mutation.
const zoneLabelModes=Object.freeze(['--zone-label-original','--zone-label-save']);
const zoneLabelMode=zoneLabelModes.find(mode=>process.argv.includes(mode))??null;
const zoneLabelSave=zoneLabelMode==='--zone-label-save';
const zoneLabelEntity='light.direct_fixture_untagged_light',zoneLabelName='Direct Fixture Untagged Light';
const zoneLabelKeep='direct_fixture_keep',zoneLabelTag='direct_fixture_zone';
const zoneLabelHelperSHA="fec68ccf00f0097eeed7ac4453c0d5d38a679bec53c32b1f621f718425875637";
const zoneLabelSame=require('node:util').isDeepStrictEqual;
const zoneLabelSet=(value,expected)=>Array.isArray(value)&&zoneLabelSame([...value].sort(),[...expected].sort());
function zoneLabelEntry(value,proof,area,labels){
 return !!value&&value.entity_id===proof.entity&&value.id===proof.registry&&value.unique_id===proof.uid&&value.platform===proof.platform&&
  value.original_name===proof.name&&value.name===null&&value.icon===null&&value.device_id===null&&value.config_entry_id===null&&
  value.hidden_by===null&&value.disabled_by===null&&value.area_id===area&&zoneLabelSet(value.labels,labels);
}
function zoneLabelSaveRequest(r,raw,proof,area,gate){
 return gate===true&&Number.isSafeInteger(r?.id)&&r.id>0&&JSON.stringify(r)===raw&&
  zoneLabelSame(r,{id:r.id,type:'config/entity_registry/update',entity_id:proof.entity,name:null,icon:null,area_id:area,
   labels:[proof.keep,proof.tag],new_entity_id:proof.entity});
}
function zoneLabelSaveAnswer(row,prior,proof,area,id){
 if(!editorExact(row,['id','type','success','result'])||row.id!==id||row.type!=='result'||row.success!==true||
    !editorExact(row.result,['entity_entry'])||!zoneLabelEntry(row.result.entity_entry,proof,area,[proof.keep,proof.tag]))return false;
 const next=row.result.entity_entry,stable=({labels,modified_at,...rest})=>rest;
 return Number.isFinite(prior?.modified_at)&&Number.isFinite(next.modified_at)&&next.modified_at>prior.modified_at&&
  zoneLabelSame(stable(prior),stable(next));
}
function zoneLabelRegistryEvent(row,id,proof){
 const event=row?.event;
 return editorExact(row,['id','type','event'])&&row.id===id&&row.type==='event'&&editorExact(event,['event_type','data','origin','time_fired','context'])&&event.event_type==='entity_registry_updated'&&event.origin==='LOCAL'&&
  editorExact(event.data,['action','entity_id','changes'])&&event.data.action==='update'&&event.data.entity_id===proof.entity&&
  editorExact(event.data.changes,['labels'])&&zoneLabelSet(event.data.changes.labels,[proof.keep])&&
  editorExact(event.context,['id','parent_id','user_id'])&&typeof event.context.id==='string'&&!!event.context.id&&event.context.user_id===null&&event.context.parent_id===null&&
  typeof event.time_fired==='string'&&Number.isFinite(Date.parse(event.time_fired));
}
// Four exact synthetic States in the existing selected Styx fixture only.
// This consumes the already delivered stock Registry and host State objects;
// it does not permit a new command, query, historical read or provider call.
const directStyxHumiditySpecs=Object.freeze([
 ['styx_humidity','Direct Fixture Humidity','humidity','%','42.5',true],
 ['styx_moisture','Direct Fixture Moisture','moisture','%','91',true],
 ['styx_absolute_humidity','Direct Fixture Absolute Humidity','absolute_humidity','g/m³','22',true],
 ['styx_foreign_humidity','Direct Fixture Foreign Humidity','humidity','%','73.1',false]
].map(Object.freeze));
function directStyxHumiditySeed(data){
 const value=data?.styx_fixture;
 if(!editorExact(value,['rows'])||!Array.isArray(value.rows)||value.rows.length!==4||typeof data.area!=='string'||!data.area)return null;
 const keys=['entity_id','registry_id','unique_id','platform','area_id','labels','hidden_by','disabled_by','name','state','device_class','unit_of_measurement'];
 const identities=new Set();
 for(const [i,[suffix,name,kind,unit,state,selected]] of directStyxHumiditySpecs.entries()){
  const row=value.rows[i],uid='direct_fixture_'+suffix;
  if(!editorExact(row,keys)||row.entity_id!=='sensor.'+uid||row.unique_id!==uid||row.platform!=='protocol_test'||
     typeof row.registry_id!=='string'||!/^[a-f0-9]{32}$/.test(row.registry_id)||identities.has(row.registry_id)||
     row.area_id!==(selected?data.area:null)||!zoneLabelSet(row.labels,selected?['direct_fixture_zone']:[])||
     row.hidden_by!==null||row.disabled_by!==null||row.name!==name||row.state!==state||row.device_class!==kind||row.unit_of_measurement!==unit)return null;
  identities.add(row.registry_id);
 }
 return Object.freeze(value.rows.map(row=>Object.freeze({...row,labels:Object.freeze([...row.labels])})));
}
function directStyxHumidityRegistry(rows,seed){
 if(!Array.isArray(rows)||rows.length>8192||!Array.isArray(seed)||seed.length!==4)return false;
 return seed.every(expected=>{
  const matches=rows.filter(row=>row?.entity_id===expected.entity_id||row?.id===expected.registry_id||(row?.platform==='protocol_test'&&row?.unique_id===expected.unique_id));
  if(matches.length!==1)return false;
  const actual=matches[0];return actual.entity_id===expected.entity_id&&actual.id===expected.registry_id&&actual.unique_id===expected.unique_id&&actual.platform===expected.platform&&
   actual.area_id===expected.area_id&&zoneLabelSet(actual.labels,expected.labels)&&actual.hidden_by===null&&actual.disabled_by===null&&actual.name===expected.name;
 });
}
function directStyxHumidityStateWitness(v,seed){
 const states=v?.host?.hass?.states;
 if(!states||typeof states!=='object'||!Array.isArray(seed)||seed.length!==4)return false;
 return seed.every(expected=>{
  const state=Object.getOwnPropertyDescriptor(states,expected.entity_id)?.value,attrs=state?.attributes;
  return state?.entity_id===expected.entity_id&&state.state===expected.state&&attrs?.device_class===expected.device_class&&
   attrs.unit_of_measurement===expected.unit_of_measurement&&attrs.friendly_name===expected.name;
 });
}
// M5. One complete admitted zone, no Atlas or native API. The extra modules
// below are the existing direct imports and two deliberate projection reads.
function selectedEffect(domain,current=false){
 const {isDeepStrictEqual:same}=require('node:util'),hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
 assert(['light','switch'].includes(domain));
 const historicalSources=[
  ['stock-brain.js','bcd8c9107d4de0d0b74e4b1be601626345deb548b9bf899987628784ed70b4a4'],
  ['stock-brain-motion.js','4935092af60cf406f48e333fb7e6a55429d2c3ff182ce585acdcef65c89f7c29'],
  ['stock-scene-preview.js','85d7c108a42abfa8dedbbb4be37633a5ee8f8938dc278b355075c1119f7ff044'],
  ['app-panel/brain-v7.js','9108269cd6f16515ad638a6bb6871ed8bb13aca03cc1239a41473a1ca99df3a1'],
  ['app-panel/brain-scene-v5.js','fb03391ee4da1aece8853145278f29ba59906938b56b0d551513cc3ac9b195b5'],
  ['stock-brain-rule-projection.js','f43c3782afc0467c1424c5c1a619454bc7f3c85b528d6217b33859123fc0f40c','m5-rule'],
  ['stock-brain-trace-projection.js','9eec92f33739099619b4735dd48193e9521328f99c305b62200461f804b4eeff','m5-trace']
 ];
 const historicalBase=[['workspace.js','385e602361ae23d7defacb4288f0e9f411e606d94b8e138d4ffae5eb11d8c380'],
  ['stock-habitus-inventory.js','8c1bd8351ffaf8aaba2b1f5aaf1dcbccfb5d885cfcff23ce42551aa293c130a1']];
 const sources=current?historicalSources.map(([name,,phase])=>[name,currentMiniPinSource[name].sha256,phase]):historicalSources,
  base=current?historicalBase.map(([name])=>[name,currentMiniPinSource[name].sha256]):historicalBase;
 // The current Mini already imports these five original modules in this
 // same exact frame. The deliberate Rule and Trace imports remain separate.
 const modules=new Map(sources.filter(([, ,stage])=>!current||!!stage).map(([name,sha,stage='m5-zone'])=>['assets/'+name,{sha,stage}]));
 const rule='automation.direct_effect',key='direct_effect',motion='binary_sensor.direct_fixture_motion',
  timer='timer.direct_effect',output=domain+'.direct_effect_output',ids={rule,motion,timer,output};
 const config={id:key,alias:'Direct Effect',mode:'single',triggers:[{trigger:'state',entity_id:motion,from:'off',to:'on'}],
  actions:[{action:'timer.start',target:{entity_id:timer}},{action:domain+'.turn_on',target:{entity_id:output}}]};
 const wires=new Map(),reads=['automation/config','trace/list','trace/get'];
 let seed,run,until,stamp,done=0;
 function registry(rows,proof,area){
  if(!editorExact(proof,Object.values(ids))||proof[rule]?.uid!==key||proof[rule]?.platform!=='automation'||
     proof[timer]?.platform!=='timer'||proof[output]?.uid!=='direct_effect_output'||proof[motion]?.uid!=='direct_fixture_motion')return false;
  return Object.values(ids).every(id=>{
   const r=proof[id],hits=rows.filter(x=>x?.entity_id===id||x?.id===r.registry),x=hits[0];
   return hits.length===1&&/^[a-f0-9]{32}$/.test(r.registry)&&x.id===r.registry&&x.entity_id===id&&x.platform===r.platform&&
    !!r.uid&&x.unique_id===r.uid&&x.hidden_by===null&&x.disabled_by===null&&x.area_id===area&&same(x.labels,['direct_fixture_zone']);
  });
 }
 function permit(r,raw,stage,proof,seen){
  const i=wires.size;
  if(!seed||!proof||i>=3||done!==i||r.type!==reads[i]||stage!==(i<2?'m5-rule':'m5-trace')||
     !Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw)return false;
  const exact=i===0?{entity_id:rule}:{domain:'automation',item_id:key,...(i===2?{run_id:run}: {})};
  if(!same(r,{type:r.type,id:r.id,...exact}))return false;
  wires.set(r.id,i);seen.add(r.id);return true;
 }
 function reply(row){
  const i=wires.get(row.id),x=row.result;
  if(i!==done||!editorExact(row,['type','id','success','result'])||row.type!=='result'||row.success!==true)return false;
  if(i===0&&!same(x,{config}))return false;
  if(i===1){
   if(!Array.isArray(x)||x.length!==1||x[0]?.domain!=='automation'||x[0].item_id!==key||
      x[0].state!=='stopped'||x[0].run_id!==seed.run)return false;
   run=x[0].run_id;stamp=x[0].timestamp;
   until=Date.parse(stamp?.finish)+15000;
   if(!(until>Date.now()&&until<=Date.now()+15000))return false;
  }
  if(i===2&&(x?.run_id!==run||x.domain!=='automation'||x.item_id!==key||x.state!=='stopped'||
    !same(x.timestamp,stamp)||Date.now()>=until||x.script_execution!=='finished'||x.last_step!=='action/1'||!same(x.config,config)||
    !same(x.context,{id:seed.context,parent_id:seed.parent,user_id:null})||
    x.trace?.['trigger/0']?.[0]?.changed_variables?.trigger?.to_state?.context?.id!==seed.parent||
    !same(Object.keys(x.trace).sort(),['action/0','action/1','trigger/0'])))return false;
  if(i===2){
   const first=x.trace['trigger/0'],f=first[0]?.changed_variables?.trigger;
   if(!Array.isArray(first)||first.length!==1||first[0].path!=='trigger/0'||f.platform!=='state'||f.entity_id!==motion||
      f.from_state?.entity_id!==motion||f.to_state?.entity_id!==motion||f.from_state.state!=='off'||f.to_state.state!=='on')return false;
   for(const [j,{action,target}] of config.actions.entries()){
    const path='action/'+j,rows=x.trace[path],[domain,service]=action.split('.');
    if(!Array.isArray(rows)||rows.length!==1||rows[0]?.path!==path||Object.hasOwn(rows[0],'error')||
       ![target,{entity_id:[target.entity_id]}].some(t=>same(rows[0].result,
        {running_script:false,params:{domain,service,service_data:{},target:t}})))return false;
   }
  }
  done++;return true;
 }
 return {domain,ids,modules,hash,wires,reads,registry,permit,reply,
  preflight(){for(const [name,sha] of [...base,...sources])assert.equal(hash(require('node:fs').readFileSync(path.join(root,'pilotsuite/pilotsuite/web',name))),sha,name);},
  bind(value){
   assert(!seed&&editorExact(value,['run','context','parent','end'])&&/^[a-f0-9]{32}$/.test(value.run)&&
    value.context&&value.parent&&value.context!==value.parent&&Date.parse(value.end)>Date.now());
   seed=Object.freeze(value);
  },
  get seed(){return seed;},get until(){return until;},get done(){return done;}
 };
}

// Run inside the actual App frame. Require positive interior stroke geometry
// inside the clipped frame and host viewport. No claim about unobscured pixels.
function effectFrame({panel,button,ids,anchor,seed,mode,other,until}){
 const {rule,motion,timer,output}=ids,root=panel.closest('.ps-stock-brain-workspace');
 if(!(Date.now()<until)||!root?.isConnected||panel.ownerDocument!==document||panel.dataset.brainLevel!=='rule'||document.hidden||
    location.hash!=='#ps-native-brain'||history.state?.psNativeSensor?.anchor!==anchor||
    !button?.isConnected||!root.contains(button)||button.disabled)return false;
 const stage=panel.querySelector(':scope > .brain-figure'),svg=stage?.querySelector(':scope > svg.brain-drawing'),
  regions=stage?.querySelector(':scope > .native-brain-markers'),detail=button.closest('section[aria-label="Direkt gelesene Regelspur"]');
 if(!svg||!regions||!detail||detail.parentElement!==root||detail.hidden||detail.querySelector('h3')?.textContent!=='Direct Effect'||
    !detail.innerText.includes('Konfigurierte Regel beim Lesen bestätigt.'))return false;
 const expected=[[motion,rule],[rule,'branch:action/0'],['branch:action/0',timer],[rule,'branch:action/1'],['branch:action/1',output]];
 const pins=[...regions.children],paths=[...svg.querySelectorAll('path[data-brain-edge-from][data-brain-edge-to]')];
 for(const id of new Set(expected.flat())){
  const nodes=pins.filter(n=>n.dataset.brainKey===id);
  if(nodes.length!==1||!nodes[0].isConnected||nodes[0].ownerDocument!==document||nodes[0].parentElement!==regions||
     !nodes[0].matches('button.brain-region'))return false;
 }
 const note=root.querySelectorAll('[data-brain-current-stock-effect]'),live=mode==='current';
 if(document.querySelectorAll('.brain-current-effect-path').length!==(live?5:0)||note.length!==Number(live)||
    panel.querySelector('.brain-verified-live,.brain-running-path,.brain-timer-active'))return false;
 if(live&&(!detail.contains(note[0])||!note[0].getClientRects().length||note[0].getAttribute('role')!=='status'||
    note[0].innerText!=='Regel beendet · aktueller HA-Nachlauf und eingeschaltetes Ziel im selben Laufkontext gemeldet. Keine bestätigte physische Gerätewirkung.'))return false;
 const states=parent.document.querySelector('home-assistant')?.hass?.states;
 const inRun=id=>states?.[id]?.context?.id===seed.context&&states[id].context.parent_id===seed.parent&&states[id].context.user_id===null;
 if(!inRun(rule)||states[rule].attributes.current!==0||states[motion]?.context?.id!==seed.parent||states[motion].state!=='on'||
    states[output]?.state!=='on'||(other?states[output].context.id!==other:!inRun(output)))return false;
 if(mode==='finished'){
  if(states[timer]?.state!=='idle'||Date.now()<Date.parse(seed.end))return false;
 }else if(!inRun(timer)||states[timer].state!=='active'||states[timer].attributes.finishes_at!==seed.end||
   Date.now()>=Date.parse(seed.end))return false;
 if(mode==='configured')return !detail.innerText.includes('Historische Regelspur')&&
   !panel.querySelector('.brain-verified-history,.brain-resolved-target')&&paths.length>0&&
   paths.every(path=>path.classList.contains('brain-configured-edge')&&expected.some(([a,b])=>
    a===path.dataset.brainEdgeFrom&&b===path.dataset.brainEdgeTo));
 if(!paths.every(q=>expected.some(([a,b])=>q.dataset.brainEdgeFrom===a&&q.dataset.brainEdgeTo===b))||
    !detail.innerText.includes('Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.')||
    (live&&paths.length!==5))return false;
 // At retirement, neutral short links may be omitted by the real painter.
 const previous=['brain-verified-history','brain-configured-edge','brain-configured-edge','brain-verified-history','brain-resolved-target'];
 function inside(n,x,y){
  const win=n.ownerDocument.defaultView;
  if(!(x>0&&x<win.innerWidth&&y>0&&y<win.innerHeight))return false;
  for(let a=n;a;a=a.parentElement||a.getRootNode().host){
   const style=win.getComputedStyle(a),r=a.getBoundingClientRect();
   if(!a.isConnected||style.visibility!=='visible'||style.display==='none'||!(Number(style.opacity)>0)||
     style.clipPath&&style.clipPath!=='none'||style.maskImage&&style.maskImage!=='none')return false;
   if((a===stage||a===svg||style.overflowX!=='visible')&&!(x>r.left&&x<r.right)||
      (a===stage||a===svg||style.overflowY!=='visible')&&!(y>r.top&&y<r.bottom))return false;
  }
  return true;
 }
 const host=window.frameElement,box=host.getBoundingClientRect();
 for(const [i,[a,b]] of expected.entries()){
  const pair=paths.filter(q=>q.dataset.brainEdgeFrom===a&&q.dataset.brainEdgeTo===b);
  if(!live&&!pair.length&&previous[i]!=='brain-verified-history')continue;
  if(pair.length!==1||!pair[0].classList.contains(live?'brain-current-effect-path':previous[i]))return false;
  if(!live)continue;
  const path=pair[0],style=getComputedStyle(path),length=path.getTotalLength(),matrix=path.getScreenCTM();
  if(!Number.isFinite(length)||length<=0||!matrix||!path.getAttribute('d')||!Number.isFinite(matrix.a*matrix.d-matrix.b*matrix.c)||
     matrix.a*matrix.d===matrix.b*matrix.c||['none','transparent','rgba(0, 0, 0, 0)'].includes(style.stroke)||
     !(parseFloat(style.strokeWidth)>0&&parseFloat(style.strokeOpacity)>0))return false;
  if(!Array.from({length:15},(_,j)=>path.getPointAtLength(length*(j+1)/16).matrixTransform(matrix)).some(({x,y})=>
    inside(path,x,y)&&inside(host,box.left+host.clientLeft+x,box.top+host.clientTop+y)))return false;
 }
 return true;
}

// Exact separate P1 navigation fixture; current private test package pins
// bind the App identity generated from reviewed source aac6c127df7987bd419086943ef011fc8918f375.
const zoneBCrosslinks=process.argv.includes('--zone-b-crosslinks');
const zoneBOriginalRepeat=process.argv.includes('--zone-b-original-repeat');
const zoneBConditionOriginal=process.argv.includes('--zone-b-condition-original');
const zoneBJourney=process.argv.includes('--zone-b-journey')||zoneBCrosslinks||zoneBOriginalRepeat||zoneBConditionOriginal;
const journeyConditionMode='--zone-b-condition-original',journeyConditionKey='fixture_journey_rule_b',
 journeyConditionModule='assets/stock-brain-rule-projection.js',
 journeyConditionPin=Object.freeze({bytes:27329,sha256:'6315a958047db3676a41e9907f0a51f457a1cde58cd6e586265da54473a2dbb1'});
const journeyConditionConfig=Object.freeze({id:journeyConditionKey,alias:'Route journey B rule fixture',mode:'single',
 triggers:[{trigger:'state',entity_id:'binary_sensor.direct_journey_presence_b',from:'on',to:'off'}],
 conditions:[{condition:'state',entity_id:'light.direct_journey_light_b',state:'off'}],
 actions:[{action:'light.turn_on',target:{entity_id:'light.direct_journey_light_b'}}]});
function journeyConditionSeed(value,journey){
 return editorExact(value,['entity','registry','id','platform','area','tag'])&&value.entity===journey.rule&&
  value.id===journeyConditionKey&&value.platform==='automation'&&value.area===journey.area&&value.tag===journey.tag&&
  /^[a-f0-9]{32}$/.test(value.registry)&&value.registry!==journey.registry;
}
function journeyConditionEntry(value,seed){
 return !!seed&&value?.entity_id===seed.entity&&value.id===seed.registry&&value.unique_id===seed.id&&
  value.platform===seed.platform&&value.area_id===seed.area&&value.hidden_by===null&&value.disabled_by===null&&zoneLabelSet(value.labels,[seed.tag]);
}
function journeyConditionReader(seed){
 const {isDeepStrictEqual:same}=require('node:util'),types=['automation/config','trace/list','config/entity_registry/get'];
 const wires=new Map();let done=0;
 return {
  wires,types,get done(){return done;},
  permit(r,raw,phase,proof,seen){
   const i=wires.size;
   if(!seed||!proof||i>=3||done!==i||r?.type!==types[i]||phase!==(i===2?'journey-condition-original':'journey-condition-read')||
      !Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw)return false;
   const body=i===1?{domain:'automation',item_id:seed.id}:{entity_id:seed.entity};
   if(!same(r,{id:r.id,type:r.type,...body}))return false;
   wires.set(r.id,i);seen.add(r.id);return true;
  },
  reply(row,phase){
   const i=wires.get(row?.id);
   if(i===undefined||i!==done||phase!==(i===2?'journey-condition-original':'journey-condition-read')||
      !editorExact(row,['type','id','success','result'])||row.type!=='result'||row.success!==true)return false;
   if(!(i===0?same(row.result,{config:journeyConditionConfig}):i===1?same(row.result,[]):journeyConditionEntry(row.result,seed)))return false;
   done++;return true;
  }
 };
}
const journeyModalCount=zoneBOriginalRepeat?2:1,journeyProofs=1+journeyModalCount;
const journeyAssetPins=new Map(Object.entries({"assets/stock-brain.js":{"bytes":170357,"sha256":"2cc3fb3fc502786f1c7fec756104aae39ab93b5b0be494124336ced5de1c1337"},"assets/app-panel/brain-scene-v5.js":{"bytes":99479,"sha256":"54eaec470296ebfd1946ec142cb3f6ef8e70c46d2db3c903a361d4ad983e8043"},"assets/stock-brain-motion.js":{"bytes":17677,"sha256":"8e0c81a3958ee30a42c5e10139625a71a32f990dfb51eb2d5ddd07ebac696a3d"},"assets/stock-scene-preview.js":{"bytes":66084,"sha256":"4a285b5c592cae10eec730eb84799d2755a107da059e57afd0398bd6f0ec776a"},"assets/app-panel/brain-v7.js":{"bytes":508816,"sha256":"87c2cc23f71003878101fcb17d945517e35faf5b2ecbbdb7929d3c1c12647704"},"assets/app-panel/zone-v27.js":{"bytes":1329841,"sha256":"92d6af224abff0886b33446fabe72aaed6c88c59e9c4abc2f8973d8c2434884f"},"assets/app-panel/brain-anatomy-preferences-v1.js":{"bytes":6189,"sha256":"46cc5e2ec36006baa809d0e3ccb822d56d26468cde6f6e19dced8422012bf17a"},"assets/app-panel/brain-anatomy-slots-v1.js":{"bytes":3663,"sha256":"69ee0db199a50588bb38fbb0202d6939a5336ee4df85035a669159f78554f4e7"},"assets/app-panel/brain-anatomy-renderer-v1.js":{"bytes":55795,"sha256":"434a068b9c88786e21648399bf1cc85d82bc7522c1c997ebedd9fbeb905538fc"},"assets/app-panel/brain-anatomy-paint-v1.js":{"bytes":2521,"sha256":"ea0ae9238a98b01c0ff1b98c65a7bb6cdca453d021344731d30e457afbee791e"}}));
const journeyMetadataPin=Object.freeze({"bytes":2692,"sha256":"ceedc98fc666f9a9ea5bb1aa06cb33e4d25ab83fdf8e68f3e071806c0a07cd96"});
// Exact two-root Core fixture. Bind geometry only to the same already ACKed
// stock Registry, not a zone name, generated ordering, or a second read.
const journeyMetadata='assets/app-panel/brain-anatomy-segments-v1.json',
 journeySlots='assets/app-panel/brain-anatomy-slots-v1.js',journeyHelper='assets/app-panel/zone-v27.js',
 journeyStages=Object.freeze(['journey-brain','journey-back-brain']),
 journeyMiniStages=Object.freeze(['journey-select','journey-crosslink-select','journey-crosslink-zone','journey-crosslink-back-zone',
  'journey-rules-crosslink-zone','journey-rules-crosslink-back-zone',...(zoneBConditionOriginal?['journey-condition-back-zone']:[])]),
 journeyMasks=Object.freeze([4733,3458]),
 journeyUnionPins=Object.freeze({4733:[722904,336816,'88eeedf21e36d815d23059eb9ca5a98869930086b96b7f138284efa7325e88b4','47537efeb141fa60fe99a99bf0c239b5418b017f5bf05863997fc1ca682271cc'],3458:[620808,285744,'772edc2a5e21722e5eefeed633b5d2aa6a2082982c92536b47a30a0496e7f5d6','05e9fefccc814b57829105feec21fdc192b49ac8e1de54e40f7daa701567382c']});
function journeyR48Plan(rows,data,journey,atlas,palette){
 try{
  if(!Array.isArray(rows)||rows.length>8192)return null;
  const roots=rows.filter(r=>Array.isArray(r?.labels)&&r.labels.includes('habitus_zone'));
  const specs=[[data.anchor,data.area,'direct_fixture_zone'],[journey.anchor,journey.area,journey.tag]];
  if(roots.length!==2||new Set(specs.map(x=>x[0])).size!==2||new Set(specs.map(x=>x[1])).size!==2)return null;
  const admitted=specs.map(([entity,area,tag])=>{
   const r=roots.find(x=>x?.entity_id===entity);
   if(!r||r.platform!=='protocol_test'||!/^[a-f0-9]{32}$/.test(r.id??'')||rows.filter(x=>x?.id===r.id||x?.entity_id===entity).length!==1||
      r.area_id!==area||r.hidden_by!==null||r.disabled_by!==null||!Array.isArray(r.labels)||
      r.labels.length!==2||!r.labels.includes(tag)||!r.labels.includes('habitus_zone'))throw Error('journey registry root');
   return {entity,id:r.id};
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const slot=admitted.findIndex(r=>r.entity===journey.anchor),mask=journeyMasks[slot],pin=journeyUnionPins[mask];
  if(!pin||admitted[0].id===admitted[1].id)return null;
  const color=palette.find(row=>row.id===slot)?.color;
  if(typeof color!=='string'||!/^#[a-f0-9]{6}$/i.test(color))return null;
  const views=Array.from({length:13},(_,i)=>'slot-'+i).filter((_,i)=>mask&(1<<i));
  // Lane5 independently reviewed the packed union buffers; retain the
  // conservative same union closure fit test, not a product-generated proof.
  const [vertexBytes,indexBytes,vertexSHA,indexSHA]=pin,
   vertices=Float32Array.from(views.flatMap(name=>Array.from(atlas.views.get(name).vertices))),
   selected={name:'union-'+mask,vertices,vertexBytes,indexBytes,vertexSHA,indexSHA,expected:[[4,5123,indexBytes/2,0]]};
  const geometry=new Set(['overview',...views].flatMap(view=>Object.keys(atlas.manifest.views[view].files).map(file=>'assets/app-panel/'+file)));
  if(geometry.size!==3*(1+views.length))return null;
  return {slot,mask,color,selected,geometry};
 }catch{return null;}
}
function journeyMiniGeometry(plan){return [...plan.geometry].filter(path=>!path.includes('brain-volume-r48-v1-overview.'));}
function journeyR48Offer(path,stage,plan,geometryPins,counts){
 const original=path===journeyHelper,metadata=path===journeyMetadata,module=journeyAssetPins.get(path),geometry=geometryPins.get(path),
  mini=journeyMiniStages.includes(stage);
 if(!plan||!(original?stage==='journey-original':journeyStages.includes(stage)||mini))return null;
 if(geometry&&!(mini?journeyMiniGeometry(plan).includes(path):plan.geometry.has(path)))return null;
 if(!module&&!metadata&&!geometry)return null;
 if(module&&stage!=='journey-brain'&&stage!=='journey-select'&&!original)return null;
 const pin=module??(metadata?journeyMetadataPin:geometry),key=(module?'module':stage)+'|'+path,count=counts.get(key)??0;
 const limit=metadata?!mini&&[...plan.geometry].every(url=>counts.get(stage+'|'+url)===1)?3:2:module&&path===journeySlots?2:1;
 return count<limit?{pin,key,count}:null;
}
function journeyR48Audit(plan,counts,miniPhases=[]){
 if(!plan||!Array.isArray(miniPhases)||new Set(miniPhases).size!==miniPhases.length||miniPhases.some(phase=>!journeyMiniStages.includes(phase)))return false;
 for(const path of journeyAssetPins.keys()){
  const n=counts.get('module|'+path);
  if(path===journeySlots?n!==1&&n!==2:n!==1)return false;
 }
 for(const stage of journeyStages){
  // Exact assets must have been requested in each actual selected mount.
  for(const path of plan.geometry)if(counts.get(stage+'|'+path)!==1)return false;
  const n=counts.get(stage+'|'+journeyMetadata)??0;
  if(n<1||n>3)return false;
 }
 for(const stage of miniPhases){
  for(const path of journeyMiniGeometry(plan))if(counts.get(stage+'|'+path)!==1)return false;
  const n=counts.get(stage+'|'+journeyMetadata)??0;if(n<1||n>2)return false;
 }
 return true;
}
// Explicit current singleton recipe. Historical mode pins and phases stay unchanged.
// Exact public-equivalent base 11ed89b1293d1e90eec151e3898f4d009a8ad3f4
// with reviewed Brain startup correction; package generation must independently
// match these fixed bytes, never a dynamic source repin.
const currentMiniPinSource=Object.freeze({"workspace.js":{"bytes":864336,"sha256":"e957b5f147844bb5d354772e638438819d21b3181b05efed5738141fdbde9f9f"},"stock-habitus-inventory.js":{"bytes":141377,"sha256":"1afbe96c07fcc8d4da89a905996f4828ec3fd5e7201e2da405c4773a2c7540c0"},"stock-brain.js":{"bytes":170357,"sha256":"2cc3fb3fc502786f1c7fec756104aae39ab93b5b0be494124336ced5de1c1337"},"app-panel/brain-scene-v5.js":{"bytes":99479,"sha256":"54eaec470296ebfd1946ec142cb3f6ef8e70c46d2db3c903a361d4ad983e8043"},"stock-brain-motion.js":{"bytes":17677,"sha256":"8e0c81a3958ee30a42c5e10139625a71a32f990dfb51eb2d5ddd07ebac696a3d"},"stock-scene-preview.js":{"bytes":66084,"sha256":"4a285b5c592cae10eec730eb84799d2755a107da059e57afd0398bd6f0ec776a"},"app-panel/brain-v7.js":{"bytes":508816,"sha256":"87c2cc23f71003878101fcb17d945517e35faf5b2ecbbdb7929d3c1c12647704"},"app-panel/brain-anatomy-preferences-v1.js":{"bytes":6189,"sha256":"46cc5e2ec36006baa809d0e3ccb822d56d26468cde6f6e19dced8422012bf17a"},"app-panel/brain-anatomy-slots-v1.js":{"bytes":3663,"sha256":"69ee0db199a50588bb38fbb0202d6939a5336ee4df85035a669159f78554f4e7"},"app-panel/brain-anatomy-renderer-v1.js":{"bytes":55795,"sha256":"434a068b9c88786e21648399bf1cc85d82bc7522c1c997ebedd9fbeb905538fc"},"app-panel/brain-anatomy-paint-v1.js":{"bytes":2521,"sha256":"ea0ae9238a98b01c0ff1b98c65a7bb6cdca453d021344731d30e457afbee791e"},"app-panel/brain-anatomy-segments-v1.json":{"bytes":2692,"sha256":"ceedc98fc666f9a9ea5bb1aa06cb33e4d25ab83fdf8e68f3e071806c0a07cd96"},"app-panel/brain-volume-r48-v1-manifest.json":{"bytes":9737,"sha256":"e0e3b8991b80c711c8542e8c59aac8bdb49e0fbce0cbcd9fb29487fea0092a20"},"app-panel/zone-v27.js":{"bytes":1329841,"sha256":"92d6af224abff0886b33446fabe72aaed6c88c59e9c4abc2f8973d8c2434884f"},"stock-brain-rule-projection.js":{"bytes":27329,"sha256":"6315a958047db3676a41e9907f0a51f457a1cde58cd6e586265da54473a2dbb1"},"stock-brain-trace-projection.js":{"bytes":46114,"sha256":"ad0935e9894b44b997cdaa6a26b4fe903a11105c7da9cad0e81199341d4c8c5b"}});
const currentMiniModules=new Map(["stock-brain.js","app-panel/brain-scene-v5.js","stock-brain-motion.js","stock-scene-preview.js","app-panel/brain-v7.js","app-panel/brain-anatomy-preferences-v1.js","app-panel/brain-anatomy-slots-v1.js","app-panel/brain-anatomy-renderer-v1.js","app-panel/brain-anatomy-paint-v1.js"].map(name=>['assets/'+name,currentMiniPinSource[name]]));
const currentMiniMeta='assets/app-panel/brain-anatomy-segments-v1.json';
const currentMiniGeometry=new Map(Object.entries({"brain-volume-r48-v1-overview.vertices.bin":{"sha256":"96972d4fd20bcdc8d17267868c5c3e34b00ba9d588d42e866087de454a20b374","bytes":819624},"brain-volume-r48-v1-overview.indices.bin":{"sha256":"b8f93075fa47644f3845294d6872e364280c1279b139d504b7d481c1c431dfff","bytes":409860},"brain-volume-r48-v1-overview.ranges.json":{"sha256":"6c1b6574e9f0c171de78bbf4a1766c0330b97d26cdc094dbb5b66697e662e3eb","bytes":914}}).map(([name,pin])=>['assets/app-panel/'+name,pin]));
const currentMiniScenePath='assets/stock-scene-preview.js',currentMiniStage='stock-main-current-mini',
 currentObservationReturnStage='stock-main-current-observation-return-mini';
// Exact local code import after the deliberately opened current Temperature
// card. This is not a Recorder query or a new general asset namespace.
function currentTemperatureHistoryOffer({enabled,path,stage,method,sameFrame,hasBody,redirected,count,ownerCurrent,cardCurrent}){
 return enabled===true&&path===observationAssetPath&&stage==='stock-main-selection'&&method==='GET'&&sameFrame===true&&
  hasBody===false&&redirected===false&&count===0&&ownerCurrent===true&&cardCurrent===true?currentObservationAssetPin:null;
}
// Only the exact current argv forms at their supported browser widths.
// Singleton/switch allow both widths, stock label Settings only 1280.
// They already open the real selected Temperature card; this changes only
// which fixture uses the existing one local history-module witness.
function additionalCurrentTemperatureHistoryMode(args,width){
 if(![320,1280].includes(width)||!Array.isArray(args)||args[0]!=='--main-app')return false;
 return args.length===2&&args[1]==='--current-mini-stock'||
  args.length===3&&args[1]==='--brain-effect-switch'&&args[2]==='--current-mini-stock'||
  width===1280&&args.length===3&&['--zone-label-original','--zone-label-save'].includes(args[1])&&args[2]==='--current-mini-stock';
}
function currentTemperatureHistoryBody(pin,body,status){
 return pin===currentObservationAssetPin&&status===200&&body.length===pin.bytes&&require('node:crypto').createHash('sha256').update(body).digest('hex')===pin.sha256;
}
function currentTemperatureRegistry(rows,data){
 if(!Array.isArray(rows)||rows.length>8192)return null;
 const matching=rows.filter(row=>row?.entity_id===data.temperature),row=matching[0];
 if(matching.length!==1||row.platform!=='protocol_test'||row.unique_id!=='direct_fixture_temperature'||
    !/^[a-f0-9]{32}$/.test(row.id??'')||rows.filter(v=>v?.id===row.id).length!==1||row.area_id!==data.area||
    row.hidden_by!==null||row.disabled_by!==null||!Array.isArray(row.labels)||row.labels.length!==1||row.labels[0]!=='direct_fixture_zone')return null;
 return Object.freeze({id:row.id,entity:row.entity_id,uid:row.unique_id});
}
function currentTemperatureCardWitness(el,{anchor,entity}){
 const doc=el.ownerDocument,card=el.parentElement,section=card?.closest('#ps-native-workspace > section.panel.ps-stock-inventory'),
  title=section?.querySelector('[data-ps-stock-zone-title="true"]'),zone=title?.parentElement?.parentElement,code=card?.querySelector(':scope > code');
 const g={hits:0,trusted:false,current:()=>g.hits===1&&g.trusted&&physical()&&card.open===true&&
  card.querySelectorAll('[data-ps-stock-sensor-history]').length===1,stop:()=>el.removeEventListener('click',click,true)};
 const physical=()=>{
  const state=doc.defaultView.history.state;
  return doc.visibilityState==='visible'&&doc.defaultView.location.hash==='#ps-native-zones'&&state?.psNativeZone?.anchor===anchor&&state.psNativeZone.room==null&&
   el.isConnected&&card?.isConnected&&section?.isConnected&&zone?.isConnected&&zone.open===true&&zone.contains(card)&&section.contains(zone)&&
   el.ownerDocument===doc&&card.ownerDocument===doc&&el.parentElement===card&&card.querySelector(':scope > summary')===el&&
   code?.parentElement===card&&code.textContent===entity&&section.querySelectorAll('[data-ps-stock-zone-title="true"]').length===1&&
   [...section.querySelectorAll('li > details')].filter(row=>row.querySelector(':scope > code')?.textContent===entity).length===1&&
   [el,card,zone,section].every(node=>{const style=doc.defaultView.getComputedStyle(node);return !node.hidden&&!node.inert&&
    !node.closest('[hidden],[aria-hidden="true"]')&&style.display!=='none'&&style.visibility==='visible'&&
    [...node.getClientRects()].some(rect=>rect.width>0&&rect.height>0);});
 };
 function click(event){g.hits++;g.trusted=g.hits===1&&event.isTrusted===true&&event.currentTarget===el&&event.composedPath().includes(el)&&physical()&&card.open===false;}
 if(!physical()||card.open!==false)throw Error('Temperature card not current');
 el.addEventListener('click',click,true);return g;
}
function currentMiniRoot(rows,data){
 if(!Array.isArray(rows)||rows.length>8192)return null;
 const roots=rows.filter(r=>Array.isArray(r?.labels)&&r.labels.includes('habitus_zone'));
 const root=roots[0];
 if(roots.length!==1||root.entity_id!==data.anchor||root.platform!=='protocol_test'||root.unique_id!=='direct_fixture_presence'||
    !/^[a-f0-9]{32}$/.test(root.id??'')||rows.filter(r=>r?.entity_id===root.entity_id||r?.id===root.id).length!==1||
    root.area_id!==data.area||root.hidden_by!==null||root.disabled_by!==null||!zoneLabelSet(root.labels,['habitus_zone','direct_fixture_zone']))return null;
 return Object.freeze({id:root.id,entity:root.entity_id,uid:root.unique_id});
}
// The same immutable slots module is imported directly and by two static
// consumers. Routed WebKit provably requested it twice on the initial
// singleton Mini, as on the established M3/B fixture. No other module,
// phase, body, request identity or owner scope receives this exception.
const currentMiniSlots='assets/app-panel/brain-anatomy-slots-v1.js';
function currentMiniAssetLimit(path,phase){
 if(phase==='mini'&&currentMiniModules.has(path))return path===currentMiniSlots?2:1;
 if(!['mini','full-overview','full-zone','observation-return-mini'].includes(phase))return null;
 if(currentMiniGeometry.has(path))return 1;
 if(path===currentMiniMeta)return phase==='full-zone'?1:2;
 return null;
}
function currentMiniOffer(path,phase,counts){
 const limit=currentMiniAssetLimit(path,phase);
 if(limit===null)return null;
 const pin=currentMiniModules.get(path)??currentMiniGeometry.get(path)??currentMiniPinSource['app-panel/brain-anatomy-segments-v1.json'];
 if(!pin)return null;
 const key=phase+'|'+path,count=counts.get(key)??0;
 if(!Number.isSafeInteger(count)||count<0||count>=limit)return null;
 return {key,count,pin};
}
function currentMiniAudit(counts,phase){
 if(!['mini','full-overview','full-zone','observation-return-mini'].includes(phase))return false;
 const roster=new Map([...currentMiniGeometry].map(([path])=>[path,1]));
 if(phase==='mini')for(const [path] of currentMiniModules)roster.set(path,1);
 for(const [path,n] of roster){
  const count=counts.get(phase+'|'+path);
  if(phase==='mini'&&path===currentMiniSlots?count!==1&&count!==2:count!==n)return false;
 }
 const metadata=counts.get(phase+'|'+currentMiniMeta)??0;
 if(metadata<1||metadata>(phase==='full-zone'?1:2))return false;
 for(const [key,n] of counts){const i=key.indexOf('|');if(key.slice(0,i)===phase&&key.slice(i+1)!==currentMiniMeta&&!roster.has(key.slice(i+1)))return false;}
 return true;
}
// M6 read-only House overview: only the already-qualified genuine M3
// complete/partial seed. No new stock operation or synthetic device model.
function houseOverviewMode(args){
 return Array.isArray(args)&&args.length===3&&args[0]==='--main-app'&&
  ['--brain-complete','--brain-partial'].includes(args[1])&&args[2]==='--house-overview';
}
// Six report lines remain exact; this additional fixture expectation is
// the current navigation-only review surface, not a shutdown or click proof.
function houseReviewExpected(roots,affected){
 return Object.freeze({text:Object.freeze([
  'Haus verlassen · Ein-Meldungen prüfen',
  'Öffnet nur die jeweilige Zone. Dort kannst du bestätigte Geräte, ein vorhandenes Abschaltskript im HA-Original oder Szenen prüfen. Es wird nichts geschaltet.',
  affected?'Zonen mit lesbaren Ein-Meldungen: 2. Gemeinsam zugeordnete Schaltpunkte können mehrere Zonen betreffen.':
   'Keine Ein-Meldung unter den lesbaren Schaltpunkten. Unbekannte oder nicht gelesene Zustände bleiben offen.'
 ]),rows:Object.freeze(roots.map(row=>Object.freeze({anchor:row.entity,
  caption:affected?'Zone prüfen: '+row.name+' · 1 Ein gemeldet':''})))});
}
function houseOverviewSeed(rows,data,m3){
 if(!Array.isArray(rows)||rows.length>8192||!m3||!['complete','partial'].includes(m3.mode)||
    data.anchor!=='binary_sensor.direct_fixture_presence'||data.light!=='light.direct_fixture_light')return null;
 const roots=m3.roots,visible=roots.filter(row=>!row.hidden),tags=new Set(roots.map(row=>row.tag));
 if(roots.length!==(m3.mode==='complete'?13:14)||visible.length!==13||tags.size!==roots.length)return null;
 const actualRoots=rows.filter(row=>Array.isArray(row?.labels)&&row.labels.includes('habitus_zone'));
 if(actualRoots.length!==roots.length||!roots.every(root=>actualRoots.filter(row=>row.entity_id===root.entity&&row.id===root.registry_id).length===1))return null;
 const controls=rows.filter(row=>typeof row?.entity_id==='string'&&/^(?:light|switch)\./.test(row.entity_id)&&
  Array.isArray(row.labels)&&row.labels.some(tag=>tags.has(tag)));
 const [point]=controls;
 if(controls.length!==1||point.entity_id!==data.light||point.unique_id!=='direct_fixture_light'||point.platform!=='light'||
    point.area_id!==data.area||point.device_id!==null||point.hidden_by!==null||point.disabled_by!==null||
    !/^[a-f0-9]{32}$/.test(point.id??'')||rows.filter(row=>row?.entity_id===point.entity_id||row?.id===point.id).length!==1||
    !Array.isArray(point.labels)||point.labels.length!==1||point.labels[0]!=='direct_fixture_zone')return null;
 const present=visible.filter(row=>row.state==='on').length,absent=visible.filter(row=>row.state==='off').length,
  unknown=visible.filter(row=>row.state==='unavailable').length;
 if(present!==5||absent!==7||unknown!==1||!visible.some(row=>row.entity===data.anchor&&row.state==='on'&&row.tag==='direct_fixture_zone'))return null;
 const rootComplete=m3.mode==='complete';
 return Object.freeze({mode:m3.mode,declaredRoots:roots.length,rows:Object.freeze(visible.map(row=>Object.freeze({
  title:row.name+' · '+(row.state==='on'?'Anwesend':row.state==='off'?'Nicht anwesend':'Unbekannt'),
  line:'Schaltpunkte: 0 Ein · '+(row.entity===data.anchor?1:0)+' Aus · 0 Unbekannt'}))),
  text:Object.freeze(['Hausübersicht · beim Lesen gemeldet',
   'Präsenzsignale der sichtbaren Zonen: 5 aktiv · 7 inaktiv · 1 unbekannt.',
   'Schaltpunkte: 0 Ein · 1 Aus · 0 Unbekannt.',
   'Keine bestätigte HA-Gerätegruppierung. 1 Schaltpunkt ohne bestätigte Gerätezuordnung.',
   rootComplete?'Nicht gelesene direkt registrierte Schaltpunkte: 0.':
    'Zonenbestand nicht vollständig bestätigt. Umfang weiterer zugeordneter Schaltpunkte nicht bestimmbar.',
   'Nur aktuelle HA-Meldungen der zugeordneten Zonen. Kein Nachweis, dass das Haus leer oder ausgeschaltet ist; keine Szenenausführung geprüft.']),
  rootComplete,review:houseReviewExpected(visible,false)});
}
// Exact read-only DOM witness. Actual owner/frame and wire custody remains
// in the existing outer check(); this is not a new navigation or service.
function houseOverviewDOM(expected){
 try{
  const owner=document.querySelector('#ps-native-workspace'),sections=owner?.querySelectorAll(':scope > section.panel.ps-stock-inventory');
  if(sections?.length!==1||document.hidden||location.hash!=='#ps-native-zones'||
     history.state?.psNativeZone?.anchor!==null||history.state.psNativeZone.room!==null)return false;
  const section=sections[0],panels=section.querySelectorAll('[data-ps-stock-house-overview="true"]');
  if(panels.length!==1||section.querySelector('[data-ps-stock-selected-mini="true"],.ps-stock-brain-renderer'))return false;
  const panel=panels[0],content=panel.parentNode;
  const visible=node=>node.isConnected&&node.ownerDocument===document&&!node.hidden&&!node.inert&&
   node.getAttribute('aria-hidden')!=='true'&&getComputedStyle(node).display!=='none'&&getComputedStyle(node).visibility==='visible'&&
   [...node.getClientRects()].some(r=>Number.isFinite(r.width)&&Number.isFinite(r.height)&&r.width>0&&r.height>0);
  // Preserve all six original at-read texts and the same zone rows.
  // The seventh exact review surface may expose only the two known-on
  // navigation invitations, or hidden+disabled rows for all-off M3.
  const children=[...panel.children],review=children[expected.text.length],proof=expected.review;
  if(!visible(section)||!visible(panel)||!section.contains(panel)||
     children.length!==expected.text.length+1||!children.slice(0,expected.text.length).every((child,i)=>visible(child)&&child.textContent===expected.text[i])||
     !review||review.parentNode!==panel||review.getRootNode()!==document||review.getAttribute('data-ps-stock-house-review')!=='true'||
     !visible(review)||review.children.length!==4||!proof||!Array.isArray(proof.rows))return false;
  const [heading,note,status,list]=review.children;
  if(![heading,note,status].every((child,i)=>child.parentNode===review&&visible(child)&&child.textContent===proof.text[i])||
     heading.tagName!=='H3'||note.tagName!=='P'||status.tagName!=='P'||status.getAttribute('role')!=='status'||
     list.parentNode!==review||list.tagName!=='UL'||list.children.length!==proof.rows.length)return false;
  const affected=proof.rows.filter(row=>row.caption).length,observedButtons=[],seen=new Set();
  if(list.hidden!==(affected===0)||affected>0&&!visible(list))return false;
  for(const item of list.children){
   const button=item.children[0],anchor=button?.getAttribute('data-ps-stock-house-review-zone'),
    match=proof.rows.filter(row=>row.anchor===anchor),caption=match[0]?.caption;
   if(item.tagName!=='LI'||item.parentNode!==list||item.ownerDocument!==document||item.getRootNode()!==document||!item.isConnected||
      item.children.length!==1||!button||button.parentNode!==item||button.ownerDocument!==document||button.getRootNode()!==document||
      !button.isConnected||button.tagName!=='BUTTON'||button.type!=='button'||match.length!==1||seen.has(anchor)||
      button.textContent!==caption||button.getAttribute('aria-label')!==caption)return false;
   seen.add(anchor);observedButtons.push(button);
   if(caption){
    if(button.disabled||item.hidden||button.hidden||!visible(item)||!visible(button))return false;
   }else if(!item.hidden||!button.hidden||!button.disabled)return false;
  }
  const interactive=[...panel.querySelectorAll('button,a,input,select,textarea')];
  if(interactive.length!==observedButtons.length||interactive.some(button=>!observedButtons.includes(button))||
     seen.size!==proof.rows.length)return false;
  const observed=[...content.querySelectorAll(':scope > details')].map(zone=>{
   const title=zone.querySelector(':scope > summary > [data-ps-stock-zone-title="true"]'),
    line=zone.querySelector(':scope > summary > [data-ps-stock-house-zone="true"]');
   return title&&line&&visible(title)&&visible(line)?{title:title.textContent,line:line.textContent}:null;
  });
  return observed.length===expected.rows.length&&observed.every(row=>row&&expected.rows.filter(x=>x.title===row.title&&x.line===row.line).length===1)&&
   expected.rows.every(row=>observed.filter(x=>x.title===row.title&&x.line===row.line).length===1);
 }catch{return false;}
}
// House-only real synthetic device-order receipt. Full stock Registry and
// already-published host compact maps must agree; partial roster retains
// the same genuine relation but must not claim a grouped presentation.
const houseMixedOrderSpecs=Object.freeze([
 ['light','light','Direct Fixture Light','off',null,null,false],
 ['sensor','temperature','Direct Fixture Temperature','18.75','temperature','°C',false],
 ['sensor','order_battery','A Akku','100','battery','%',true],
 ['sensor','order_temperature','Y Temperatur','21','temperature','°C',true],
 ['media_player','order_media','Z Musik','paused',null,null,false],
 ['climate','order_climate','Z Thermostat','heat',null,null,false],
 ['camera','order_camera','B Kamera','idle',null,null,false]
].map(Object.freeze));
function houseMixedOrderSeed(data,mode){
 const value=data?.house_order,dev=value?.device;
 if(!['complete','partial'].includes(mode)||!editorExact(value,['mode','area','tag','device','members'])||value.mode!==mode||
    value.area!==data.area||typeof value.area!=='string'||!value.area||value.tag!=='direct_fixture_zone'||
    !editorExact(dev,['id','name','area_id','config_entry_id','identifier'])||typeof dev.id!=='string'||!/^[a-f0-9]{32}$/.test(dev.id)||
    dev.name!=='A Messgerät'||dev.area_id!==value.area||typeof dev.config_entry_id!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(dev.config_entry_id)||
    !zoneLabelSame(dev.identifier,['protocol_test','direct-house-order-fixture'])||!Array.isArray(value.members)||value.members.length!==7)return null;
 const keys=['entity_id','registry_id','unique_id','platform','area_id','labels','device_id','config_entry_id','name','state','device_class','unit_of_measurement'];
 const ids=new Set();
 for(const [i,[domain,suffix,name,state,kind,unit,grouped]] of houseMixedOrderSpecs.entries()){
  const row=value.members[i],uid='direct_fixture_'+suffix;
  if(!editorExact(row,keys)||row.entity_id!==domain+'.'+uid||row.unique_id!==uid||row.platform!==(i===0?'light':'protocol_test')||
     typeof row.registry_id!=='string'||!/^[a-f0-9]{32}$/.test(row.registry_id)||ids.has(row.registry_id)||row.area_id!==value.area||!zoneLabelSet(row.labels,[value.tag])||
     row.device_id!==(grouped?dev.id:null)||row.config_entry_id!==(grouped?dev.config_entry_id:null)||row.name!==name||row.state!==state||row.device_class!==kind||row.unit_of_measurement!==unit)return null;
  ids.add(row.registry_id);
 }
 if(value.members[0].entity_id!==data.light||value.members[1].entity_id!==data.temperature)return null;
 return Object.freeze({...value,device:Object.freeze({...dev,identifier:Object.freeze([...dev.identifier])}),
  members:Object.freeze(value.members.map(row=>Object.freeze({...row,labels:Object.freeze([...row.labels])})))});
}
function houseMixedOrderRegistry(rows,seed){
 if(!Array.isArray(rows)||rows.length>8192||!seed||rows.filter(row=>row?.device_id===seed.device.id).length!==2)return false;
 return seed.members.every(expected=>{
  const matches=rows.filter(row=>row?.entity_id===expected.entity_id||row?.id===expected.registry_id||(row?.platform===expected.platform&&row?.unique_id===expected.unique_id));
  if(matches.length!==1)return false;const r=matches[0];
  return r.entity_id===expected.entity_id&&r.id===expected.registry_id&&r.unique_id===expected.unique_id&&r.platform===expected.platform&&r.name===expected.name&&
   r.area_id===expected.area_id&&zoneLabelSet(r.labels,expected.labels)&&r.device_id===expected.device_id&&r.config_entry_id===expected.config_entry_id&&r.hidden_by===null&&r.disabled_by===null;
 });
}
function houseMixedOrderHostWitness(v,seed){
 const own=(object,key)=>object&&Object.getOwnPropertyDescriptor(object,key)?.value;
 const hass=v?.host?.hass,states=hass?.states,entities=hass?.entities,device=own(hass?.devices,seed.device.id);
 if(!states||!entities||!device||own(device,'id')!==seed.device.id||own(device,'disabled_by')!==null||own(device,'entry_type')!==null||
    (own(device,'name_by_user')??own(device,'name'))!==seed.device.name)return false;
 const deviceArea=own(device,'area_id'),configs=own(device,'config_entries');
 if(deviceArea!==undefined&&deviceArea!==seed.area||configs!==undefined&&(!Array.isArray(configs)||configs.length!==1||configs[0]!==seed.device.config_entry_id))return false;
 return seed.members.every(expected=>{
  const e=own(entities,expected.entity_id),state=own(states,expected.entity_id),attrs=state?.attributes,grouped=expected.device_id!==null;
  if(!e||own(e,'entity_id')!==expected.entity_id||((own(e,'device_id')??null)!==expected.device_id)||
     ['hidden','hidden_by','disabled','disabled_by'].some(k=>!!own(e,k)))return false;
  const platform=own(e,'platform'),labels=own(e,'labels'),id=own(e,'id');
  if(id!==undefined&&id!==expected.registry_id||((grouped||platform!==undefined)&&platform!==expected.platform)||
     ((grouped||labels!==undefined)&&(!Array.isArray(labels)||labels.length!==1||labels[0]!==seed.tag)))return false;
  return state?.entity_id===expected.entity_id&&state.state===expected.state&&attrs?.friendly_name===expected.name&&
   (attrs.device_class??null)===expected.device_class&&(attrs.unit_of_measurement??null)===expected.unit_of_measurement;
 });
}
// Mobile overview content sits beneath the App's open fixed navigation drawer.
// Close it through its one existing physical toggle before the content gesture.
// This fixture-only step never selects another view or requests new authority.
async function closeHouseMobileDrawer({appFrame,menu,sidebar,summary,operate,current}){
 const toggle=await menu.elementHandle();let selected=null;
 const route=()=>appFrame.evaluate(()=>({hash:location.hash,length:history.length,
  anchor:history.state?.psNativeZone?.anchor,room:history.state?.psNativeZone?.room}));
 const sameSummary=()=>summary.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document&&
   el.parentElement?.open===false&&el.parentElement.querySelector(':scope > summary')===el,selected);
 try{
  selected=await summary.elementHandle();assert(toggle&&selected&&typeof current==='function');
  const before=await route();assert(before.hash==='#ps-native-zones'&&Number.isSafeInteger(before.length)&&before.length>0&&before.anchor===null&&before.room===null);
  await current();
  assert.equal(await menu.count(),1);assert.equal(await menu.getAttribute('aria-expanded'),'true');
  assert.equal(await menu.innerText(),'Menü schließen');assert(await sidebar.isVisible());
  assert(await menu.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document&&
   el.parentElement===document.querySelector('aside#ps-sidebar')&&el.classList.contains('ps-menu-close'),toggle));
  assert(await sameSummary());
  await operate(menu);
  assert.equal(await menu.count(),1);assert.equal(await menu.getAttribute('aria-expanded'),'false');
  assert.equal(await menu.innerText(),'Menü öffnen');assert.equal(await sidebar.isVisible(),false);
  assert(await menu.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document&&
   el.parentElement===document.querySelector('.topbar')&&!el.classList.contains('ps-menu-close'),toggle));
  assert(await sameSummary());
  assert.deepEqual(await route(),before);await current();
 }finally{await Promise.allSettled([toggle?.dispose(),selected?.dispose()]);}
}
// The direct Zonen-Editor is a separate, initially closed native details.
// A sidebar drawer being open does not expose a link inside this branch.
async function openCurrentZoneLabelEditorBranch({branch,summary,link,operate,current}){
 await summary.waitFor({state:'visible'});
 assert.equal(await branch.count(),1);assert.equal(await summary.count(),1);assert.equal(await link.count(),1);
 assert.equal(await summary.innerText(),'Zonen-Editor');assert.equal(await link.isVisible(),false);
 const witness=await summary.evaluateHandle(el=>{
  const doc=el.ownerDocument,details=el.parentElement,nav=details?.parentElement;
  const links=[...details.children].filter(node=>node.matches('a[href="#ps-native-editor"]'));
  const link=links.length===1?links[0]:null;
  const current=()=>el.isConnected&&details.isConnected&&nav.isConnected&&link?.isConnected&&
   [el,details,nav,link].every(node=>node.ownerDocument===doc)&&nav===doc.querySelector('#ps-sidebar #ps-main-navigation')&&
   details.parentElement===nav&&details.classList.contains('ps-sidebar-zone-editor')&&el.parentElement===details&&
   details.querySelector(':scope > summary')===el&&el.textContent==='Zonen-Editor'&&link.parentElement===details&&
   details.querySelectorAll(':scope > a[href="#ps-native-editor"]').length===1&&link.matches('a[href="#ps-native-editor"]')&&
   link.textContent==='Geräte und Labels verwalten';
  const g={details,link,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',listen,true)};
  function listen(e){g.hits++;g.valid=e.isTrusted===true&&e.type==='click'&&e.currentTarget===el&&e.button===0&&
   !e.defaultPrevented&&e.composedPath().includes(el)&&e.composedPath().includes(details)&&
   el.getClientRects().length>0&&current()&&details.open===false;}
  el.addEventListener('click',listen,true);return g;
 });
 try{
  await current();
  assert(await witness.evaluate(g=>g.current()&&g.details.open===false));
  await operate(summary);
  assert(await witness.evaluate(g=>g.hits===1&&g.valid===true&&g.current()&&g.details.open===true));
  await link.waitFor({state:'visible'});assert.equal(await link.count(),1);
  assert.equal(await link.innerText(),'Geräte und Labels verwalten');
  assert(await link.evaluate((el,g)=>el===g.link&&g.current()&&g.details.open===true,witness));
  await current();
  assert(await witness.evaluate(g=>g.hits===1&&g.valid===true&&g.current()&&g.details.open===true));
 }finally{try{await witness.evaluate(g=>g.stop());}finally{await witness.dispose();}}
}
function houseMixedOrderWitness(summary,{mode}){
 // A real overview summary (not the selected-zone navigation button) and
 // the exact physical DOM edges. No product plan lookup or synthetic state.
 const doc=summary.ownerDocument,zone=summary.parentNode,section=zone?.closest('#ps-native-workspace > section.panel.ps-stock-inventory'),list=zone?.querySelector(':scope > ul');
 const light='light.direct_fixture_light',media='media_player.direct_fixture_order_media',climate='climate.direct_fixture_order_climate',
  battery='sensor.direct_fixture_order_battery',temperature='sensor.direct_fixture_order_temperature',camera='camera.direct_fixture_order_camera',ordinary='sensor.direct_fixture_temperature';
 const expected=mode==='complete'?[light,media,climate,[battery,temperature],camera,ordinary]:mode==='partial'?[light,media,climate,battery,camera,ordinary,temperature]:null;
 if(!expected||!section||!list)return null;
 const same=(a,b)=>a.length===b.length&&a.every((node,i)=>node===b[i]);
 const own=node=>!!node&&node.isConnected&&node.ownerDocument===doc&&node.getRootNode()===doc;
 const visible=node=>{if(!own(node)||node.hidden||node.inert||node.getAttribute('aria-hidden')==='true')return false;
  const style=doc.defaultView.getComputedStyle(node);return style.display!=='none'&&style.visibility==='visible'&&[...node.getClientRects()].some(r=>r.width>0&&r.height>0);};
 const read=open=>{
  try{
   const content=zone.parentNode,house=section.querySelectorAll('[data-ps-stock-house-overview="true"]');
   if(doc.hidden||doc.defaultView.location.hash!=='#ps-native-zones'||doc.defaultView.history.state?.psNativeZone?.anchor!==null||doc.defaultView.history.state.psNativeZone.room!==null||
      doc.querySelectorAll('#ps-native-workspace > section.panel.ps-stock-inventory').length!==1||house.length!==1||house[0].parentNode!==content||
      ![zone,summary,section,list].every(own)||summary.parentNode!==zone||zone.querySelector(':scope > summary')!==summary||list.parentNode!==zone||
      zone.querySelectorAll(':scope > ul').length!==1||summary.querySelector(':scope > [data-ps-stock-zone-title="true"]')?.textContent!=='Direct Fixture Zone · Anwesend'||
      !section.contains(zone)||zone.open!==open||!visible(summary)||section.querySelector('[data-ps-stock-selected-mini="true"],.ps-stock-brain-renderer'))return null;
   const top=[...list.children],cards=[],parents=[],groupNodes=[],cardSummaries=[];
   if(top.length!==expected.length)return null;
   const card=(li,container,id)=>{
    const nodes=[...li.children],detail=nodes[0];
    if(li.tagName!=='LI'||!own(li)||li.parentNode!==container||li.getAttribute('data-ps-stock-device-group')==='true'||
       nodes.length!==(id===light?2:1)||id===light&&nodes[1]?.getAttribute('data-ps-stock-light-state')!=='true'||
       detail?.tagName!=='DETAILS'||!own(detail)||detail.parentNode!==li||detail.open!==false)return false;
    const children=[...detail.children];
    if(children.length!==4||!children.every(own)||children.some(n=>n.parentNode!==detail)||children.map(n=>n.tagName).join(',')!=='SUMMARY,P,DL,CODE'||
       children[3].textContent!==id||open&&!visible(children[0])||detail.querySelector('button,a,input,select,textarea,img,video,iframe,ha-camera-stream'))return false;
    cards.push(detail);parents.push(li);cardSummaries.push(children[0]);return true;
   };
   for(const [i,entry] of expected.entries()){
    const li=top[i];
    if(Array.isArray(entry)){
     if(!own(li)||li.tagName!=='LI'||li.parentNode!==list||li.getAttribute('data-ps-stock-device-group')!=='true'||li.children.length!==2)return null;
     const [title,inner]=li.children;
     if(!own(title)||!own(inner)||title.parentNode!==li||inner.parentNode!==li||title.tagName!=='H4'||title.textContent!=='A Messgerät'||inner.tagName!=='UL'||inner.children.length!==2)return null;
     groupNodes.push(li,title,inner);for(const [j,id] of entry.entries())if(!card(inner.children[j],inner,id))return null;
    }else if(!card(li,list,entry))return null;
   }
   if(cards.length!==7||new Set(cards).size!==7||new Set(parents).size!==7||list.querySelectorAll('li > details > code').length!==7||
      list.querySelectorAll('[data-ps-stock-device-group="true"]').length!==(mode==='complete'?1:0))return null;
   return {top,cards,parents,groupNodes,cardSummaries};
  }catch{return null;}
 };
 const first=read(true);if(!first)return null;
 return {current:open=>{const now=read(open);return !!now&&Object.keys(first).every(k=>same(first[k],now[k]));}};
}
// M6 shared/unknown/hidden stock switches, complete two-root overview.
// Only the exact inert Core seed below; no synthetic DeviceEntry or Atlas.
function houseSharedMode(args){
 return Array.isArray(args)&&args.length===2&&args[0]==='--main-app'&&args[1]==='--house-shared-switches';
}
const houseSharedPinSource=Object.freeze({
 'workspace.js':{bytes:864336,sha256:'e957b5f147844bb5d354772e638438819d21b3181b05efed5738141fdbde9f9f'},
 'stock-habitus-inventory.js':{bytes:141377,sha256:'1afbe96c07fcc8d4da89a905996f4828ec3fd5e7201e2da405c4773a2c7540c0'},
 'native-habitus-layout.js':{bytes:6353,sha256:'6b1e625a702d1ecec953b397afce0b14b6c644bbd1e639dd516e25edba78fa69'}
});
function houseSharedReceipt(data){
 const r=data?.house_shared;
 if(!editorExact(r,['roots','controls'])||!Array.isArray(r.roots)||r.roots.length!==2||
    !Array.isArray(r.controls)||r.controls.length!==5||typeof data.area!=='string'||!data.area||
    data.anchor!=='binary_sensor.direct_fixture_presence'||data.light!=='light.direct_fixture_light')return null;
 const [a,b]=r.roots;
 const root=(v,entity,uid,name,tag,area,state)=>editorExact(v,['entity','registry','uid','platform','name','area','tag','state'])&&
  v.entity===entity&&v.uid===uid&&v.platform==='protocol_test'&&v.name===name&&v.tag===tag&&v.area===area&&v.state===state&&/^[a-f0-9]{32}$/.test(v.registry);
 if(!root(a,data.anchor,'direct_fixture_presence','Direct Fixture Zone','direct_fixture_zone',data.area,'on')||
    typeof b?.area!=='string'||!b.area||b.area===a.area||
    !root(b,'binary_sensor.direct_journey_presence_b','direct_journey_presence_b','Direct Journey Zone B','direct_journey_zone_b',b.area,'off'))return null;
 const specs=[
  [data.light,'direct_fixture_light','light','Direct Fixture Light',a.area,[a.tag],'off',null],
  ['light.direct_journey_light_b','direct_journey_light_b','light','Direct Journey Light B',b.area,[b.tag],'off',null],
  ['switch.direct_house_shared_switch','direct_house_shared_switch','switch','Direct House Shared Switch',a.area,[a.tag,b.tag],'on',null],
  ['switch.direct_house_unknown_switch','direct_house_unknown_switch','switch','Direct House Unknown Switch',b.area,[b.tag],'unavailable',null],
  ['switch.direct_house_hidden_switch','direct_house_hidden_switch','switch','Direct House Hidden Switch',a.area,[a.tag,b.tag],'off','user']
 ];
 for(let i=0;i<specs.length;i++){
  const [entity,uid,platform,name,area,labels,state,hidden]=specs[i],v=r.controls[i];
  if(!editorExact(v,['entity','registry','uid','platform','name','area','labels','state','hidden','device'])||
     v.entity!==entity||v.uid!==uid||v.platform!==platform||v.name!==name||v.area!==area||
     !zoneLabelSet(v.labels,labels)||v.state!==state||v.hidden!==hidden||v.device!==null||!/^[a-f0-9]{32}$/.test(v.registry))return null;
 }
 if(new Set([...r.roots,...r.controls].map(v=>v.registry)).size!==7)return null;
 return r;
}
function houseSharedRegistry(key,rows,receipt){
 if(!receipt||!Array.isArray(rows)||rows.length>8192)return false;
 const {roots,controls}=receipt;
 if(key==='config/label_registry/list')return roots.every(v=>rows.filter(r=>r?.label_id===v.tag).length===1)&&rows.filter(r=>r?.label_id==='habitus_zone').length===1;
 if(key==='config/area_registry/list')return roots.every(v=>{
  const list=rows.filter(r=>r?.area_id===v.area||Array.isArray(r?.labels)&&r.labels.includes(v.tag));
  return list.length===1&&list[0].area_id===v.area&&zoneLabelSet(list[0].labels,[v.tag]);
 });
 if(key!=='config/entity_registry/list')return false;
 const tags=new Set(roots.map(v=>v.tag)),declared=rows.filter(r=>Array.isArray(r?.labels)&&r.labels.includes('habitus_zone')),
  points=rows.filter(r=>/^(?:light|switch)\./.test(r?.entity_id??'')&&Array.isArray(r.labels)&&r.labels.some(tag=>tags.has(tag)));
 if(declared.length!==2||points.length!==5)return false;
 for(const v of [...roots,...controls]){
  const list=rows.filter(r=>r?.entity_id===v.entity||r?.id===v.registry),[row]=list;
  if(list.length!==1||row.entity_id!==v.entity||row.id!==v.registry||row.unique_id!==v.uid||row.platform!==v.platform||
     row.area_id!==v.area||row.device_id!==null||row.disabled_by!==null||
     row.hidden_by!==(v.hidden??null)||!zoneLabelSet(row.labels,v.labels??['habitus_zone',v.tag]))return false;
 }
 return roots.every(v=>declared.some(row=>row.entity_id===v.entity))&&controls.every(v=>points.some(row=>row.entity_id===v.entity));
}
function houseSharedExpected(receipt){
 if(!receipt)return null;
 const [a,b]=receipt.roots;
 return Object.freeze({rows:Object.freeze([
  Object.freeze({title:a.name+' · Anwesend',line:'Schaltpunkte: 1 Ein · 1 Aus · 0 Unbekannt · Nicht gelesen: 1'}),
  Object.freeze({title:b.name+' · Nicht anwesend',line:'Schaltpunkte: 1 Ein · 1 Aus · 1 Unbekannt · Nicht gelesen: 1'})
 ]),text:Object.freeze(['Hausübersicht · beim Lesen gemeldet',
  'Präsenzsignale der sichtbaren Zonen: 1 aktiv · 1 inaktiv · 0 unbekannt.',
  'Schaltpunkte: 1 Ein · 2 Aus · 1 Unbekannt · 1 gemeinsam zugeordnet (einmal gezählt).',
  'Keine bestätigte HA-Gerätegruppierung. 4 Schaltpunkte ohne bestätigte Gerätezuordnung.',
  'Nicht gelesene direkt registrierte Schaltpunkte: 1.',
  'Nur aktuelle HA-Meldungen der zugeordneten Zonen. Kein Nachweis, dass das Haus leer oder ausgeschaltet ist; keine Szenenausführung geprüft.']),review:houseReviewExpected([a,b],true)});
}
const effectMode=['light','switch'].find(d=>process.argv.includes('--brain-effect-'+d))??null;
const m5=effectMode?selectedEffect(effectMode,currentMiniStock):null;
const editorMode=Object.keys(editorCases).find(mode=>process.argv.includes(mode))??null,editorCase=editorMode===null?null:editorCases[editorMode];
const roleRevocation=process.argv.includes('--direct-role-revocation');
const rolePhase='stock-main-role-revoke',roleGeneration='da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613';
function roleRefusalAnswer(row,id,actor,ready){
 return ready===true&&editorExact(row,['id','type','success','result'])&&row.id===id&&row.type==='result'&&row.success===true&&
  editorExact(row.result,['id','name','is_owner','is_admin','credentials','mfa_modules'])&&row.result.id===actor&&
  row.result.name==='isolated-direct-admin'&&row.result.is_owner===false&&row.result.is_admin===false&&
  Array.isArray(row.result.credentials)&&Array.isArray(row.result.mfa_modules);
}
function roleOffPacket(r,raw,stage,ready,owned,already){
 return ready===true&&stage===rolePhase&&editorExact(r,['id','type','subscription'])&&r.type==='unsubscribe_events'&&
  Number.isSafeInteger(r.id)&&r.id>0&&Number.isSafeInteger(r.subscription)&&r.subscription>0&&JSON.stringify(r)===raw&&
  owned.has(r.subscription)&&!already.has(r.subscription)&&owned.size===4;
}
function roleOffAnswer(row,ids,acked){
 return editorExact(row,['id','type','success','result'])&&ids.has(row.id)&&!acked.has(row.id)&&
  row.type==='result'&&row.success===true&&row.result===null;
}
const dailyFan=process.argv.includes('--daily-fan'),dailyClimate=process.argv.includes('--daily-climate'),dailyVacuum=process.argv.includes('--daily-vacuum');
const hueCheckFixture=require('./app_direct_hue_aftercheck_fixture_helpers.cjs'),hueCheckMode=hueCheckFixture.modeFor(process.argv.slice(2));
const hueDevice=process.argv.includes('--hue-original-device'),hueScene=process.argv.includes('--scene-hue-activate')||!!hueCheckMode,
 hueTarget='light.direct_fixture_hue_leaf',huePeer='light.direct_fixture_hue_foreign',
 hueSceneKey='fixture_manual_route_arrival',hueSceneName='Route manual arrival fixture';
const hueConfig=()=>({id:hueSceneKey,name:hueSceneName,entities:{[hueTarget]:{state:'on',color_mode:'onoff'}}});
const hueSame=require('node:util').isDeepStrictEqual;
function hueCommand(r,raw,scene,ready){
 return ready===true&&Number.isSafeInteger(r?.id)&&r.id>0&&JSON.stringify(r)===raw&&hueSame(r,
  {id:r.id,type:'call_service',domain:'scene',service:'turn_on',service_data:{entity_id:scene},return_response:false});
}
function hueReply(row,id,actor){
 return editorExact(row,['id','type','success','result'])&&row.id===id&&row.type==='result'&&row.success===true&&
  editorExact(row.result,['context'])&&editorExact(row.result.context,['id','user_id','parent_id'])&&
  /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(row.result.context.id??'')&&row.result.context.user_id===actor&&row.result.context.parent_id===null;
}
function hueHTTP(u,method,frame,main,size,redirect,authorization,bearer,ready){
 return ready===true&&method==='GET'&&frame===main&&!size&&!redirect&&!u.search&&!u.hash&&
  u.pathname==='/api/config/scene/config/'+hueSceneKey&&typeof bearer==='string'&&bearer.length>0&&authorization==='Bearer '+bearer;
}
const oneLight=process.argv.includes('--light-on'),rulesCurrent=process.argv.includes('--rules-scenes-current')||hueScene,rulesScenes=process.argv.includes('--rules-scenes')||rulesCurrent||editorCase!==null;
// One existing owner, one stock action and its Original in each isolated run.
const mediaMode=process.argv.slice(2).map(s=>/^--daily-media-(zone|brain)-(pause|play)$/.exec(s)).find(Boolean);
const dailyMedia=!!mediaMode,mediaBrain=mediaMode?.[1]==='brain';
if(process.argv.slice(2).some(s=>s.startsWith('--daily-media')))assert(dailyMedia&&mainApp&&currentMiniStock);
const actionService=dailyMedia||oneLight||dailyFan||dailyClimate||dailyVacuum;
const singletonTemperatureHistoryAdditional=additionalCurrentTemperatureHistoryMode(process.argv.slice(2),width);
const singletonTemperatureHistoryMode=currentMiniStock&&!hueScene&&(dailyClimate||dailyVacuum||effectMode==='light'||dailyFan||oneLight||rulesCurrent||editorCase!==null||singletonTemperatureHistoryAdditional);
const opt=hueDevice?['--main-app','--hue-original-device']:hueScene?['--main-app',hueCheckMode??'--scene-hue-activate']:afterrunMode?['--main-app','--direct-afterrun-compare']:roleRevocation?['--main-app','--direct-role-revocation']:dailyMedia?['--main-app',mediaMode[0]]:houseShared?['--main-app','--house-shared-switches']:dailyFan?['--main-app','--daily-fan']:dailyClimate?['--main-app','--daily-climate']:dailyVacuum?['--main-app','--daily-vacuum']:observationMode?['--main-app',observationMode]:zoneBJourney?['--main-app',zoneBCrosslinks?'--zone-b-crosslinks':zoneBOriginalRepeat?'--zone-b-original-repeat':zoneBConditionOriginal?journeyConditionMode:'--zone-b-journey']:zoneLabelMode?['--main-app',zoneLabelMode]:m5?['--main-app','--brain-effect-'+effectMode]:brainMode?['--main-app',miniMode?'--brain-mini-complete':'--brain-'+brainMode]:oneLight?['--main-app','--light-on']:editorCase?['--main-app',editorMode]:rulesCurrent?['--main-app','--rules-scenes-current']:rulesScenes?['--main-app','--rules-scenes']:['--main-app'];
const rule='automation.route_manual_existing_fixture',scene='scene.route_manual_arrival_fixture';
if(houseShared)assert(houseSharedMode(process.argv.slice(2))&&mainApp&&!currentMiniStock&&!houseOverview);
if(houseOverview)assert(houseOverviewMode(process.argv.slice(2))&&mainApp&&!currentMiniStock&&!miniMode&&!!brainMode);
// Label and observation each use their existing exact stock mode, optionally
// with the explicitly selected current Mini asset/mount contract below.
if(currentMiniStock)assert(mainApp&&!brainMode&&!zoneBJourney&&
 (!rulesScenes||rulesCurrent||editorCase)&&!process.argv.includes('--rules-scenes'));
if(directAuthContract||directStyxMenu)assert(mainApp&&!currentMiniStock&&!houseOverview&&opt.length===1&&!(directAuthContract&&directStyxMenu));
if(mainApp||oneLight||rulesScenes||brainMode||m5||zoneLabelMode||zoneBJourney||observationMode||dailyFan||dailyClimate||dailyVacuum){
 assert.deepEqual(process.argv.slice(2),directAuthContract?['--main-app','--direct-auth-contract']:directStyxMenu?['--main-app','--direct-styx-menu']:houseOverview?[...opt,'--house-overview']:currentMiniStock?[...opt,'--current-mini-stock']:opt);assert([320,1280].includes(width));
}
if(roleRevocation)assert(mainApp&&currentMiniStock&&!dailyMedia&&!dailyFan&&!dailyClimate&&!dailyVacuum&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&!zoneLabelMode&&!zoneBJourney&&!observationMode&&!houseShared&&!houseOverview&&!directAuthContract&&!directStyxMenu);
if(dailyFan)assert(mainApp&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&!zoneLabelMode&&!zoneBJourney);
if(dailyClimate)assert(mainApp&&currentMiniStock&&!dailyFan&&!dailyVacuum&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&!zoneLabelMode&&!zoneBJourney&&!observationMode&&!houseShared&&!houseOverview);
if(dailyVacuum)assert(mainApp&&currentMiniStock&&!dailyFan&&!dailyClimate&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&!zoneLabelMode&&!zoneBJourney&&!observationMode);
if(afterrunMode)assert.deepEqual(process.argv.slice(2),['--main-app','--direct-afterrun-compare','--current-mini-stock']);
if(editorCase)assert(mainApp&&!oneLight&&!brainMode&&width===1280);
if(zoneBJourney)assert(mainApp&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&!zoneLabelMode);
if(zoneLabelMode)assert(mainApp&&!oneLight&&!rulesScenes&&!brainMode&&!m5&&width===1280);
if(rulesCurrent)assert(mainApp&&!oneLight&&!brainMode&&!editorCase);
if(hueScene)assert.deepEqual(process.argv.slice(2),['--main-app',hueCheckMode??'--scene-hue-activate','--current-mini-stock']);
if(hueDevice)assert.deepEqual(process.argv.slice(2),['--main-app','--hue-original-device','--current-mini-stock']);
if(process.argv.slice(2).some(s=>s.startsWith('--scene-hue-')||s.startsWith('--hue-original-device')))assert(hueScene||hueDevice);
if(process.argv.slice(2).some(arg=>arg.startsWith('--brain-')))assert((brainMode||m5)&&mainApp&&!oneLight);
const brainOriginal=brainMode==='complete';
const assets=new Set(['styles.css','workspace.css','rooms.css','workspace-model.js','selections.js','release-header.js',
 'app.js','learning-entry.js','light-dependencies.js','rooms.js','native-habitus-layout.js','workspace.js']
 .map(name=>'assets/'+name+'?v=0.1.0-alpha.145'));
assets.add('assets/stock-habitus-inventory.js');
const watches=['entity_registry_updated','label_registry_updated','area_registry_updated','device_registry_updated'];
const lists=['config/label_registry/list','config/area_registry/list','config/entity_registry/list'];
const stockReads=new Set([
 'auth','auth/current_user','supported_features','ping','get_config','get_services','get_states','get_panels',
 'subscribe_entities','unsubscribe_events','frontend/get_themes','frontend/subscribe_user_data','frontend/subscribe_system_data',
 'frontend/get_user_data','frontend/get_system_data','frontend/get_translations','persistent_notification/subscribe',
 'config/device_registry/list','config/floor_registry/list','config/entity_registry/list_for_display','repairs/list_issues','recorder/info'
]);
function passive(r,simulated){
 if(!r||Array.isArray(r)||typeof r.type!=='string'||JSON.stringify(r).includes('pilotsuite_single_action'))return false;
 if(simulated)return ['supervisor/ingress/session','supervisor/ingress/info','supervisor/ingress/validate_session'].includes(r.type)||
  r.type==='supervisor/api'&&r.endpoint==='/ingress/panels'&&r.method==='GET';
 if(r.type==='subscribe_events')return [...watches,'component_loaded','core_config_updated','floor_registry_updated',
  'panels_updated','repairs_issue_registry_updated','service_registered','service_removed','state_changed','themes_updated'].includes(r.event_type);
 return stockReads.has(r.type)||lists.includes(r.type);
}
// Negative presentation probes: serve the real current App's immutable startup
// files through the already verified disposable fixture transport only. No HA
// state, actor proof, HTTP API, WebSocket, or credential is ever forwarded to
// these deliberately ownerless documents. They are NOT simulated owner hosts.
async function probeOwnerlessDirectApp(browser,{origin,appURL,ingress,actor,currentOwner}){
 const fs=require('node:fs'),sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 const metadata=JSON.parse(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/app_asset_identity.json'),'utf8'));
 assert.equal(metadata.schema,'pilotsuite-app-web-assets-v1');
 const pins=new Map();
 for(const asset of assets){
  const name=asset.slice('assets/'.length).split('?')[0],rows=metadata.files.filter(row=>row.path===name);
  assert.equal(rows.length,1);pins.set(asset,rows[0]);
 }
 const receipts=[];
 for(const kind of ['bare-frame','top-level-invalid-callback']){
  assert(await currentOwner());
  const negative=await browser.newContext({...(width===320?devices['iPhone 13']:{}),viewport:{width,height:900},locale:'en-US',serviceWorkers:'block'});
  const rejected=[],seen=new Set();let page,documentFrame=null,roots=0,parents=0,pages=0,sockets=0,inventoryModuleRequests=0;
  negative.on('page',()=>{pages++;});
  const callback='?code=not-issued-fixture-code&state=not-issued-fixture-state';
  try{
   page=await negative.newPage();
   await negative.routeWebSocket(()=>true,socket=>{sockets++;socket.close();});
   await negative.route('**/*',async route=>{
    const request=route.request(),u=new URL(request.url()),frame=request.frame();
    const reject=reason=>{rejected.push(reason);return route.abort();};
    // The stock roster module is not a startup asset for an ownerless
    // document. Count any attempt explicitly and deny before fetching it.
    if(u.origin===origin&&u.pathname===ingress+'assets/stock-habitus-inventory.js'){inventoryModuleRequests++;return reject('ownerless inventory module');}
    if(u.origin!==origin||request.method()!=='GET'||request.postDataBuffer()?.length||request.redirectedFrom())return reject('foreign-or-method');
    // Exact outer route and same-origin bare iframe, but no real HA root,
    // panel or actor. This must not be accepted just because its URL matches.
    if(kind==='bare-frame'&&u.pathname==='/'+slug&&!u.search&&frame===page.mainFrame()&&request.isNavigationRequest()&&++parents===1)
     return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Ownerless fixture</title><iframe title="Ownerless PilotSuite" src="'+ingress+'" style="width:100%;height:100vh;border:0"></iframe>'});
    if(u.pathname===ingress&&u.search===(kind==='bare-frame'?'':callback)&&request.isNavigationRequest()&&
       (kind==='bare-frame'?frame.parentFrame()===page.mainFrame():frame===page.mainFrame())&&!documentFrame&&++roots===1)documentFrame=frame;
    else if(!documentFrame||frame!==documentFrame||request.isNavigationRequest()||!u.href.startsWith(origin+ingress)||
       !pins.has(u.href.slice((origin+ingress).length)))return reject('non-bootstrap');
    const asset=u.pathname===ingress?null:u.href.slice((origin+ingress).length);
    if(asset&&seen.has(asset))return reject('duplicate-bootstrap');
    if(!await currentOwner())return reject('retired-fixture-owner');
    // This trusted-loopback header is used only for the immutable App
    // bootstrap; the negative browser never receives a token or actor proof.
    const response=await fetch(appURL.origin+u.pathname+u.search,{headers:{'X-Fixture-Verified-Owner':actor},redirect:'manual'});
    const body=Buffer.from(await response.arrayBuffer());
    if(response.status!==200)return reject('bootstrap-status');
    if(asset){const pin=pins.get(asset);if(body.length!==pin.bytes||sha(body)!==pin.sha256)return reject('bootstrap-bytes');seen.add(asset);}
    const headers=Object.fromEntries(response.headers);delete headers['content-encoding'];delete headers['content-length'];
    return route.fulfill({status:response.status,headers,body});
   });
   await page.goto(origin+(kind==='bare-frame'?'/'+slug:ingress+callback));
   const frame=kind==='bare-frame'?page.frameLocator('iframe[title="Ownerless PilotSuite"]'):page;
   await frame.locator('body.ps-workspace-ready').waitFor({timeout:30000});
   const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
   const host=frame.locator('#ps-native-workspace');
   const neutral=host.getByRole('status').filter({hasText:'Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.'});
   const retry=host.getByRole('button',{name:'Bestehende HA-Sitzung erneut prüfen',exact:true});
   const assertDenied=async()=>{
    await neutral.waitFor();assert.equal(await neutral.count(),1);await retry.waitFor();assert.equal(await retry.count(),1);
    assert.deepEqual(await host.getByRole('button').allTextContents(),['Bestehende HA-Sitzung erneut prüfen']);
    assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
    assert.equal(await frame.locator('input[name="username"],input[name="password"],#ps-native-workspace .ps-stock-inventory').count(),0);
    assert.equal(await documentFrame.evaluate(()=>location.search),'');
    assert.deepEqual(await documentFrame.evaluate(()=>({hash:location.hash,state:history.state})),{hash:'#ps-native-zones',state:{psNativeZone:{anchor:null,room:null}}});
    assert.equal(negative.pages().length,1);assert.equal(pages,1);assert.equal(sockets,0);assert.equal(inventoryModuleRequests,0);assert.deepEqual(rejected,[]);
   };
   await assertDenied();
   const old=await retry.elementHandle();assert(old);
   try{
    await retry.click();await documentFrame.waitForFunction(button=>!button.isConnected,old);await assertDenied();
   }finally{await old.dispose();}
   // Bounded observation after deliberate retry. No automatic retry has
   // occurred in this window; no claim about unobserved future uptime.
   await page.waitForTimeout(800);await assertDenied();
   assert.equal(roots,1);assert.equal(parents,kind==='bare-frame'?1:0);
   for(const name of ['workspace.js','workspace-model.js','app.js'])assert(seen.has('assets/'+name+'?v=0.1.0-alpha.145'));
   receipts.push({kind,document:roots,fixtureParent:parents,deliberateRetry:1,pages,sockets,inventoryModuleRequests,deniedUI:true,forbiddenRequests:rejected.length});
  }finally{await negative.close();}
 }
 return receipts;
}
// Only the already acknowledged target's own reported description row
// may settle after the existing one-second inventory delivery. No sleep,
// no new read and no stale value borrowed from another description term.
async function waitCurrentClimateReportedTarget(readings,expected){
 assert(Number.isFinite(expected));
 const term=readings.locator(':scope > dt').filter({hasText:/^Solltemperatur$/});
 assert.equal(await term.count(),1);assert(await term.isVisible());
 const pair=term.locator('xpath=following-sibling::*[1][self::dd]'),text=String(expected)+' °C';
 const reported=pair.filter({hasText:new RegExp('^'+String(expected).replace('.','\\.')+' °C$')});
 await reported.waitFor({state:'visible',timeout:2500});
 assert.equal(await term.count(),1);assert(await term.isVisible());assert.equal(await pair.count(),1);
 assert.equal(await pair.innerText(),text);assert(await reported.isVisible());
}
async function bounded(work,ms=10000){
 let timer;try{return await Promise.race([work,new Promise((_,fail)=>{timer=setTimeout(()=>fail(Error('Close deadline')),ms);})]);}
 finally{clearTimeout(timer);}
}
async function stopMain(f){
 if(!f)return;
 const {child,life}=f;
 const early=child.exitCode!==null||child.signalCode!==null||child.stdin.destroyed;
 try{
  child.stdin.end();
  const [code,signal]=await bounded(life.closed);
  assert.deepEqual([early,code,signal,life.fault,life.drained,child.stdin.writableFinished,child.stdout.readableEnded],
   [false,0,null,false,true,true,true]);
  assert(life.empty());
 }catch(e){
  const kill=signal=>{if(child.exitCode===null&&child.signalCode===null)child.kill(signal);};
  try{
   kill('SIGTERM');
   try{await bounded(life.closed,2000);}catch{kill('SIGKILL');await bounded(life.closed,2000);}
  }finally{child.stdin.destroy();child.stdout.destroy();}
  throw e;
 }
}
function start(exe,script,prefix='',args=[]){
 const child=spawn(exe,[script,...args],{cwd:root,env:{...process.env,PYTHONPATH:path.join(root,'pilotsuite')},stdio:['pipe','pipe','inherit']});
 const queue=[],waiters=[];
 const lines=readline.createInterface({input:child.stdout});
 const life=mainApp?{fault:false,drained:false,empty:()=>!queue.length&&!waiters.length,
  closed:new Promise(ok=>child.once('close',(code,signal)=>ok([code,signal])))}:null;
 if(life){
  for(const pipe of [child,child.stdin,child.stdout,lines])pipe.on('error',()=>{life.fault=true;});
  lines.once('close',()=>{life.drained=true;});
 }
 lines.on('line',line=>{
  if(prefix&&!line.startsWith(prefix)||!prefix&&!line.startsWith('{'))return;
  let data;try{data=JSON.parse(line.slice(prefix.length));}catch{return;}
  const waiter=waiters.shift();if(waiter)waiter(data);else queue.push(data);
 });
 return {child,life,send:value=>child.stdin.write(JSON.stringify(value)+'\n'),receive:(ms=120000)=>queue.length?Promise.resolve(queue.shift()):new Promise((resolve,reject)=>{
  const deadline=setTimeout(()=>reject(Error('fixture receipt timed out')),ms);
  waiters.push(data=>{clearTimeout(deadline);resolve(data);});
  child.once(life?'close':'exit',()=>{clearTimeout(deadline);reject(Error('fixture exited'));});
 })};
}
async function stop(f){if(!f)return;f.child.stdin.end();await new Promise(ok=>f.child.exitCode!==null?ok():f.child.once('exit',ok));}
const failureTelemetry=process.env.PILOTSUITE_QA_FAILURE_RECEIPT==='1';
const hueFailureMode=hueDevice?'--hue-original-device':hueScene?hueCheckMode??'--scene-hue-activate':null;
let emittedFailure=false,failureContext=()=>({});
const emittedAfterrunPhases=new Set();
function emitFailure(stage,error,phase){
 if(!failureTelemetry||afterrunMode&&emittedAfterrunPhases.has(phase))return;
 if(afterrunMode)emittedAfterrunPhases.add(phase);
 try{const {receipt}=require('./direct_fixture_failure_receipt.cjs');console.error('DIRECT_FIXTURE_FAILURE '+JSON.stringify(receipt(stage,error,phase,{...failureContext(),hueMode:hueFailureMode,hueWidth:width})));emittedFailure=true;}
 catch{console.error('DIRECT_FIXTURE_FAILURE {"version":1,"stage":"unknown","phase":"outer","error":"OtherError","category":"PROGRAM_ERROR","location":null,"substep":null,"frameReason":null,"poseReason":null,"httpReason":null,"miniSubstep":null,"miniDenial":null}');emittedFailure=true;}
}
(async()=>{
 let b,core,app,diagnose,brainTerminal=null,crosslinkTerminal=null,conditionTerminal=null,houseTerminal=null,houseOrderTerminal=null,afterrunTerminal=null,roleTerminal=null,hueTerminal=null,deviceTerminal=null,stage='setup';
 try{
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-preflight';
  if(m5)m5.preflight();
  if(directStyxMenu){
   const fs=require('node:fs'),crypto=require('node:crypto'),dir=path.join(root,'pilotsuite/pilotsuite');
   const meta=exactCurrentFixtureMetadata(fs.readFileSync(path.join(dir,'app_asset_identity.json')));
   const raw=fs.readFileSync(path.join(dir,'web',styxModule.slice('assets/'.length)));
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');
   assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(process.env.PILOTSUITE_QA_WEB_GENERATION??'')&&!/^0+$/.test(process.env.PILOTSUITE_QA_WEB_GENERATION));
   assert.equal(meta.app_panel_generation.generation,process.env.PILOTSUITE_QA_WEB_GENERATION);
   assert.deepEqual({bytes:raw.length,sha256:crypto.createHash('sha256').update(raw).digest('hex')},styxModulePin);
   assert.deepEqual(meta.files.filter(row=>row.path===styxModule.slice('assets/'.length)),[{path:styxModule.slice('assets/'.length),...styxModulePin}]);
  }
  if(observationMode){
   const fs=require('node:fs'),packageDir=path.join(root,'pilotsuite/pilotsuite'),name=observationAssetPath.slice('assets/'.length),
    raw=fs.readFileSync(path.join(packageDir,'web',name)),meta=JSON.parse(fs.readFileSync(path.join(packageDir,'app_asset_identity.json'),'utf8'));
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');
   assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(meta.app_panel_generation?.generation??'')&&!/^0+$/.test(meta.app_panel_generation.generation));
   assert.deepEqual({bytes:raw.length,sha256:observationHash(raw)},observationExpectedPin);
   assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...observationExpectedPin}]);
  }
  const fanPins=new Map(),fanAssets=new Map(),housePins=new Map(),houseAssets=new Map();
  if(houseShared||houseOverview){
   // Reviewed source receipts only. Actual final independently generated
   // nonzero App identity and matching bytes are a separate hard prerequisite.
   const fs=require('node:fs'),sha=body=>require('node:crypto').createHash('sha256').update(body).digest('hex'),
    dir=path.join(root,'pilotsuite/pilotsuite'),meta=exactCurrentFixtureMetadata(fs.readFileSync(path.join(dir,'app_asset_identity.json'))),
    generation=process.env.PILOTSUITE_QA_WEB_GENERATION;
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(generation??'')&&!/^0+$/.test(generation)&&meta.app_panel_generation.generation===generation);
   for(const [name,pin] of Object.entries(houseSharedPinSource)){
    const raw=fs.readFileSync(path.join(dir,'web',name));
    assert.deepEqual({bytes:raw.length,sha256:sha(raw)},pin);
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...pin}]);housePins.set('assets/'+name,pin);
   }
  }
  if(dailyFan){
   // This new actual mode is only valid on the final independently pinned
   // App generation, never on this unstamped source or a stale fallback.
   const fs=require('node:fs'),sha=body=>require('node:crypto').createHash('sha256').update(body).digest('hex'),
    dir=path.join(root,'pilotsuite/pilotsuite'),meta=exactCurrentFixtureMetadata(fs.readFileSync(path.join(dir,'app_asset_identity.json'))),
    generation=process.env.PILOTSUITE_QA_WEB_GENERATION;
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(generation??'')&&!/^0+$/.test(generation)&&meta.app_panel_generation.generation===generation);
   for(const name of ['workspace.js','stock-habitus-inventory.js','app-panel/zone-v27.js']){
    const body=fs.readFileSync(path.join(dir,'web',name)),pin={bytes:body.length,sha256:sha(body)};
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...pin}]);fanPins.set('assets/'+name,pin);
   }
  }
  const journeyBrain=zoneBJourney?require('./app_direct_brain_fixture_helpers.cjs'):null;
  const miniBrain=brainMode||zoneBJourney||currentMiniStock?require('./app_direct_brain_fixture_helpers.cjs'):null,miniPackagePins=new Map();
  // One outer owner: both the generic selected branch and observation use
  // this receipt; the terminal audit is outside either branch.
  let currentMiniView=null,currentMiniRootReceipt=null,singletonMiniCanvasId=null,
   deviceOldRoot=null,deviceReturnCanvasId=null,
   observationReturnMiniCanvasId=null,observationReturnArmed=false;
  const currentMiniCounts=new Map(),currentMiniAssets=new Map();
  if(afterrunMode)afterrunFixture.validatePins(path.join(root,'pilotsuite/pilotsuite'));
  if(currentMiniStock){
   const fs=require('node:fs'),digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex'),
    dir=path.join(root,'pilotsuite/pilotsuite'),meta=exactCurrentFixtureMetadata(fs.readFileSync(path.join(dir,'app_asset_identity.json'))),
    generation=process.env.PILOTSUITE_QA_WEB_GENERATION;
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(generation??'')&&!/^0+$/.test(generation)&&meta.app_panel_generation.generation===generation);
   if(roleRevocation)assert.equal(generation,roleGeneration);
   if(hueScene||hueDevice){assert.equal(generation,hueCheckFixture.currentGeneration);assert.deepEqual(currentMiniPinSource['workspace.js'],hueCheckFixture.workspacePin);}
   const atlas=miniBrain.loadAtlasDirectory(path.join(dir,'web','app-panel')),exterior=atlas.views.get('overview');
   assert.equal(exterior.vertexBytes,819624);assert.equal(exterior.indexBytes,409860);assert.equal(exterior.indices.length,204930);
   assert.equal(atlas.manifest.activeSlotMask,'0x1fff');
   currentMiniView=Object.freeze({...exterior,name:'union-8191',expected:[[4,5123,204930,0]]});
   for(const [name,pin] of [...Object.entries(currentMiniPinSource),...Object.entries(atlas.manifest.views.overview.files).map(([name,pin])=>['app-panel/'+name,pin])]){
    const raw=fs.readFileSync(path.join(dir,'web',name));assert.deepEqual({bytes:raw.length,sha256:digest(raw)},pin,'current Mini exact pin '+name);
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...pin}]);
    if(name!=='app-panel/brain-volume-r48-v1-manifest.json')miniPackagePins.set('assets/'+name+(name==='workspace.js'?'?v=0.1.0-alpha.145':''),pin);
   }
   if(singletonTemperatureHistoryMode){
    const name=observationAssetPath.slice('assets/'.length),raw=fs.readFileSync(path.join(dir,'web',name));
    assert(currentTemperatureHistoryBody(currentObservationAssetPin,raw,200));
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...currentObservationAssetPin}]);
   }
  }
  if(miniBrain&&!currentMiniStock){
   // The exact independently generated final App web identity is a hard
   // prerequisite for the new selected Mini asset phases, not an unstamped
   // local or prior-generation source claim.
   const fs=require('node:fs'),digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex'),
    dir=path.join(root,'pilotsuite/pilotsuite'),meta=exactCurrentFixtureMetadata(fs.readFileSync(path.join(dir,'app_asset_identity.json'))),
    generation=process.env.PILOTSUITE_QA_WEB_GENERATION;
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');
   assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(generation??'')&&!/^0+$/.test(generation)&&meta.app_panel_generation.generation===generation);
   const atlas=miniBrain.loadAtlasDirectory(path.join(dir,'web','app-panel')),staticPins=new Map([...journeyAssetPins,[journeyMetadata,journeyMetadataPin]]);
   for(const view of Object.values(atlas.manifest.views))for(const [file,pin] of Object.entries(view.files))
    staticPins.set('assets/app-panel/'+file,{bytes:pin.bytes,sha256:pin.sha256});
   assert.equal(staticPins.size,journeyAssetPins.size+1+42);
   for(const [request,pin] of staticPins){
    const name=request.slice('assets/'.length),raw=fs.readFileSync(path.join(dir,'web',name));
    assert.deepEqual({bytes:raw.length,sha256:digest(raw)},pin,'Mini final module/geometry pin '+name);
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,bytes:pin.bytes,sha256:pin.sha256}]);
   }
   if(zoneBConditionOriginal){
    const name=journeyConditionModule.slice('assets/'.length),raw=fs.readFileSync(path.join(dir,'web',name));
    assert.deepEqual({bytes:raw.length,sha256:digest(raw)},journeyConditionPin);
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...journeyConditionPin}]);
   }
   for(const name of ['workspace.js','stock-habitus-inventory.js']){
    const raw=fs.readFileSync(path.join(dir,'web',name)),pin={bytes:raw.length,sha256:digest(raw)};
    if(zoneBOriginalRepeat||zoneBConditionOriginal)assert.deepEqual(pin,currentMiniPinSource[name]);
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...pin}]);
    miniPackagePins.set('assets/'+name+(name==='workspace.js'?'?v=0.1.0-alpha.145':''),pin);
   }
  }
  let journeyAtlas=null,journeyPalette=null,journeyPlan=null;
  const journeyGeometryPins=new Map(),journeyRequests=new Map();
  if(zoneBJourney){
   // The final exact App generation and explicit module repin are mandatory
   // before an actual run of this source-only fixture.
   const fs=require('node:fs'),digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex'),
    packageDir=path.join(root,'pilotsuite/pilotsuite'),meta=exactCurrentFixtureMetadata(fs.readFileSync(path.join(packageDir,'app_asset_identity.json')));
   assert.equal(meta.schema,'pilotsuite-app-web-assets-v1');
   assert.equal(meta.app_panel_generation?.version,'0.1.0-alpha.145');
   assert(/^[a-f0-9]{64}$/.test(meta.app_panel_generation?.generation??'')&&!/^0+$/.test(meta.app_panel_generation.generation));
   journeyAtlas=journeyBrain.loadAtlasDirectory(path.join(packageDir,'web','app-panel'));
   journeyPalette=JSON.parse(fs.readFileSync(path.join(packageDir,'web','app-panel','brain-anatomy-segments-v1.json'),'utf8'));
   assert.equal(journeyPalette.length,14);
   assert.equal(journeyAtlas.manifest.sourceAssetPins['brain-anatomy-segments-v1.json'],journeyMetadataPin.sha256);
   for(const row of Object.values(journeyAtlas.manifest.views))for(const [file,pin] of Object.entries(row.files)){
    assert(!journeyGeometryPins.has('assets/app-panel/'+file));
    journeyGeometryPins.set('assets/app-panel/'+file,{bytes:pin.bytes,sha256:pin.sha256});
   }
   assert.equal(journeyGeometryPins.size,42);
   for(const [request,pin] of [...journeyAssetPins,[journeyMetadata,journeyMetadataPin],...journeyGeometryPins]){
    const name=request.slice('assets/'.length),raw=fs.readFileSync(path.join(packageDir,'web',name));
    assert.deepEqual({bytes:raw.length,sha256:digest(raw)},pin,'Journey final App module pin '+name);
    assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,bytes:pin.bytes,sha256:pin.sha256}]);
   }
  }
  // Crosslinks use the exact pre-existing genuine two-zone Core seed.
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-core-start';
  core=start(process.env.HA_PROTOCOL_PYTHON,'scripts/app_direct_core_fixture.py',prefix,dailyMedia?['--main-app','--daily-media-'+mediaMode[2]]:mainApp?(directStyxMenu?['--main-app','--direct-styx-menu']:(zoneBCrosslinks||zoneBOriginalRepeat)?['--main-app','--zone-b-journey']:miniMode?['--main-app','--brain-complete']:houseOverview?[...opt,'--house-overview']:opt):[]);
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-core-receive';
  const data=await core.receive();
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-core-receipt';
  assert.equal(data.native_absent,true);
  if(roleRevocation)assert.deepEqual(data.role_fixture,{actor:data.owner,initial_admin:true,is_owner:false,group:'system-admin'});
  else assert.equal(data.role_fixture,undefined);
  const houseReceipt=houseShared?houseSharedReceipt(data):null;
  if(houseShared)assert(houseReceipt);else assert.equal(data.house_shared,undefined);
  const houseRegistryAccepted=new Set();
  const journey=data.zone_journey;
  const houseOrder=houseOverview?houseMixedOrderSeed(data,brainMode):null;
  if(houseOverview)assert(houseOrder);else assert.equal(data.house_order,undefined);
  let houseOrderRegistryAccepted=false;
  const styxSeed=directStyxMenu?directStyxHumiditySeed(data):null;
  if(directStyxMenu)assert(styxSeed);else assert.equal(data.styx_fixture,undefined);
  let styxRegistryAccepted=false;
  const observation=data.zone_observation;
  if(observationMode)validateObservationSeed(observation,data.anchor,data.temperature);else assert.equal(observation,undefined);
  if(zoneBJourney){
   assert(editorExact(journey,['anchor','name','light','registry','uid','area','tag','rule','scene']));
   assert.equal(journey.anchor,'binary_sensor.direct_journey_presence_b');
   assert.equal(journey.name,'Direct Journey Zone B');assert.equal(journey.light,'light.direct_journey_light_b');
   assert.equal(journey.uid,'direct_journey_light_b');assert(/^[a-f0-9]{32}$/.test(journey.registry));
   assert(journey.area&&journey.area!==data.area);assert.equal(journey.tag,'direct_journey_zone_b');
   assert.equal(journey.rule,'automation.route_journey_b_rule_fixture');assert.equal(journey.scene,'scene.route_journey_b_scene_fixture');
  }else assert.equal(journey,undefined);
  const conditionSeed=data.zone_journey_condition;
  if(zoneBConditionOriginal)assert(journeyConditionSeed(conditionSeed,journey));else assert.equal(conditionSeed,undefined);
  const conditionReader=zoneBConditionOriginal?journeyConditionReader(conditionSeed):null;
  const afterrunSeed=data.direct_afterrun;
  if(afterrunMode)afterrunFixture.validateSeed(afterrunSeed,data.area,data.anchor);else assert.equal(afterrunSeed,undefined);
  const afterrunReader=afterrunMode?afterrunFixture.reader(afterrunSeed):null;
  const afterrunAssets=new Map();
  let conditionAsset=null;
  const fanProof=data.daily_fan;
  if(dailyFan){
   assert(editorExact(fanProof,['entity','name','registry','uid','platform','area','tag','state','percentage','step','features']));
   assert.equal(fanProof.entity,'fan.direct_fixture_fan');assert.equal(fanProof.name,'Direct Fixture Fan');assert.equal(fanProof.uid,'direct_fixture_fan');
   assert(/^[a-f0-9]{32}$/.test(fanProof.registry)&&typeof fanProof.platform==='string'&&fanProof.platform);
   assert.equal(fanProof.area,data.area);assert.equal(fanProof.tag,'direct_fixture_zone');
   assert.deepEqual([fanProof.state,fanProof.percentage,fanProof.step,fanProof.features],['on',40,20,1]);
  }else assert.equal(fanProof,undefined);
  const climateProof=data.daily_climate;
  if(dailyClimate){
   assert(editorExact(climateProof,['entity','name','registry','uid','platform','area','tag','state','target','actual','step','min','max','unit','features','initial_context']));
   assert.equal(climateProof.entity,'climate.direct_fixture_thermostat');assert.equal(climateProof.name,'Direct Fixture Thermostat');
   assert.equal(climateProof.uid,'direct_fixture_thermostat');assert.equal(climateProof.platform,'climate');
   assert(/^[a-f0-9]{32}$/.test(climateProof.registry)&&/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/.test(climateProof.initial_context));
   assert.equal(climateProof.area,data.area);assert.equal(climateProof.tag,'direct_fixture_zone');
   assert.deepEqual([climateProof.state,climateProof.target,climateProof.actual,climateProof.step,climateProof.min,climateProof.max,climateProof.unit,climateProof.features],['heat',21,19.5,.5,10,30,'°C',1]);
  }else assert.equal(climateProof,undefined);
  const vacuumProof=data.daily_vacuum;
  if(dailyVacuum){
   assert(editorExact(vacuumProof,['entity','name','registry','uid','platform','area','tag','state','battery','features','peer','peer_registry','peer_uid']));
   assert.deepEqual([vacuumProof.entity,vacuumProof.name,vacuumProof.uid,vacuumProof.platform,vacuumProof.area,vacuumProof.tag,vacuumProof.state,vacuumProof.battery,vacuumProof.features,vacuumProof.peer,vacuumProof.peer_uid],
    ['vacuum.direct_fixture_vacuum','Direct Fixture Vacuum','direct_fixture_vacuum','vacuum',data.area,'direct_fixture_zone','docked',73,8192|4096|4|16,'vacuum.direct_fixture_vacuum_peer','direct_fixture_vacuum_peer']);
   assert([vacuumProof.registry,vacuumProof.peer_registry].every(id=>/^[a-f0-9]{32}$/.test(id))&&vacuumProof.registry!==vacuumProof.peer_registry);
  }else assert.equal(vacuumProof,undefined);
  const mediaProof=data.daily_media;
  if(dailyMedia){
   const pause=mediaMode[2]==='pause';
   assert.deepEqual(mediaProof,{entity:'media_player.direct_fixture_media',name:'Direct Fixture Media',registry:mediaProof.registry,
    uid:'direct_fixture_media',platform:pause?'sonos':'androidtv',tag:'direct_fixture_zone',service:'media_'+mediaMode[2],
    state:pause?'playing':'paused',after:pause?'paused':'playing',features:1|16384,peer:'media_player.direct_quiet_player',
    peer_registry:mediaProof.peer_registry,peer_uid:'direct_quiet_player',peer_features:pause?16384:1});
   assert([mediaProof.registry,mediaProof.peer_registry].every(id=>/^[a-f0-9]{32}$/.test(id))&&mediaProof.registry!==mediaProof.peer_registry);
  }else assert.equal(mediaProof,undefined);
  const actionEntity=hueDevice?hueTarget:dailyMedia?mediaProof.entity:dailyFan?fanProof.entity:dailyClimate?climateProof.entity:dailyVacuum?vacuumProof.entity:zoneBJourney?journey.light:data.light,actionArea=zoneBJourney?journey.area:data.area;
  const journeyAssets=new Map();
  const brain=brainMode?require('./app_direct_brain_fixture_helpers.cjs'):null;
  const m3=brain?brain.prepareM3(root,data,{miniMode}):null;if(m3)assert.equal(m3.mode,brainMode);
  const verifyHouseAssetReceipts=async()=>{
   assert.equal(houseAssets.size,housePins.size);
   for(const a of houseAssets.values()){
    assert(a.delivery&&a.req.frame()===appFrame);await bounded(a.delivery);
    const response=await a.req.response();assert(response?.request()===a.req&&response.status()===200&&response.frame()===appFrame);
    const body=await response.body();assert.equal(body.length,a.pin.bytes);assert.equal(require('node:crypto').createHash('sha256').update(body).digest('hex'),a.pin.sha256);
   }
  };
  let houseSeed=null;
  if(zoneLabelMode){
   const v=data.zone_label;assert(editorExact(v,['mode','entity','registry','uid','platform','name','keep','tag'])&&
    v.mode===zoneLabelMode&&v.entity===zoneLabelEntity&&v.uid==='direct_fixture_untagged_light'&&v.name===zoneLabelName&&
    /^[a-f0-9]{32}$/.test(v.registry)&&typeof v.platform==='string'&&v.platform&&v.keep===zoneLabelKeep&&v.tag===zoneLabelTag);
  }
  if(editorCase){
   assert(editorExact(data.editor,['mode','kind','entity','id','registry_id'])&&data.editor.mode===editorMode&&
    data.editor.kind===editorCase.kind&&data.editor.entity===editorCase.entity&&data.editor.id===editorCase.id&&/^[a-f0-9]{32}$/.test(data.editor.registry_id));
  }
  if(rulesCurrent){
   assert(editorExact(data.rules_current,[rule,scene]));
   for(const [id,key]of [[rule,'fixture_manual_route_existing'],[scene,'fixture_manual_route_arrival']]){
    const proof=data.rules_current[id];assert(editorExact(proof,['id','registry_id'])&&proof.id===key&&/^[a-f0-9]{32}$/.test(proof.registry_id));
   }
  }
  if(hueScene){
   assert(editorExact(data.scene_hue,[hueTarget,huePeer]));
   for(const [id,uid] of [[hueTarget,'00000000-0000-4000-8000-000000000011'],[huePeer,'00000000-0000-4000-8000-000000000012']]){
    const row=data.scene_hue[id];assert(editorExact(row,['registry','uid','device'])&&row.uid===uid&&
     /^[a-f0-9]{32}$/.test(row.registry)&&/^[a-f0-9]{32}$/.test(row.device));
   }
   assert(data.scene_hue[hueTarget].device!==data.scene_hue[huePeer].device&&
    data.scene_hue[hueTarget].registry!==data.scene_hue[huePeer].registry);
  }
  if(hueCheckMode)assert.deepEqual(data.hue_check_actor,{actor:data.owner,is_admin:true,is_owner:hueCheckMode!==hueCheckFixture.revoked});
  else assert.equal(data.hue_check_actor,undefined);
  const deviceContract=hueDevice?require('./app_direct_hue_original_device_contract.cjs'):null;
  if(hueDevice)assert(deviceContract.seedOK(data.device_hue));else assert.equal(data.device_hue,undefined);
  const origin='http://127.0.0.1:'+data.port;
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-app-start';
  app=start(process.env.PYTHON,'scripts/app_direct_stock_app_fixture.py');
  const appInput=Object.fromEntries(['port','owner','token','area','temperature','anchor','light'].map(k=>[k,data[k]]));
  if(observationMode)appInput.zone_observation=Object.fromEntries(['mode','label_id','root','relevant','ignored','temperature'].map(k=>[k,observation[k]]));
  app.send(appInput);
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-app-receive';
  const ap=await app.receive(),appURL=new URL(ap.workspace),ingress=appURL.pathname;
  if(dailyVacuum&&failureTelemetry)stage='stock-main-vacuum-browser-launch';
  b=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  const c=await b.newContext(mainApp?{...(width===320?devices['iPhone 13']:{}),viewport:{width,height:900},locale:'en-US',serviceWorkers:'block'}:
   {viewport:{width,height:900},locale:'en-US',userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Home Assistant/2026.12 Mobile/HomeAssistant, like Safari'}),p=await c.newPage();p.setDefaultTimeout(25000);
  if(brainOriginal)await c.addInitScript(brain.installAtlasProbe);
  if(zoneBJourney)await c.addInitScript(journeyBrain.installAtlasProbe);
  if(currentMiniStock)await c.addInitScript(miniBrain.installAtlasProbe);
  let liveActor=null,afterLogin=false,afterAppReady=false,popups=0,authRequests=0,custom=[],customResults=[],writes=[],inventory=null,inventoryReads=0,historyReads=0,mocks=[];
  let ownerlessReceipts=null,authFaultRequest=null,authFaultGesture=null,authFaultAttempts=0,authContractReceipt=null;
  let styxModuleRequest=null,styxReceipt=null;
  let temperatureHistoryRegistry=null,temperatureHistoryGesture=null,temperatureHistoryReceipt=null;
  c.on('page',page=>{if(page!==p&&(mainApp||afterLogin))popups++;});
  const httpEvidence=[],consoleEvidence={typeError:0,referenceError:0,otherError:0,failedHostCheck:0};
  p.on('pageerror',error=>{const key=error.name==='TypeError'?'typeError':error.name==='ReferenceError'?'referenceError':'otherError';consoleEvidence[key]++;});

  let sockets=0,authFrames=0,tokens=0,loginSteps=0,owner,appFrame,posted=0,attested=false,closing=false;
  const traffic={host:{},frame:{}},offs=new Set();
  const denied=[],actorRequests=new Set(),sent=new Map(),acked=new Set(),seen=new Set();
  const effectAssets=new Map();
  let m5TraceProbe=null; // private fixture correlation, never a transport grant
  if(m5){
   const settle=(req,finished)=>{
    const entry=[...effectAssets.values()].find(v=>v.req===req);
    if(!entry)return;
    if(!finished||entry.terminal)denied.push('brain module terminal');
    entry.terminal=true;entry.end(finished);
   };
   c.on('requestfailed',req=>settle(req,false));
   c.on('requestfinished',req=>settle(req,true));
  }
  if(currentMiniStock){
   const settle=(req,finished)=>{
    const entry=currentMiniAssets.get(req)??(temperatureHistoryReceipt?.req===req?temperatureHistoryReceipt:null);if(!entry)return;
    if(!finished||entry.terminal){if(entry===temperatureHistoryReceipt)noteTemperatureHistoryDenial('body-custody');denied.push('current Mini asset terminal');}
    entry.terminal=true;entry.end(finished);
   };
   c.on('requestfailed',req=>settle(req,false));c.on('requestfinished',req=>settle(req,true));
  }
  let actorReceipts=0,appActor=null,actorConfirmed=false,queue=Promise.resolve();
  let observationAsset=null,observationLocalRequests=[],observationLocalReplies=[],observationHistoryId=null,
   observationHistoryReceipt=false,observationHeld=null,observationRelease=null;
  let observationReady;
  const observationTerminal=observationMode&&new Promise(resolve=>{observationReady=resolve;});
  const currentOwner=()=>owner.evaluate((v,{actor,slug})=>{
   const h=v.host.hass,d=h.panels?.[slug];
   return v.doc===document&&v.host.isConnected&&v.host===document.querySelector('home-assistant')&&
    h.user.id===actor&&h.user.is_admin===true&&h.connection===v.conn&&v.conn.connected===true&&v.conn.socket===v.socket&&
    v.socket?.readyState===1&&d?.component_name==='app'&&d.url_path===slug&&d.config?.addon===slug&&d.require_admin===true;
  },{actor:data.owner,slug});
  let postRequest,postResponse=false,postDone=false,postFulfilled=false;
  let moduleRequest,moduleFulfill,finishModule;
  const moduleDone=(rulesScenes||afterrunMode)&&new Promise(done=>{finishModule=done;});
  if(rulesScenes||afterrunMode){
   c.on('requestfinished',req=>{if(req===moduleRequest)finishModule(req);});
   c.on('requestfailed',req=>{if(req===moduleRequest){denied.push('rules failed');finishModule(null);}});
  }
  if(mainApp){
   c.on('response',res=>{
    if(res.request()!==postRequest)return;
    if(postResponse||res.status()!==200||res.frame()!==appFrame)denied.push('actor response');
    else postResponse=true;
   });
   c.on('requestfinished',req=>{if(req===postRequest)postDone=postResponse;});
   c.on('requestfailed',req=>{if(req===postRequest)denied.push('actor failed');});
  }

  // Only the explicit exact editor case may leave the original App frame.
  // All other fixture modes keep the old one-frame, closed wire classifier.
  let editorPhase='app',editorMenu=null,editorConfig=null,editorChunk=null,returnedModule=null,returnModuleFulfill=null;
  const editorResults=new Map(),editorWire=new Map(),editorOffs=new Map(),editorOffAck=new Set();
  let resolveConfig,resolveChunk;const configDone=editorCase&&new Promise(ok=>{resolveConfig=ok;});
  const chunkDone=editorCase&&new Promise(ok=>{resolveChunk=ok;});
  let firstEditorFrame=null;
  const editorParent=async pathName=>!!editorCase&&await currentOwner()&&await owner.evaluate((v,expected)=>
   v.doc===document&&v.host===document.querySelector('home-assistant')&&location.pathname===expected&&
   v.host.hass.connection===v.conn&&v.conn.socket===v.socket&&v.host.hass.user.is_admin===true, pathName);
  const originalClickCurrent=async()=>{
   if(!editorCase||editorPhase!=='app'||!gesture||!await physical(appFrame)||!await clicked())return false;
   return owner.evaluate((v,{entity,id})=>v.host.hass.states[entity]===v.sample&&v.sample?.attributes?.id===id&&
    location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData&&v.requests.length===0,{entity:editorCase.entity,id:editorCase.id});
  };
  const editorMenuClicked=async()=>!!editorMenu&&await editorMenu.evaluate(g=>g.hits===1&&g.valid===true).catch(()=>false);
  // Retire old subscriptions on the genuine Edit navigation. New IDs still
  // use the same physical stock socket; no generic read/write permission.
  function editorOutgoing(r,raw,simulated){
   if(!editorCase)return null;
   if(!r||simulated||!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw||closing||denied.length)return editorPhase==='editing'&&!closing?false:null;
   if(editorPhase==='app'&&r.type==='config/entity_registry/get'){
    if(proofNumber!==2||!editorSelectedRead(r,raw,editorCase,'original')||[...editorWire.values()].some(v=>v.phase==='original'))return false;
    seen.add(r.id);editorWire.set(r.id,{phase:'original',type:r.type});return true;
   }
   if(editorPhase!=='editing')return null;
   if(r.type==='unsubscribe_events'){
    if(!editorExact(r,['id','type','subscription'])||!watches.includes(sent.get(r.subscription))||offs.has(r.subscription))return false;
    seen.add(r.id);offs.add(r.subscription);editorOffs.set(r.id,r.subscription);traffic.frame.unsubscribe_events=(traffic.frame.unsubscribe_events??0)+1;return true;
   }
   if(r.type==='ping'&&editorExact(r,['id','type'])){seen.add(r.id);return true;}
   if(!editorSelectedRead(r,raw,editorCase,'editor')||[...editorWire.values()].some(v=>v.phase==='editor'&&v.type===r.type))return false;
   seen.add(r.id);editorWire.set(r.id,{phase:'editor',type:r.type});return true;
  }
  function editorIncoming(row){
   if(!editorCase||!row?.id)return null;
   if(editorOffs.has(row.id)){
    if(editorOffAck.has(row.id)||row.type!=='result'||row.success!==true||row.result!==null)return false;
    editorOffAck.add(row.id);return true;
   }
   const item=editorWire.get(row.id);if(!item)return null;
   if(editorResults.has(row.id)||row.type!=='result'||row.success!==true)return false;
   if(item.type==='config/entity_registry/get'?!editorRegistryAnswer(row.result,editorCase,data.editor.registry_id,data.area):
      !editorExact(row.result,['config'])||row.result.config?.id!==editorCase.id)return false;
   editorResults.set(row.id,true);return true;
  }
  const editingCurrent=async()=>editorCase?.edit===true&&editorPhase==='editing'&&await editorMenuClicked()&&await editorParent(editorRoute(editorCase));
  const editorReturnCurrent=async()=>editorCase?.edit===true&&editorPhase==='returning'&&editorOffAck.size===4&&
   editorConfig&&editorChunk&&await editorMenuClicked()&&await editorParent('/'+slug);
  if(editorCase){
   c.on('requestfinished',req=>{
    if(req===editorConfig)resolveConfig(req);
    if(req===editorChunk)resolveChunk(req);
   });
   c.on('requestfailed',req=>{
    if(req===editorConfig){denied.push('editor config failed');resolveConfig(null);}
    if(req===editorChunk){denied.push('editor module failed');resolveChunk(null);}
   });
  }
  // Native HA label Settings has a separate stock context/read/write roster.
  // Never count these as App-owned registry reads or general stock permission.
  const labelOps=new Map(),labelResults=new Set(),labelHostEvents=new Set(),labelHostAck=new Set(),labelOffs=new Map(),labelOffAck=new Set();
  let labelPhase='app',labelOriginal=null,labelWrite=null,labelWriteAck=false,labelPreviousEntry=null,labelRegistryEvent=null,
   labelAppEvent=false,labelHostEvent=false,labelRefresh=false,labelSettingsGesture=null,labelSaveGesture=null,labelRetryGesture=null;
  // Exact one future read-only Label Original diagnostic, never Save.
  // Record only existing operations; neither these counters nor the local
  // timeout snapshot participates in any permission or success predicate.
  const labelChipDiagnostic=()=>failureTelemetry&&width===1280&&stage==='stock-main-zone-label-settings'&&
   labelPhase==='settings'&&zoneLabelMode==='--zone-label-original'&&
   zoneLabelSame(process.argv.slice(2),['--main-app','--zone-label-original','--current-mini-stock']);
  const labelFrameDiagnostic=()=>labelChipDiagnostic()||failureTelemetry&&width===1280&&stage==='stock-main-zone-label-original'&&
   labelPhase==='original'&&zoneLabelMode==='--zone-label-original'&&
   zoneLabelSame(process.argv.slice(2),['--main-app','--zone-label-original','--current-mini-stock']);
  let labelFirstDeniedFrame=null;
  const noteLabelFrameDenial=(r,raw,duplicate)=>{
   if(!labelFrameDiagnostic()||denied.length||labelFirstDeniedFrame!==null)return;
   try{
    const h=require('./direct_fixture_failure_receipt.cjs'),labelKind=r?.type==='config/label_registry/list'?'list':
     r?.type==='subscribe_events'&&r.event_type==='label_registry_updated'?'watch':null;
    const validId=Number.isSafeInteger(r?.id)&&r.id>0,exactLabel=labelKind!==null&&validId&&JSON.stringify(r)===raw&&
     editorExact(r,labelKind==='list'?['id','type']:['id','type','event_type']);
    const priorCount=labelKind===null?0:labelPhase==='settings'?[...labelOps.values()].filter(x=>x==='context-'+labelKind).length:
     [...sent.values()].filter(x=>x===(labelKind==='list'?'config/label_registry/list':'label_registry_updated')).length;
    const frameKind=labelKind!==null?null:h.editorOriginalFrameKind({command:r?.type,
     exactRegistry:validId&&r?.type==='config/entity_registry/get'&&r.entity_id===labelProof.entity&&JSON.stringify(r)===raw&&editorExact(r,['id','type','entity_id']),
     priorOriginal:labelOriginal!==null,duplicate,packet:r===undefined?null:r,selectedEntity:labelProof.entity});
    labelFirstDeniedFrame=h.labelSettingsFirstFrameWitness({phase:labelPhase,labelKind,exactLabel,duplicate,priorCount,frameKind});
   }catch{/* observe only; preserve the real rejection */}
  };
  const labelContextForwarded=new Set(),labelContextDelivered=new Set();
  let labelContextDenial=null;
  const labelContextKind=id=>labelOps.get(id)==='context-list'?'list':labelOps.get(id)==='context-watch'?'watch':null;
  const noteLabelContextDenial=(kind,phase)=>{
   if(labelChipDiagnostic()&&!denied.length&&labelContextDenial===null&&['list','watch'].includes(kind)&&['frame','owner','result'].includes(phase))labelContextDenial=kind+'-'+phase;
  };
  const labelContextStatus=kind=>{
   const ids=[...labelOps].filter(([,v])=>v==='context-'+kind).map(([id])=>id);
   if(ids.length!==1)return ids.length===0?'missing':null;
   const [id]=ids;
   const forwarded=labelContextForwarded.has(id),acknowledged=labelResults.has(id),delivered=labelContextDelivered.has(id);
   if(acknowledged&&!forwarded||delivered&&!acknowledged)return null;
   return delivered?'delivered':acknowledged?'acknowledged':forwarded?'forwarded':'captured';
  };
  const labelProof=data.zone_label;
  let finishLabel;const labelRetired=zoneLabelSave&&new Promise(ok=>{finishLabel=ok;});
  const settleLabel=()=>{if(labelWriteAck&&labelAppEvent&&labelHostEvent&&labelRefresh&&labelOffAck.size===4)finishLabel?.();};
  const labelContext=async(view='settings')=>!!zoneLabelMode&&await currentOwner()&&await owner.evaluate((v,{entity,registry,view})=>{
   const m=v.host.shadowRoot.querySelector('ha-more-info-dialog');
   return v.doc===document&&v.host===document.querySelector('home-assistant')&&location.pathname==='/'+v.panel.panel.url_path&&
    m?.shadowRoot.querySelector('ha-adaptive-dialog[open]')&&m._currView===view&&m._entityId===entity&&m._entry?.id===registry&&
    v.host.hass.states[entity]?.state==='off'&&v.requests.length===1&&v.requests[0]===true;
  },{entity:labelProof.entity,registry:labelProof.registry,view});
  const labelClicked=async g=>!!g&&await g.evaluate(x=>x.hits===1&&x.valid===true&&x.current()).catch(()=>false);
  const labelOriginalCurrent=async()=>!!zoneLabelMode&&labelPhase==='original'&&!!gesture&&await physical(appFrame)&&await clicked()&&
   await owner.evaluate(v=>v.host.hass.states[v.sample.entity_id]===v.sample&&v.sample.state==='off'&&
    location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData&&v.requests.length===0);
  const labelSettingsCurrent=async()=>!!zoneLabelMode&&labelPhase==='settings'&&await labelClicked(labelSettingsGesture)&&
   await physical(appFrame)&&await labelContext();
  const labelSaveCurrent=async()=>zoneLabelSave&&labelPhase==='save'&&await labelClicked(labelSaveGesture)&&
   await physical(appFrame)&&await labelContext();
  const labelRetryCurrent=async()=>zoneLabelSave&&labelPhase==='retry'&&labelWriteAck&&labelAppEvent&&labelHostEvent&&labelRefresh&&
   labelOffAck.size===4&&await physical(appFrame)&&await labelClicked(labelRetryGesture)&&await owner.evaluate(v=>
    v.requests.length===1&&v.requests[0]===true&&location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData);
  const labelHostCommand=async(r,watch)=>await owner.evaluate((v,{id,watch,actor,slug})=>{
   // Reprove the exact original stock owner and mounted frame in the same
   // final synchronous command inspection; a retained old commands map is
   // not evidence after role, actor, connection, socket or frame withdrawal.
   const h=v.host.hass,d=h?.panels?.[slug],el=v.frame,host=el?.getRootNode()?.host;
   if(v.doc!==document||v.host.isConnected!==true||v.host!==document.querySelector('home-assistant')||
      h?.user?.id!==actor||h.user.is_admin!==true||h.connection!==v.conn||v.conn.connected!==true||
      v.conn.socket!==v.socket||v.socket?.readyState!==1||d?.component_name!=='app'||d.url_path!==slug||
      d.config?.addon!==slug||d.require_admin!==true||!el?.isConnected||el.ownerDocument!==v.doc||
      host!==v.panel||host?.localName!=='ha-panel-app'||host.panel?.url_path!==slug||
      host.shadowRoot?.querySelector('iframe')!==el||location.pathname!=='/'+slug||
      v.previousFrame&&(v.previousFrame.isConnected||el===v.previousFrame))return false;
   const cmd=v.conn.commands?.get(id);
   return !!cmd&&(watch?typeof cmd.callback==='function'&&Object.getPrototypeOf(cmd.callback)===Function.prototype:!Object.hasOwn(cmd,'callback'));
  },{id:r.id,watch,actor:data.owner,slug});
  function labelOutgoing(r,raw,simulated){
   if(!zoneLabelMode||!appFrame)return null;
   const type=r?.type,subscription=r?.subscription;
   const nativeContext=type==='config/label_registry/list'&&labelPhase==='settings'||
    type==='subscribe_events'&&r.event_type==='label_registry_updated'&&labelPhase==='settings';
   const nativeContextOff=type==='unsubscribe_events'&&labelOps.get(subscription)==='context-watch';
   const oldOff=type==='unsubscribe_events'&&labelAppEvent&&!closing&&sent.has(subscription);
   const targetRead=type==='config/entity_registry/get',targetWrite=type==='config/entity_registry/update',
    hostRefresh=type==='config/entity_registry/list_for_display';
   if(!nativeContext&&!nativeContextOff&&!oldOff&&!targetRead&&!targetWrite&&!hostRefresh)return null;
   if(simulated||!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw||denied.length)return false;
   let kind;
   if(targetRead){
    if(closing||labelPhase!=='original'||proofNumber!==2||!helper||labelOriginal!==null||
       !editorExact(r,['id','type','entity_id'])||r.entity_id!==labelProof.entity)return false;
    labelOriginal=r.id;kind='entry';
   }else if(targetWrite){
    if(closing||!zoneLabelSave||labelPhase!=='save'||proofNumber!==2||labelWrite!==null||!labelPreviousEntry||
       !zoneLabelSaveRequest(r,raw,labelProof,data.area,true))return false;
    labelWrite=r.id;kind='save';
   }else if(hostRefresh){
    if(closing||!zoneLabelSave||labelPhase!=='save'||!labelHostEvent||[...labelOps.values()].includes('display-refresh')||
       !editorExact(r,['id','type']))return false;
    kind='display-refresh';
   }else if(oldOff){
    if(!zoneLabelSave||labelPhase!=='save'||!watches.includes(sent.get(subscription))||offs.has(subscription)||
       !editorExact(r,['id','type','subscription']))return false;
    offs.add(subscription);labelOffs.set(r.id,subscription);
    traffic.frame.unsubscribe_events=(traffic.frame.unsubscribe_events??0)+1;kind='old-off';
   }else if(nativeContextOff){
    if([...labelOps.values()].includes('context-off')||!editorExact(r,['id','type','subscription'])||
       !labelResults.has(subscription)||!['settings','close','save','retry','returned'].includes(labelPhase))return false;
    kind='context-off';
   }else{
    kind=type==='subscribe_events'?'context-watch':'context-list';
    if(closing||[...labelOps.values()].includes(kind)||!editorExact(r,kind==='context-watch'?['id','type','event_type']:['id','type']))return false;
   }
   seen.add(r.id);labelOps.set(r.id,kind);return true;
  }
  function labelIncoming(row){
   if(!zoneLabelMode||!row?.id)return null;
   if(labelHostEvents.has(row.id)&&!labelHostAck.has(row.id)){
    if(!editorExact(row,['id','type','success','result'])||row.type!=='result'||row.success!==true||row.result!==null)return false;
    labelHostAck.add(row.id);return true;
   }
   if(row.type==='event'&&appFrame){
    const fromApp=sent.get(row.id)==='entity_registry_updated',fromHost=labelHostEvents.has(row.id);
    if(fromApp||fromHost){
     if(fromHost&&!labelHostAck.has(row.id))return false;
     if(!zoneLabelSave||labelPhase!=='save'||labelWrite===null||fromApp&&labelAppEvent||fromHost&&labelHostEvent||
        !zoneLabelRegistryEvent(row,row.id,labelProof)||labelRegistryEvent&&!zoneLabelSame(labelRegistryEvent,row.event))return false;
     labelRegistryEvent=row.event;if(fromApp)labelAppEvent=true;else labelHostEvent=true;
     settleLabel();return true;
    }
    if(labelOps.get(row.id)==='context-watch')return false;
   }
   const kind=labelOps.get(row.id);if(!kind)return null;
   if(labelResults.has(row.id)||!editorExact(row,['id','type','success','result'])||row.type!=='result'||row.success!==true)return false;
   if(kind==='entry'){
    if(!zoneLabelEntry(row.result,labelProof,data.area,[labelProof.keep]))return false;
    labelPreviousEntry=row.result;
   }else if(kind==='save'){
    if(!zoneLabelSaveAnswer(row,labelPreviousEntry,labelProof,data.area,labelWrite))return false;
    labelWriteAck=true;
   }else if(kind==='display-refresh'){
    const rows=row.result?.entities,found=Array.isArray(rows)?rows.filter(x=>x?.ei===labelProof.entity):[];
    if(found.length!==1||found[0].ai!==data.area||found[0].pl!==labelProof.platform||!zoneLabelSet(found[0].lb,[labelProof.keep,labelProof.tag]))return false;
    labelRefresh=true;
   }else if(kind==='context-list'){
    if(!Array.isArray(row.result)||!zoneLabelSame(row.result.map(x=>x.label_id).sort(),['direct_fixture_keep','direct_fixture_zone','habitus_zone']))return false;
   }else{
    if(row.result!==null)return false;
    if(kind==='old-off')labelOffAck.add(row.id);
   }
   labelResults.add(row.id);settleLabel();return true;
  }
  async function forwardLabel(r,raw){
   const kind=labelOps.get(r.id);
   if(kind==='entry'){
    if(!proofReady()||!await clicked()||!await physical(appFrame)||!await owner.evaluate((v,entity)=>{
     const m=v.host.shadowRoot.querySelector('ha-more-info-dialog');
     return m?._entityId===entity&&m._open===true&&v.host.hass.states[entity]===v.sample&&v.requests.length===1&&v.requests[0]===true;
    },labelProof.entity))throw Error('Retired label Original');
   }else if(kind==='save'){
    if(!proofReady()||!await labelSaveCurrent()||!await labelHostCommand(r,false))throw Error('Retired stock label Save');
   }else if(kind==='context-list'||kind==='context-watch'){
    if(!proofReady()||!await labelSettingsCurrent()||!await labelHostCommand(r,kind==='context-watch'))throw Error('Retired label context');
   }else if(kind==='display-refresh'){
    if(!labelHostEvent||!await physical(appFrame)||!await labelHostCommand(r,false))throw Error('Retired display refresh');
   }else if(kind==='old-off'){
    if(!labelAppEvent||!await physical(appFrame))throw Error('Retired label watch disposal');
   }else if(kind==='context-off'){
    if(!await physical(appFrame)||!await labelHostCommand(r,false))throw Error('Retired label context disposal');
   }else throw Error('Unknown label operation');
   return true;
  }
  const mount={attempts:0,current:0,last:'none'};
  let editorOriginalFirstFrameKind=null,conditionOriginalFirstFrameKind=null;
  let firstFrame=null,firstHTTP=null,firstBrainAssetDenial=null,brainSubstep=null,brainFocusFailure=null,brainMarkerReveal=null,brainRectFailure=null;
  let miniSubstep=null,miniDenial=null;
  const recordMiniSubstep=value=>{if(failureTelemetry)miniSubstep=value;};
  const noteMiniDenial=(reason,path,phase=null)=>{
   if(!failureTelemetry||miniDenial)return;
   const kind=path==='assets/app-panel/brain-anatomy-slots-v1.js'?'slots-module':currentMiniModules.has(path)?'module':path===currentMiniMeta?'metadata':
    currentMiniGeometry.has(path)?path.endsWith('.vertices.bin')?'overview-vertices':path.endsWith('.indices.bin')?'overview-indices':'overview-ranges':'other';
   let limit=null,count=null;
   const deviceMini=phase==='device-return-mini';
   if(deviceMini&&(hueFailureMode!=='--hue-original-device'||stage!=='stock-main-hue-device-return'||![320,1280].includes(width)))return;
   if(deviceMini||['mini','full-overview','full-zone','observation-return-mini'].includes(phase)){
    // The returned document's phase count is independent; only the limit
    // uses the existing immutable initial-Mini asset roster.
    limit=currentMiniAssetLimit(path,deviceMini?'mini':phase);
    const n=currentMiniCounts.get(phase+'|'+path)??0;
    if(deviceMini&&(![1,2].includes(limit)||!Number.isSafeInteger(n)||n<0||n>limit))return;
    if(Number.isSafeInteger(n)&&n>=0&&n<=1000)count=n;
   }else phase=null;
   if(reason==='scope'&&limit!==null&&count!==null&&count>=limit)reason='count';
   miniDenial=Object.freeze({kind,reason,phase,count,limit});
  };
  const noteTemperatureHistoryDenial=reason=>{if(failureTelemetry&&!miniDenial)miniDenial=Object.freeze({kind:'sensor-history-module',reason,phase:'selection',count:temperatureHistoryReceipt?1:0,limit:1});};
  failureContext=()=>({substep:brainSubstep,frameReason:brainFocusFailure?.frameReason,poseReason:brainFocusFailure?.poseReason,httpReason:firstHTTP,miniSubstep,miniDenial});
  const frameReasons=Object.freeze(['frame-record','draw-count','canvas-lifetime','stage-roster','paintability','dimensions','frame-size','frame-retired','pose-or-final-frame','exception']);
  const poseReasons=Object.freeze(['probe-fault','pose-record','pose-basis','pose-stage','pose-scope','pose-level','pose-revision','pose-value','would-read','exception','unavailable']);
  const focusBooleans=Object.freeze(['frameCurrent','sameFrameId','sameFrameSerial','sameCanvasSize','sameStageSize','basisCurrent','sameScene','sameScope','samePose','samePoseSerial',
   'lastRevisionSame','revisionPlusOne','sameLastSemanticDraw','sameDrawSize','noFlightOrTransfer']);
  const recordFocusFailure=value=>{
   if(stage!=='stock-main-brain-zone-a'||brainSubstep!=='focus-frame'||!value||Array.isArray(value)||
      Object.keys(value).length!==focusBooleans.length+2||!Object.hasOwn(value,'frameReason')||!Object.hasOwn(value,'poseReason')||
      !frameReasons.includes(value.frameReason)||!poseReasons.includes(value.poseReason)||
      !focusBooleans.every(key=>Object.hasOwn(value,key)&&typeof value[key]==='boolean'))return;
   brainFocusFailure=Object.freeze({frameReason:value.frameReason,poseReason:value.poseReason,...Object.fromEntries(focusBooleans.map(key=>[key,value[key]]))});
  };
  const rectDeltas=Object.freeze(['dx','dy','dw','dh']),rectDimensions=Object.freeze(['stageWidth','stageHeight','canvasWidth','canvasHeight']);
  const rectBooleans=Object.freeze(['badX','badY','badWidth','badHeight','markerEpoch','sameFrameId','sameFrameSerial','sameCanvasSize','sameStageSize','samePoseSerial','sameScene','sameScope','samePose','revisionPlusOne']);
  const rectStyleNumbers=Object.freeze(['borderX','borderY','paddingX','paddingY']);
  const rectStyleBooleans=Object.freeze(['canvasAbsolute','canvasInsetZero','canvasBorderBox','stageBorderBox','directCanvasParent']);
  const exactRectFields=(value,keys)=>{
   if(!value||Array.isArray(value)||Reflect.ownKeys(value).length!==keys.length)return null;
   const out={};for(const key of keys){
    const d=Object.getOwnPropertyDescriptor(value,key);if(!d?.enumerable||!Object.hasOwn(d,'value'))return null;
    out[key]=d.value;
   }return out;
  };
  const recordRectFailure=value=>{
   if(stage!=='stock-main-brain-zone-a'||brainSubstep!=='focus-frame')return;
   const out=exactRectFields(value,['slot',...rectDeltas,...rectDimensions,...rectBooleans,'style']);
   if(!out||!Number.isInteger(out.slot)||out.slot<0||out.slot>=13||
      !rectDeltas.every(key=>Number.isFinite(out[key])&&Math.abs(out[key])<=4096)||
      !rectDimensions.every(key=>Number.isFinite(out[key])&&out[key]>0&&out[key]<=4096)||
      !rectBooleans.every(key=>typeof out[key]==='boolean')||
      !['badX','badY','badWidth','badHeight'].some(key=>out[key]===true))return;
   if(out.style!==null){
    const style=exactRectFields(out.style,[...rectStyleNumbers,...rectStyleBooleans]);
    if(!style||!rectStyleNumbers.every(key=>Number.isFinite(style[key])&&style[key]>=0&&style[key]<=128)||
       !rectStyleBooleans.every(key=>typeof style[key]==='boolean'))return;
    out.style=Object.freeze(style);
   }
   brainRectFailure=Object.freeze(out);
  };
  const recordMarkerReveal=value=>{
   if(stage!=='stock-main-brain-zone-a'||!['member-visible','member-reveal'].includes(brainSubstep)||!value||Array.isArray(value)||
      Object.keys(value).length!==4||!['slot','initialVisible','steps','visible'].every(key=>Object.hasOwn(value,key))||
      !Number.isInteger(value.slot)||value.slot<0||value.slot>=13||!Number.isInteger(value.steps)||value.steps<0||value.steps>6||
      typeof value.initialVisible!=='boolean'||typeof value.visible!=='boolean'||
      value.initialVisible&&(value.steps!==0||!value.visible)||value.steps===0&&value.visible!==value.initialVisible)return;
   brainMarkerReveal=Object.freeze({slot:value.slot,initialVisible:value.initialVisible,steps:value.steps,visible:value.visible});
  };
  const brainSubsteps=Object.freeze(["detail-owner","focus-before-frame","focus-frame","focus-identity","focus-reset","hit-choice","member-click","member-focus","member-heading","member-reveal","member-values","member-visible","open-zone-a","partial-no-anatomy","selected-draw","selected-fit","selected-frame","selected-identity","selected-reset","selected-wheel","zone-heading","zone-history","zone-history-depth","zone-level","zone-no-path","zone-owner"]);
  const recordBrainSubstep=value=>{if(stage==='stock-main-brain-zone-a'&&brainSubsteps.includes(value))brainSubstep=value;};
  const forwarded=new Set(),blocked=[],tracked=[],collisions=new Set(),sentToCore={beforeFrame:0,afterFrame:0};
  let blockedTotal=0;
  const progress=keys=>({classified:keys.filter(k=>[...sent.values()].includes(k)).length,
   forwarded:keys.filter(k=>forwarded.has(k)).length,ack:keys.filter(k=>acked.has(k)).length,
   notForwarded:keys.filter(k=>[...sent.values()].includes(k)&&!forwarded.has(k)),
   outstanding:keys.filter(k=>forwarded.has(k)&&!acked.has(k)),missing:keys.filter(k=>!acked.has(k))});
  function noteFrame(r,simulated,duplicate){
   blockedTotal++;if(blocked.length>=32)return;
   const value=r&&!Array.isArray(r)?Object.getOwnPropertyDescriptor(r,'type')?.value:null;
   const type=typeof value==='string'&&value.length<=80&&/^[a-z0-9_]+(?:\/[a-z0-9_]+){0,4}$/.test(value)?value:'other';
   const valid=Number.isSafeInteger(r?.id)&&r.id>0;
   const reason=!passive(r,simulated)?'passive':type==='auth'?'auth':!valid?'invalid-id':duplicate?'duplicate-id':
    type==='auth/current_user'?'actor':type==='unsubscribe_events'?'off':closing?'closing':simulated?'ingress':
    type==='ping'?'ping':type!=='subscribe_events'&&!lists.includes(type)?'phase':!actorConfirmed?'actor':'registry';
   const phase=closing?'closing':!afterLogin?'bootstrap':!appFrame?'host-before-frame':!attested?'frame-before-attest':
    !actorConfirmed?'frame-before-user':!watches.every(k=>acked.has(k))?'frame-watch':'frame-registry';
   blocked.push({type,reason,phase,actor:actorConfirmed,attested,simulated,watch:progress(watches),list:progress(lists)});
   tracked.push(valid&&!duplicate?r.id:null);
  }
  if(mainApp)diagnose=async error=>{
   const sites=[...String(error?.stack??'').matchAll(/^[ \t]*at [^\r\n]*[/\\]test_app_direct_stock_cockpit_browser\.cjs:(\d{1,5}):(\d{1,5})\)?$/gm)]
    .slice(0,2).map(m=>[Number(m[1]),Number(m[2])]);
   const helperSites=m3?[...String(error?.stack??'').matchAll(/^[ \t]*at [^\r\n]*[/\\]app_direct_brain_fixture_helpers\.cjs:(\d{1,5}):(\d{1,5})\)?$/gm)]
    .slice(0,2).map(m=>[Number(m[1]),Number(m[2])]):[];
   const reasons=['actor response','actor failed','socket','result','frame','owner','origin','outside','http','document','proxy','upstream','fulfill',...(m3?['brain-asset','helper']:[])];
   const counts={};let first=null;
   for(const item of denied){
    const key=reasons.includes(item)?item:'other';first??=key;counts[key]=(counts[key]??0)+1;
   }
   const ids=tracked.map(id=>collisions.has(id)?null:id),active=[...sent].filter(([,k])=>watches.includes(k));
   const proof={stage,sites,first,counts,firstFrame,firstHTTP,mount:{...mount},sentToCore:{...sentToCore},blocked:[...blocked],overflow:blockedTotal-blocked.length,
    frameBound:!!appFrame,sockets,authFrames,tokenPosts:tokens,loginSteps,popups,
    attest:{posted,request:!!postRequest,available:attested,fulfilled:postFulfilled,response:postResponse,finished:postDone},
    currentUser:{host:traffic.host['auth/current_user']??0,app:traffic.frame['auth/current_user']??0,
     confirmed:actorConfirmed,totalReceipts:actorReceipts,pending:actorRequests.size},
    watches:progress(watches),lists:progress(lists),off:offs.size,writes:writes.length,custom:custom.length,
    ...(m3?{firstBrainAssetDenial,brainSubstep,helperSites,brainFocusFailure,brainMarkerReveal,...(brainRectFailure?{brainRectFailure}:{})}:{})};
   // Snapshot first. Only a live, matching connection's subscription callback can prove its realm.
   const realms=owner&&await bounded(owner.evaluate((v,{keys,actor})=>{
    if(document!==v.doc||!v.host.isConnected||v.host.hass.user?.id!==actor||v.host.hass.user.is_admin!==true||
       v.host.hass.connection!==v.conn||v.conn.socket!==v.socket||
       v.socket.readyState!==1||!v.conn.connected||!(v.conn.commands instanceof Map))return null;
    const win=v.frame?.isConnected&&v.panel?.shadowRoot?.querySelector('iframe')===v.frame?v.frame.contentWindow:null;
    return keys.map(id=>{
     const command=id&&v.conn.commands.get(id);
     if(!command)return 'unknown';
     const cb=Object.getOwnPropertyDescriptor(command,'callback')?.value;
     if(typeof cb!=='function')return 'no-callback';
     const proto=Object.getPrototypeOf(cb);
     return proto===Function.prototype?'host':win&&proto===win.Function.prototype?'app':'unknown';
    });
   },{actor:data.owner,keys:ids.concat(active.map(([id])=>collisions.has(id)?null:id))}),1000).catch(()=>null);
   const realm=i=>['host','app','no-callback'].includes(realms?.[i])?realms[i]:'unknown';
   proof.blocked.forEach((row,i)=>{row.callbackRealm=realm(i);});
   proof.watchCallbackRealm=Object.fromEntries(active.map(([,k],i)=>[k,realm(ids.length+i)]));
   console.error('M1 failure '+JSON.stringify(proof));
  };
  const physical=async f=>{
   mount.attempts++;mount.last='owner-or-frame';
   if(!owner||f.parentFrame()!==p.mainFrame()||appFrame&&appFrame!==f||!await currentOwner())return false;
   mount.last='element';const el=await f.frameElement();
   try{const same=await owner.evaluate((v,{el,slug})=>{
    const host=el.getRootNode().host;
    if(!el.isConnected||el.ownerDocument!==v.doc||host?.localName!=='ha-panel-app'||host.panel?.url_path!==slug||
       host.shadowRoot.querySelector('iframe')!==el||location.pathname!=='/'+slug)return false;
    if(v.previousFrame&&(v.previousFrame.isConnected||el===v.previousFrame))return false;
    v.frame??=el;v.panel??=host;return el===v.frame&&host===v.panel;
   },{el,slug});
    if(same){mount.current++;mount.last='current';}
    return same;
   }finally{await el.dispose();}
  };
  let proofNumber=1,gesture,helper=false,serviceID,readID,contextID,entry=false,miniLightIdentity=null;
  const journeyOriginalReplies=[];
  let acceptService;
  const serviceAck=actionService&&new Promise(ok=>{acceptService=ok;});
  const proofReady=()=>postRequest&&postFulfilled&&postResponse&&postDone&&postRequest.frame()===appFrame&&
   actorConfirmed&&attested&&posted===proofNumber&&!actorRequests.size;
  const clicked=()=>gesture.evaluate(g=>g.hits===1&&g.valid&&g.current());
  let roleCore=null,roleRefusal=false,resolveRoleOffs;
  const roleOffIds=new Map(),roleOffAcks=new Set(),roleOffDone=roleRevocation&&new Promise(ok=>{resolveRoleOffs=ok;});
  // Cleanup only. A now-read-only stock user may cancel their own four old
  // subscriptions on the exact same physical owner/socket. It is not a
  // reusable active-owner witness and cannot authorize reads/actions.
  const roleCleanupCurrent=async()=>roleRevocation&&roleRefusal&&stage===rolePhase&&!closing&&!denied.length&&!!owner&&
   !!appFrame&&appFrame.parentFrame()===p.mainFrame()&&await owner.evaluate((v,{actor,slug})=>{
    const h=v.host.hass,el=v.frame,panel=v.panel;
    return v.doc===document&&v.host===document.querySelector('home-assistant')&&v.host.isConnected&&h.user?.id===actor&&
     h.connection===v.conn&&v.conn.connected===true&&v.conn.socket===v.socket&&v.socket?.readyState===1&&
     el?.isConnected&&el.ownerDocument===v.doc&&el.getRootNode()?.host===panel&&panel?.isConnected&&
     panel.localName==='ha-panel-app'&&panel.shadowRoot.querySelector('iframe')===el&&location.pathname==='/'+slug;
   },{actor:data.owner,slug});
  // Native device page is a distinct, deliberate stock parent route; it
  // never converts the App's old entity Original offer into device authority.
  const deviceReturnStage='stock-main-hue-device-return',deviceReturnMini='device-return-mini';
  const nativeDevicePath=hueDevice?'/config/devices/device/'+data.device_hue[hueTarget].device:null;
  let deviceLedger=null,deviceMenu=null,devicePhase='app',devicePageProved=false,firstDeviceFrame=null,
   resolveDeviceOutside,resolveDeviceOff;
  const deviceOutsideDone=hueDevice&&new Promise(ok=>{resolveDeviceOutside=ok;});
  const deviceOffDone=hueDevice&&new Promise(ok=>{resolveDeviceOff=ok;});
  const deviceSettle=()=>{if(deviceLedger?.outsideReady())resolveDeviceOutside();if(deviceLedger?.complete())resolveDeviceOff();};
  const deviceMenuClicked=async()=>!!deviceMenu&&await deviceMenu.evaluate(g=>g.hits===1&&g.valid===true).catch(()=>false);
  const deviceParent=async(...paths)=>await currentOwner()&&await owner.evaluate((v,paths)=>
   v.doc===document&&v.host===document.querySelector('home-assistant')&&v.host.hass.connection===v.conn&&
   v.conn.socket===v.socket&&paths.includes(location.pathname),paths);
  const deviceOutsideCurrent=async()=>hueDevice&&devicePhase==='outside'&&!closing&&!denied.length&&
   await deviceMenuClicked()&&await deviceParent(nativeDevicePath);
  const deviceReturnCurrent=async()=>hueDevice&&devicePhase==='returning'&&devicePageProved&&deviceLedger?.outsideReady()&&
   await deviceMenuClicked()&&await deviceParent('/'+slug);
  // Same immutable current Mini contract in a NEW physical App document,
  // not a second permission or widened old phase. Gate it by the new
  // current owner/selected zone, and independently audit its own bytes.
  const deviceReturnBasis=()=>hueDevice&&devicePhase==='returning'&&devicePageProved&&deviceLedger?.outsideReady()&&
   firstDeviceFrame?.isDetached()&&appFrame!==firstDeviceFrame&&!!currentMiniRootReceipt&&
   currentMiniRootReceipt.id===deviceOldRoot?.id&&proofNumber===3;
  const deviceMiniCounts=counts=>new Map([...counts].filter(([key])=>key.startsWith(deviceReturnMini+'|')).map(([key,n])=>['mini|'+key.slice(deviceReturnMini.length+1),n]));
  const deviceMiniOffer=(path,counts)=>{
   if(!deviceReturnBasis())return null;
   const offer=currentMiniOffer(path,'mini',deviceMiniCounts(counts));
   return offer?{...offer,key:deviceReturnMini+'|'+path}:null;
  };
  let hueBearer=null,hueConfigRequest=null,hueConfigAccepted=false,hueServiceId=null,hueContext=null;
  let hueCoreRows=null,hueStateRequest=null,hueStateReceipt=null,hueStateDelivered=false,hueFinalId=null,hueFinalAnswer=null,hueRoleCore=null,hueRoleRefused=false,resolveHueState,releaseHueState,resolveHueOffs;
  const hueOffs=new Map(),hueOffAcks=new Set(),hueStateReady=hueCheckMode&&new Promise(ok=>{resolveHueState=ok;});
  // Hold the single genuine response until the driver witnesses its predecessor;
  // no timer sleeps or racing final actor receipt in the positive path.
  const hueStateHold=hueCheckMode&&new Promise(ok=>{releaseHueState=ok;});
  const hueOffDone=hueCheckMode===hueCheckFixture.revoked&&new Promise(ok=>{resolveHueOffs=ok;});
  const hueStage=()=>proofNumber===2&&stage==='scene-hue-config'||proofNumber===3&&stage==='scene-hue-start'||
   !!hueCheckMode&&proofNumber===4&&stage===hueCheckFixture.phase;
  const hueCurrent=async()=>hueScene&&!closing&&!denied.length&&!!gesture&&hueStage()&&
   await clicked()&&await physical(appFrame)&&await currentOwner()&&await owner.evaluate((v,{target,peer,scene,anchor,post,ctx})=>{
    const h=v.host.hass,s=h.states;
    return !v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&location.href===v.url&&
     s[peer]===v.huePeer&&s[peer].state==='off'&&
     (post?s[target]===v.hueTargetAfter&&s[scene]===v.hueSceneAfter&&s[target].state==='on'&&s[scene].context.id===ctx:
     s[target]===v.hueTarget&&s[scene]===v.hueScene&&s[target].state==='off'&&s[scene].state==='unknown')&&
     JSON.stringify(s[scene].attributes.entity_id)===JSON.stringify([target])&&s[anchor].state==='on';
   },{target:hueTarget,peer:huePeer,scene,anchor:data.anchor,post:stage===hueCheckFixture.phase,ctx:hueContext});
  const hueCleanupCurrent=async()=>hueCheckMode===hueCheckFixture.revoked&&hueRoleCore&&hueRoleRefused&&stage===hueCheckFixture.phase&&
   !closing&&!denied.length&&!!owner&&!!appFrame&&appFrame.parentFrame()===p.mainFrame()&&await owner.evaluate((v,{actor,slug})=>{
    const h=v.host.hass,el=v.frame,panel=v.panel;
    return v.doc===document&&v.host===document.querySelector('home-assistant')&&v.host.isConnected&&h.user?.id===actor&&
     h.connection===v.conn&&v.conn.connected===true&&v.conn.socket===v.socket&&v.socket?.readyState===1&&el?.isConnected&&el.ownerDocument===v.doc&&
     el.getRootNode()?.host===panel&&panel?.isConnected&&panel.shadowRoot?.querySelector('iframe')===el&&location.pathname==='/'+slug;
   },{actor:data.owner,slug});
  const hueReady=()=>hueScene&&authenticated&&!!appFrame&&!closing&&!denied.length&&acked.size===7&&proofReady();
  const observationReturnBasis=()=>currentMiniStock&&!!observationMode&&observationReturnArmed&&!!currentMiniRootReceipt&&
   Number.isSafeInteger(singletonMiniCanvasId)&&singletonMiniCanvasId>0&&proofNumber===2&&!!observationAsset&&observationHistoryReceipt&&
   (observationMode==='--zone-observation'?observationLocalRequests.length===2&&observationLocalReplies.length===2:
    observationMode==='--zone-observation-stale'&&!!observationHeld&&observationLocalRequests.length===1&&observationLocalReplies.length===1);
  const miniPhaseRow=phase=>{
   if(phase===currentMiniStage&&currentMiniStock&&currentMiniRootReceipt)return {entity:data.anchor,name:'Direct Fixture Zone',state:'on',proof:1};
   if(phase===currentObservationReturnStage&&observationReturnBasis())return {entity:data.anchor,name:'Direct Fixture Zone',state:'on',proof:2};
   if(phase===deviceReturnStage&&deviceReturnBasis())return {entity:data.anchor,name:'Direct Fixture Zone',state:'on',proof:3};
   if(zoneBJourney&&journeyMiniStages.includes(phase))return {entity:journey.anchor,name:journey.name,state:'off',proof:phase==='journey-select'?1:phase==='journey-condition-back-zone'?4:2};
   const row=m3?.miniPhase(phase);return row?{...row,proof:phase==='stock-main-mini-a'?1:2}:null;
  };
  const miniRouteBasis=(phase,f,row=miniPhaseRow(phase))=>{
   const live=miniPhaseRow(phase);
   return !!row&&!!live&&!!miniBrain&&phase===stage&&f===appFrame&&!closing&&!denied.length&&sent.size===7&&acked.size===7&&
    live.entity===row.entity&&live.name===row.name&&live.state===row.state&&live.proof===row.proof&&proofNumber===row.proof&&
    !!proofReady()&&(phase==='stock-main-mini-a'||phase==='journey-select'||phase===currentMiniStage&&currentMiniStock&&!!currentMiniRootReceipt||
     phase===currentObservationReturnStage&&observationReturnBasis()||phase===deviceReturnStage&&deviceReturnBasis()||!!entry&&!!readID);
  };
  const miniRouteCurrent=async(phase,f,row=miniPhaseRow(phase))=>{
   const basis=()=>miniRouteBasis(phase,f,row);
   const mountCurrent=()=>f.evaluate(miniBrain.miniMountCurrent,{anchor:row.entity,name:row.name,state:row.state});
   if(!basis()||!await physical(f)||!basis()||!await mountCurrent()||!basis())return false;
   // The final physical owner await can retire either the phase or the actual
   // selected mount. Observe the same mount again before a synchronous gate.
   return !!(await physical(f))&&basis()&&!!(await mountCurrent())&&basis();
  };
  const temperatureHistoryBasis=f=>singletonTemperatureHistoryMode&&stage==='stock-main-selection'&&!!temperatureHistoryRegistry&&
   !!temperatureHistoryGesture&&Number.isSafeInteger(singletonMiniCanvasId)&&singletonMiniCanvasId>0&&f===appFrame&&!closing&&!denied.length&&
   proofNumber===1&&sent.size===7&&acked.size===7&&!!proofReady();
  const temperatureHistoryCurrent=async f=>{
   const basis=()=>temperatureHistoryBasis(f),witness=()=>temperatureHistoryGesture.evaluate(g=>g.current());
   return basis()&&!!(await physical(f))&&basis()&&!!(await witness())&&basis()&&!!(await physical(f))&&basis()&&!!(await witness())&&basis();
  };
  const currentFullBasis=f=>currentMiniStock&&!!currentMiniRootReceipt&&(mediaBrain?stage==='stock-media-zone':!!m5&&stage==='m5-zone')&&f===appFrame&&!closing&&!denied.length&&
   sent.size===7&&acked.size===7&&proofNumber===1&&!!proofReady();
  const currentStockAssetBasis=(phase,f)=>phase==='mini'?miniRouteBasis(currentMiniStage,f):
   phase==='observation-return-mini'?miniRouteBasis(currentObservationReturnStage,f):phase===deviceReturnMini?miniRouteBasis(deviceReturnStage,f):currentFullBasis(f);
  const currentFullLevel=f=>f.evaluate(miniBrain.currentSingletonFullMountPhase,data.anchor);
  const currentStockAssetCurrent=async(phase,f)=>{
   if(phase==='mini')return miniRouteCurrent(currentMiniStage,f);
   if(phase==='observation-return-mini')return miniRouteCurrent(currentObservationReturnStage,f);
   if(phase===deviceReturnMini)return miniRouteCurrent(deviceReturnStage,f);
   if(!['full-overview','full-zone'].includes(phase))return false;
   const level=phase.slice(5),basis=()=>currentFullBasis(f);
   if(!basis()||!await physical(f)||!basis()||await currentFullLevel(f)!==level||!basis())return false;
   return !!(await physical(f))&&basis()&&await currentFullLevel(f)===level&&basis();
  };
  const verifyCurrentMiniAssets=async phase=>{
   const rows=[...currentMiniAssets.values()].filter(row=>row.phase===phase);
   assert(phase===deviceReturnMini?currentMiniAudit(deviceMiniCounts(currentMiniCounts),'mini'):currentMiniAudit(currentMiniCounts,phase));assert.equal(rows.length,[...currentMiniCounts].filter(([key])=>key.startsWith(phase+'|')).reduce((n,[,count])=>n+count,0));
   await bounded(Promise.all(rows.map(async row=>{
    if(row.checked)return;assert(row.delivery&&await row.finished);await row.delivery;
    const response=await row.req.response();assert(response&&response.request()===row.req&&response.status()===200&&response.frame()===row.frame&&row.req.frame()===row.frame);
    const raw=await response.body();assert.equal(raw.length,row.pin.bytes);assert.equal(require('node:crypto').createHash('sha256').update(raw).digest('hex'),row.pin.sha256);row.checked=true;
   })));
  };
  const observationClick=async()=>!!observationMode&&!closing&&!denied.length&&!!gesture&&appFrame&&stage==='observation'&&proofNumber===2&&
   await clicked()&&await physical(appFrame)&&await owner.evaluate((v,ids)=>{
    const rows=v.host.hass.states;
    return !v.requests?.length&&!history.state?.dialog&&!history.state?.dialogData&&[ids.root,ids.relevant,ids.ignored].every(id=>rows[id]?.state==='on');
   },{root:observation?.root.entity_id,relevant:observation?.relevant.entity_id,ignored:observation?.ignored.entity_id});
  const afterrunClick=async()=>!!afterrunMode&&!closing&&!denied.length&&!!gesture&&!!appFrame&&
   ((stage===afterrunFixture.configuredPhase&&proofNumber===2)||(stage===afterrunFixture.comparePhase&&proofNumber===3))&&
   await clicked()&&await physical(appFrame)&&await owner.evaluate((v,identity)=>{
    const s=v.host.hass.states;
    return v.afterrunSamples?.every(sample=>s[sample.entity_id]===sample)&&
     s[identity.anchor]?.state==='on'&&s[identity.anchor]?.attributes?.device_class==='occupancy'&&
     s[identity.entity]?.state==='on'&&s[identity.entity]?.attributes?.id===identity.id&&
     s[identity.entity]?.attributes?.current===0&&s[identity.entity]?.attributes?.last_triggered===null&&
     s[identity.timer]?.state==='idle'&&Number(s[identity.helper]?.state)===10&&s[identity.motion]?.state==='off'&&
     !v.requests.length&&location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData;
   },afterrunFixture.identity);
  const effectClick=async (probe=null)=>!!m5&&!closing&&!denied.length&&!!gesture&&appFrame&&
   (stage==='m5-rule'&&proofNumber===2||stage==='m5-trace'&&proofNumber===3)&&
   (probe===null?await clicked():await gesture.evaluate((g,p)=>{
    const valid=g.hits===1&&g.valid&&g.current();
    if(valid)try{g.attachClientTrace?.(p);}catch{/* diagnostic unavailable, never grant */}
    return valid;
   },probe))&&await physical(appFrame)&&await owner.evaluate((v,{k,s})=>{
    const rows=v.host.hass.states;
    return !v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&
     rows[k.motion]?.context.id===s.parent&&rows[k.motion].state==='on'&&rows[k.rule]?.attributes.current===0&&
     rows[k.timer]?.state==='active'&&rows[k.timer].attributes.finishes_at===s.end&&Date.parse(s.end)>Date.now()&&
     rows[k.output]?.state==='on'&&[k.rule,k.timer,k.output].every(id=>rows[id].context.id===s.context&&
      rows[id].context.parent_id===s.parent&&rows[id].context.user_id===null);
   },{k:m5.ids,s:m5.seed});
  const journeyConditionClick=async(requireOriginal=false)=>{
   if(!conditionReader||closing||denied.length||!gesture||!appFrame||
      !((stage==='journey-condition-read'&&proofNumber===3&&!requireOriginal)||(stage==='journey-condition-original'&&proofNumber===4)))return false;
   if(!await physical(appFrame)||!await clicked())return false;
   const valid=await owner.evaluate((v,{j,key,count,original,actor})=>{
    const s=v.host.hass.states,r=s[j.rule],m=v.host.shadowRoot.querySelector('ha-more-info-dialog');
    return v.host.hass.user.id===actor&&v.host.hass.user.is_admin===true&&r===v.conditionRuleSample&&
     r?.state==='on'&&r.attributes.id===key&&r.attributes.current===0&&r.attributes.last_triggered===null&&
     s[j.anchor]?.state==='off'&&s[j.light]===v.sample&&v.sample.state==='off'&&s[j.scene]?.state==='unknown'&&
     v.requests.length===count&&v.requests.every(Boolean)&&(original?
      (!m||(m._entityId??m.entityId)===j.rule):
      location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData);
   },{j:journey,key:journeyConditionKey,count:requireOriginal?2:1,original:requireOriginal,actor:data.owner});
   return !!valid&&!closing&&!denied.length&&await physical(appFrame)&&await clicked();
  };
  const liveAction=async()=>!closing&&!denied.length&&await physical(appFrame)&&await clicked()&&
    await owner.evaluate((v,{id,opening,fan,climate,vacuum,media,previous})=>v.host.hass.states[id]===v.sample&&
    (media?v.sample.state===(opening?media.after:media.state)&&v.sample.attributes.supported_features===media.features&&v.host.hass.states[media.peer]===v.peer:
     fan?v.sample.state==='on'&&v.sample.attributes?.percentage===(opening?100:40)&&v.sample.attributes.percentage_step===20&&v.sample.attributes.supported_features===1:
     vacuum?v.sample.state===(opening?'cleaning':'docked')&&v.sample.attributes?.supported_features===(8192|4096|4|16)&&v.sample.attributes.battery_level===73:
     climate?v.sample.state==='heat'&&v.sample.attributes?.temperature===(opening?21.5:21)&&v.sample.attributes.current_temperature===19.5&&
      v.sample.attributes.target_temp_step===.5&&v.sample.attributes.temperature_unit==='°C'&&v.sample.attributes.supported_features===1&&
      v.sample.attributes.min_temp===10&&v.sample.attributes.max_temp===30&&v.sample.attributes.hvac_action==='heating':v.sample.state===(opening?'on':'off'))&&
    v.requests.length===previous&&v.requests.every(Boolean)&&location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData,
    {id:actionEntity,opening:actionService&&proofNumber===3,fan:dailyFan,climate:dailyClimate,vacuum:dailyVacuum,media:mediaProof,previous:zoneBOriginalRepeat?proofNumber-2:0});
  function actionFrame(r,raw){
   if(!(actionService||brainOriginal||zoneBJourney||hueDevice)||!appFrame||closing||denied.length||!actorConfirmed||!attested||posted!==proofNumber||
      !Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id)||JSON.stringify(r)!==raw)return false;
   if(r.type==='call_service'){
    if(!actionService||proofNumber!==2||serviceID||Object.keys(r).length!==6||r.return_response!==false)return false;
    if(dailyMedia){
     if(stage!=='stock-main-media-action'||r.domain!=='media_player'||r.service!==mediaProof.service||
        !editorExact(r.service_data,['entity_id'])||r.service_data.entity_id!==mediaProof.entity)return false;
    }else if(dailyFan){
     if(stage!=='stock-main-fan-speed'||r.domain!=='fan'||r.service!=='set_percentage'||
        !editorExact(r.service_data,['entity_id','percentage'])||r.service_data.entity_id!==fanProof.entity||r.service_data.percentage!==100)return false;
    }else if(dailyClimate){
     if(stage!=='stock-main-climate-plus'||r.domain!=='climate'||r.service!=='set_temperature'||
        !editorExact(r.service_data,['entity_id','temperature'])||r.service_data.entity_id!==climateProof.entity||r.service_data.temperature!==21.5)return false;
    }else if(dailyVacuum){
     if(stage!=='stock-main-vacuum-start'||r.domain!=='vacuum'||r.service!=='start'||!editorExact(r.service_data,['entity_id'])||r.service_data.entity_id!==vacuumProof.entity)return false;
    }else if(r.domain!=='light'||r.service!=='turn_on'||r.service_data?.entity_id!==data.light||Object.keys(r.service_data).length!==1)return false;
    serviceID=r.id;
   }else{
    if(r.type!=='config/entity_registry/get'||proofNumber!==(zoneBOriginalRepeat?journeyOriginalReplies.length+2:actionService?3:2)||!helper||actionService&&!contextID||dailyFan&&stage!=='stock-main-fan-original'||dailyClimate&&stage!=='stock-main-climate-original'||dailyMedia&&stage!=='stock-main-media-original'||dailyVacuum&&stage!=='stock-main-vacuum-original'||readID||
       Object.keys(r).length!==3||r.entity_id!==actionEntity)return false;
    if(zoneBOriginalRepeat&&(journeyOriginalReplies.length>=2||stage!==(proofNumber===2?'journey-original':'journey-original-repeat')))return false;
    if(hueDevice&&(stage!=='stock-main-hue-device-original'||proofNumber!==2||devicePhase!=='app'))return false;
    readID=r.id;
   }
   seen.add(r.id);return true;
  }
  function actionResult(row){
   if(row.type!=='result'||row.success!==true)return false;
   if(row.id===serviceID){
    const ctx=row.result?.context;
    if(contextID||!ctx||typeof ctx.id!=='string'||!ctx.id||ctx.user_id!==data.owner||ctx.parent_id!==null)return false;
    contextID=ctx.id;acceptService();
   }else{
    if(entry||row.result?.entity_id!==actionEntity||row.result.area_id!==actionArea||zoneBJourney&&(row.result.id!==journey.registry||row.result.unique_id!==journey.uid)||miniMode&&(!miniLightIdentity||row.result.id!==miniLightIdentity.id||row.result.unique_id!==miniLightIdentity.uid||row.result.platform!==miniLightIdentity.platform))return false;
    if(zoneBOriginalRepeat&&(row.result.platform!=='light'||row.result.hidden_by!==null||row.result.disabled_by!==null||
       !zoneLabelSet(row.result.labels,[journey.tag])))return false;
    if(dailyFan&&(stage!=='stock-main-fan-original'||row.result.id!==fanProof.registry||row.result.unique_id!==fanProof.uid||
       row.result.platform!==fanProof.platform||row.result.hidden_by!==null||row.result.disabled_by!==null||!zoneLabelSet(row.result.labels,[fanProof.tag])))return false;
    if(dailyClimate&&(stage!=='stock-main-climate-original'||row.result.id!==climateProof.registry||row.result.unique_id!==climateProof.uid||
       row.result.platform!==climateProof.platform||row.result.hidden_by!==null||row.result.disabled_by!==null||!zoneLabelSet(row.result.labels,[climateProof.tag])))return false;
    if(dailyMedia&&(stage!=='stock-main-media-original'||row.result.id!==mediaProof.registry||row.result.unique_id!==mediaProof.uid||
       row.result.platform!==mediaProof.platform||row.result.hidden_by!==null||row.result.disabled_by!==null||!zoneLabelSet(row.result.labels,[mediaProof.tag])))return false;
    if(hueDevice&&(stage!=='stock-main-hue-device-original'||!deviceContract.registryEntry(row.result,hueTarget,data.device_hue,data.area)))return false;
    if(dailyVacuum&&(stage!=='stock-main-vacuum-original'||row.result.id!==vacuumProof.registry||row.result.unique_id!==vacuumProof.uid||
       row.result.platform!==vacuumProof.platform||row.result.hidden_by!==null||row.result.disabled_by!==null||!zoneLabelSet(row.result.labels,[vacuumProof.tag])))return false;
    entry=true;
   }
   return true;
  }
  // Stock 20261125 dashboard only. These IDs can never attest an App read.
  const brands='brands/access_token',httpConfig='http/config',labs='labs/subscribe';
  const hostOps=new Map(),hostAck=new Set();
  let challenge=null,authenticated=false,winter=false,checking=0,releaseHost;
  const hostReady=mainApp&&new Promise(ok=>{releaseHost=ok;});
  const settleHost=()=>{if(hostOps.size===3&&hostAck.size===3&&winter&&!checking)releaseHost();};
  const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const keys=(v,...names)=>record(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k));
  const hostPhase=type=>{
   const url=new URL(p.url());
   if(!mainApp||appFrame||closing||!authenticated||sockets!==1||authFrames!==1||tokens!==1||loginSteps!==2||
      popups||p.frames().length!==1||url.origin!==origin||url.pathname!=='/profile/dashboard')return false;
   // The stock dashboard can dispatch before the driver's login continuation.
   return type===brands||traffic.host['auth/current_user']===1&&actorReceipts===1&&!actorRequests.size;
  };
  const hostAnswer=(row,type)=>{
   const v=row.result,e=row.event;
   if(row.type==='event'){
    if(type!==labs||!hostAck.has(type)||winter||!keys(row,'id','type','event')||
       !keys(e,'domain','preview_feature','enabled','is_built_in','feedback_url','learn_more_url','report_issue_url')||
       e.domain!=='frontend'||e.preview_feature!=='winter_mode'||e.enabled!==false||e.is_built_in!==true||
       e.feedback_url!==''||e.learn_more_url!==''||e.report_issue_url!=='')return false;
    winter=true;return true;
   }
   if(hostAck.has(type)||!keys(row,'id','type','success','result')||row.type!=='result'||row.success!==true)return false;
   if(type===brands? !keys(v,'token')||typeof v.token!=='string'||!/^[a-f0-9]{1,64}$/.test(v.token):
      type===labs? v!==null:
      !keys(v,'stable','pending','default','revert_at','active_config_type')||!record(v.stable)||!record(v.default)||
      v.pending!==null||v.revert_at!==null||v.active_config_type!=='stable')return false;
   hostAck.add(type);return true;
  };
  function outgoing(r,simulated,raw){
   if(hueScene&&r?.type==='call_service'){
    if(simulated||!hueCommand(r,raw,scene,!!hueReady()&&stage==='scene-hue-start'&&proofNumber===3&&
       hueConfigAccepted&&hueServiceId===null&&!seen.has(r.id)))return false;
    hueServiceId=r.id;seen.add(r.id);return true;
   }
   if(observationMode&&r?.type==='history/history_during_period'){
    if(observationMode==='--zone-observation-no-profile'||simulated||!authenticated||!appFrame||closing||denied.length||
       stage!=='observation'||!proofReady()||acked.size!==7||observationLocalReplies.length!==1||observationHistoryId!==null||
       !observationHistoryPacket(r,raw,observation)||seen.has(r.id))return false;
    observationHistoryId=r.id;seen.add(r.id);traffic.frame[r.type]=(traffic.frame[r.type]??0)+1;return true;
   }
   if(m5&&m5.reads.includes(r?.type)){
    if(simulated||!authenticated||!appFrame||closing||denied.length||acked.size!==7||
       !m5.permit(r,raw,stage,proofNumber===(stage==='m5-rule'?2:3)&&actorConfirmed&&attested&&posted===proofNumber&&!actorRequests.size,seen))return false;
    traffic.frame[r.type]=(traffic.frame[r.type]??0)+1;return true;
   }
   const bootstrap=[brands,httpConfig,labs].includes(r?.type);
   if(bootstrap){
    if(simulated||!hostPhase(r.type)||traffic.host[r.type]||JSON.stringify(r)!==raw)return false;
    if(r.type===labs?!keys(r,'id','type','domain','preview_feature')||r.domain!=='frontend'||r.preview_feature!=='winter_mode':
       !keys(r,'id','type'))return false;
   }else if(!passive(r,simulated))return false;
   const phase=appFrame?traffic.frame:traffic.host;
   phase[r.type]=(phase[r.type]??0)+1;
   if(r.type==='auth'){
    const valid=!appFrame&&++authFrames===1&&Object.keys(r).length===2&&typeof r.access_token==='string'&&!!r.access_token&&r.access_token!==data.token;
    if(valid&&hueScene)hueBearer=r.access_token;
    return valid;
   }
   if(!Number.isSafeInteger(r.id)||r.id<=0||seen.has(r.id))return false;
   seen.add(r.id);
   if(bootstrap)hostOps.set(r.id,r.type);
   if(r.type==='auth/current_user'){
    if(appFrame){
     if(closing||!attested||Object.keys(r).length!==2)return false;
     if(appActor!==null){
      if(!hueCheckFixture.finalActorPacket(r,raw,!!hueCheckMode&&hueStage()&&proofNumber===4&&hueStateDelivered&&
         actorConfirmed&&!actorRequests.size&&hueFinalId===null&&
         (hueCheckMode!==hueCheckFixture.revoked||!!hueRoleCore),hueCheckMode))return false;
      hueFinalId=r.id;
     }else appActor=r.id;
    }
    actorRequests.add(r.id);return true;
   }
   if(!appFrame){
    if(zoneLabelMode&&r.type==='subscribe_events'&&r.event_type==='entity_registry_updated')labelHostEvents.add(r.id);
    return true; // Stock dashboard bootstrap cannot satisfy the App evidence.
   }
   if(r.type==='unsubscribe_events'){
    if(roleRevocation&&roleRefusal&&!closing){
     const owned=new Set([...sent].filter(([,key])=>watches.includes(key)).map(([id])=>id));
     if(simulated||!roleOffPacket(r,raw,stage,roleRefusal&&proofNumber===2&&!denied.length,owned,offs))return false;
     roleOffIds.set(r.id,r.subscription);offs.add(r.subscription);return true;
    }
    if(!closing&&hueRoleRefused){
     const owned=new Set([...sent].filter(([,key])=>watches.includes(key)).map(([id])=>id));
     if(simulated||!hueCheckFixture.offPacket(r,raw,owned,offs,stage===hueCheckFixture.phase&&!!hueRoleCore))return false;
     hueOffs.set(r.id,r.subscription);offs.add(r.subscription);return true;
    }
    if(!closing||Object.keys(r).length!==3||!watches.includes(sent.get(r.subscription))||offs.has(r.subscription))return false;
    offs.add(r.subscription);return true;
   }
   if(closing)return false;
   if(r.type==='ping')return Object.keys(r).length===2;
   if(simulated)return r.type==='supervisor/ingress/validate_session'&&Object.keys(r).length===3&&
    r.session==='fixture-only-session'&&mocks.includes('supervisor/ingress/session');
   const watch=r.type==='subscribe_events'&&watches.includes(r.event_type);
   if(!watch&&!lists.includes(r.type))return false;
   const key=watch?r.event_type:r.type;
   if(!actorConfirmed||Object.keys(r).length!==(watch?3:2)||[...sent.values()].includes(key)||
      !watch&&!watches.every(k=>acked.has(k)))return false;
   sent.set(r.id,key);return true;
  }
  function incoming(row){
   if(roleRevocation&&roleRefusal&&row?.id===appActor)return false;
   if(roleRevocation&&roleOffIds.has(row?.id)){
    if(!roleRefusal||stage!==rolePhase||!roleOffAnswer(row,roleOffIds,roleOffAcks))return false;
    roleOffAcks.add(row.id);if(roleOffAcks.size===4)resolveRoleOffs();return true;
   }
   if(afterrunReader?.wires.has(row?.id))return !!appFrame&&!closing&&!denied.length&&proofReady()&&afterrunReader.reply(row,stage);
   if(hueFinalAnswer!==null&&row?.id===hueFinalId)return false;
   if(hueOffs.has(row?.id)){
    if(hueOffAcks.has(row.id)||!hueCheckFixture.offReply(row,row.id))return false;
    hueOffAcks.add(row.id);if(hueOffAcks.size===4)resolveHueOffs?.();return true;
   }
   if(deviceLedger){
    const value=deviceLedger.incoming(row,devicePhase);
    if(value!==null){if(value)deviceSettle();return value;}
   }
   if(hueScene&&hueServiceId!==null&&row?.id===hueServiceId){
    if(hueContext||!hueReply(row,hueServiceId,data.owner))return false;
    hueContext=row.result.context.id;return true;
   }
   if(observationMode&&observationHistoryId!==null&&row?.id===observationHistoryId){
    if(observationHistoryReceipt||!observationHistoryResult(row,observation))return false;
    observationHistoryReceipt=true;return true;
   }
   const labelResult=labelIncoming(row);if(labelResult!==null){if(labelResult===false)noteLabelContextDenial(labelContextKind(row?.id),'result');return labelResult;}
   if(m5&&m5.wires.has(row?.id))return m5.reply(row);
   if(conditionReader?.wires.has(row?.id))return !!appFrame&&!closing&&!denied.length&&proofReady()&&conditionReader.reply(row,stage);
   if(row?.type==='auth_required'||row?.type==='auth_ok'){
    if(!keys(row,'type','ha_version')||!['2026.12.2','2026.12.3'].includes(row.ha_version)||(editorCase||rulesCurrent||m5||zoneLabelMode||zoneBJourney||observationMode||dailyFan||dailyClimate||dailyVacuum||dailyMedia||houseShared||afterrunMode||roleRevocation||hueDevice)&&row.ha_version!=='2026.12.3'||appFrame||authenticated)return false;
    if(row.type==='auth_required'){if(challenge)return false;challenge=row.ha_version;return true;}
    if(challenge!==row.ha_version||authFrames!==1)return false;
    authenticated=true;return true;
   }
   if(hostOps.has(row?.id)){
    if(!hostAnswer(row,hostOps.get(row.id)))return false;
    settleHost();return true;
   }
   if(zoneBOriginalRepeat&&journeyOriginalReplies.includes(row?.id))return false;
   if((actionService||brainOriginal||zoneBJourney||hueDevice)&&row?.id&&(row.id===serviceID||row.id===readID))return actionResult(row);
   const editorResult=editorIncoming(row);if(editorResult!==null)return editorResult;
   if(editorCase&&row?.type==='event'&&[...editorOffs.values()].includes(row.id))return false;
   if(row?.type==='event'&&sent.has(row.id))return false;
   if(row?.type!=='result')return true;
   if(actorRequests.delete(row.id)){
    if(roleRevocation&&proofNumber===2&&row.id===appActor){
     // An actual stock response on the original authenticated socket
     // after the private disposable Core demotion; never replace the reply.
     if(roleRefusal||!roleRefusalAnswer(row,appActor,data.owner,!!roleCore&&stage===rolePhase&&attested&&posted===2))return false;
     roleRefusal=true;actorReceipts++;return true;
    }
    if(row.id===hueFinalId){
     if(!hueCheckFixture.finalActorReply(row,hueFinalId,data.owner,hueCheckMode))return false;
     hueFinalAnswer=hueCheckMode===hueCheckFixture.revoked?'revoked':'admin';actorReceipts++;
     if(hueFinalAnswer==='revoked'){if(!hueRoleCore)return false;hueRoleRefused=true;actorConfirmed=false;}
     return true;
    }
    if(row.success!==true||row.result?.id!==data.owner||row.result.is_admin!==true)return false;
    actorReceipts++;if(row.id===appActor)actorConfirmed=true;
   }
   const key=sent.get(row.id);if(!key)return true;
   if(acked.has(key)||row.success!==true||(watches.includes(key)?row.result!==null:!Array.isArray(row.result)))return false;
   if(!watches.includes(key)){
    const [field,ids]=key===lists[0]?['label_id',['habitus_zone','direct_fixture_zone',...(zoneBJourney?[journey.tag]:[])]]:
     key===lists[1]?['area_id',[data.area,...(zoneBJourney?[journey.area]:[])]]:['entity_id',[data.anchor,data.light,data.temperature,...(dailyFan?[fanProof.entity]:[]),...(dailyClimate?[climateProof.entity]:[]),...(dailyMedia?[mediaProof.entity,mediaProof.peer]:[]),...(dailyVacuum?[vacuumProof.entity,vacuumProof.peer]:[]),...(zoneBJourney?[journey.anchor,journey.light,rule,scene,journey.rule,journey.scene]:[])]];
    if(!ids.every(id=>row.result.filter(entry=>entry?.[field]===id).length===1))return false;
    if(zoneBJourney&&key===lists[1]){
     for(const [area,tag] of [[data.area,'direct_fixture_zone'],[journey.area,journey.tag]]){
      const found=row.result.filter(x=>x?.area_id===area||Array.isArray(x?.labels)&&x.labels.includes(tag));
      if(found.length!==1||found[0].area_id!==area||!Array.isArray(found[0].labels)||found[0].labels.length!==1||found[0].labels[0]!==tag)return false;
     }
    }
    if(zoneBJourney&&key===lists[2]){
     if(zoneBConditionOriginal){
      const hits=row.result.filter(x=>x?.entity_id===conditionSeed.entity||x?.id===conditionSeed.registry);
      if(hits.length!==1||!journeyConditionEntry(hits[0],conditionSeed))return false;
     }
     if(zoneBOriginalRepeat){
      const rows=row.result.filter(x=>x?.entity_id===journey.light||x?.id===journey.registry),[x]=rows;
      if(rows.length!==1||x.entity_id!==journey.light||x.id!==journey.registry||x.unique_id!==journey.uid||x.platform!=='light'||
         x.area_id!==journey.area||x.hidden_by!==null||x.disabled_by!==null||!zoneLabelSet(x.labels,[journey.tag]))return false;
     }
     if(journeyPlan)return false;
     journeyPlan=journeyR48Plan(row.result,data,journey,journeyAtlas,journeyPalette);
     if(!journeyPlan)return false;
    }
    if(afterrunMode&&key===lists[2]&&!afterrunFixture.registry(row.result,afterrunSeed))return false;
    if(houseOverview&&key===lists[2]){
     if(houseOrderRegistryAccepted||!houseMixedOrderRegistry(row.result,houseOrder))return false;
     houseOrderRegistryAccepted=true;
    }
    if(directStyxMenu&&key===lists[2]){
     if(styxRegistryAccepted||!directStyxHumidityRegistry(row.result,styxSeed))return false;
     styxRegistryAccepted=true;
    }
    if(observationMode&&key===lists[2])for(const entry of [observation.root,observation.relevant,observation.ignored,observation.temperature]){
     const matches=row.result.filter(r=>r?.entity_id===entry.entity_id||r?.id===entry.registry_id),[actual]=matches;
     if(matches.length!==1||actual.entity_id!==entry.entity_id||actual.id!==entry.registry_id||actual.platform!==entry.platform||
        actual.unique_id!==entry.unique_id||actual.area_id!==data.area||actual.hidden_by!==null||actual.disabled_by!==null||
        !Array.isArray(actual.labels)||JSON.stringify([...actual.labels].sort())!==JSON.stringify(entry===observation.root?['direct_fixture_zone','habitus_zone']:['direct_fixture_zone']))return false;
    }
    if(zoneLabelMode&&key===lists[0]&&row.result.filter(x=>x?.label_id===zoneLabelKeep).length!==1)return false;
    if(zoneLabelMode&&key===lists[2]){
     const rows=row.result.filter(x=>x?.entity_id===labelProof.entity||x?.id===labelProof.registry);
     if(rows.length!==1||!zoneLabelEntry(rows[0],labelProof,data.area,proofNumber===3?[labelProof.keep,labelProof.tag]:[labelProof.keep]))return false;
    }
    if(dailyFan&&key===lists[2]){
     const rows=row.result.filter(x=>x?.entity_id===fanProof.entity||x?.id===fanProof.registry),x=rows[0];
     if(rows.length!==1||x.entity_id!==fanProof.entity||x.id!==fanProof.registry||x.unique_id!==fanProof.uid||x.platform!==fanProof.platform||
        x.area_id!==fanProof.area||x.hidden_by!==null||x.disabled_by!==null||!zoneLabelSet(x.labels,[fanProof.tag]))return false;
    }
    if(dailyClimate&&key===lists[2]){
     const rows=row.result.filter(x=>x?.entity_id===climateProof.entity||x?.id===climateProof.registry),x=rows[0];
     if(rows.length!==1||x.entity_id!==climateProof.entity||x.id!==climateProof.registry||x.unique_id!==climateProof.uid||x.platform!==climateProof.platform||
        x.area_id!==climateProof.area||x.hidden_by!==null||x.disabled_by!==null||!zoneLabelSet(x.labels,[climateProof.tag]))return false;
    }
    if(dailyMedia&&key===lists[2]){
     for(const [id,registry,uid] of [[mediaProof.entity,mediaProof.registry,mediaProof.uid],[mediaProof.peer,mediaProof.peer_registry,mediaProof.peer_uid]]){
      const rows=row.result.filter(x=>x?.entity_id===id||x?.id===registry),x=rows[0];
      if(rows.length!==1||x.entity_id!==id||x.id!==registry||x.unique_id!==uid||x.platform!==mediaProof.platform||x.area_id!==data.area||
         x.hidden_by!==null||x.disabled_by!==null||!zoneLabelSet(x.labels,[mediaProof.tag]))return false;
     }
    }
    if(dailyVacuum&&key===lists[2]){
     for(const [id,registry,uid,area,labels] of [[vacuumProof.entity,vacuumProof.registry,vacuumProof.uid,data.area,[vacuumProof.tag]],[vacuumProof.peer,vacuumProof.peer_registry,vacuumProof.peer_uid,null,[]]]){
      const rows=row.result.filter(x=>x?.entity_id===id||x?.id===registry),x=rows[0];
      if(rows.length!==1||x.entity_id!==id||x.id!==registry||x.unique_id!==uid||x.platform!==vacuumProof.platform||x.area_id!==area||x.hidden_by!==null||x.disabled_by!==null||!zoneLabelSet(x.labels,labels))return false;
     }
    }
    if(m3&&!m3.validateRegistry(key,row.result))return false;
    if(houseShared){if(houseRegistryAccepted.has(key)||!houseSharedRegistry(key,row.result,houseReceipt))return false;houseRegistryAccepted.add(key);}
    if(houseOverview&&key===lists[2]){if(houseSeed||(houseSeed=houseOverviewSeed(row.result,data,m3))===null)return false;}
    if(currentMiniStock&&key===lists[2]){
     const root=currentMiniRoot(row.result,data);if(!root)return false;
     if(currentMiniRootReceipt&&(root.id!==currentMiniRootReceipt.id||root.entity!==currentMiniRootReceipt.entity||root.uid!==currentMiniRootReceipt.uid))return false;
     currentMiniRootReceipt=root;
     if(singletonTemperatureHistoryMode){
      const temperature=currentTemperatureRegistry(row.result,data);
      if(!temperature||temperatureHistoryRegistry&&(temperature.id!==temperatureHistoryRegistry.id||temperature.entity!==temperatureHistoryRegistry.entity||temperature.uid!==temperatureHistoryRegistry.uid))return false;
      temperatureHistoryRegistry=temperature;
     }
    }
    if(miniMode&&key===lists[2]){
     const hits=row.result.filter(r=>r?.entity_id===data.light),[r]=hits;
     // Core 2026.12.3 EntityComponent initializes the default LightEntity
     // platform with (domain, domain); EntityPlatform records platform_name.
     if(miniLightIdentity||hits.length!==1||!/^[a-f0-9]{32}$/.test(r.id??'')||row.result.filter(x=>x?.id===r.id).length!==1||
        r.unique_id!=='direct_fixture_light'||r.platform!=='light'||r.area_id!==data.area||
        r.hidden_by!==null||r.disabled_by!==null||!zoneLabelSet(r.labels,['direct_fixture_zone']))return false;
     miniLightIdentity=Object.freeze({id:r.id,uid:r.unique_id,platform:r.platform});
    }
    if(m5&&key===lists[2]&&!m5.registry(row.result,data.effect,data.area))return false;
    if(hueDevice&&key===lists[2]){
     for(const id of [hueTarget,huePeer]){
      const seed=data.device_hue[id],matches=row.result.filter(x=>x?.entity_id===id||x?.id===seed.registry);
      if(matches.length!==1||!deviceContract.registryEntry(matches[0],id,data.device_hue,data.area)||
       row.result.filter(y=>y?.entity_id?.startsWith('light.')&&y.device_id===seed.device).length!==1)return false;
     }
    }
    if(hueScene&&key===lists[2]){
     for(const id of [hueTarget,huePeer]){
      const seed=data.scene_hue[id],matches=row.result.filter(x=>x?.entity_id===id||x?.id===seed.registry),x=matches[0];
      if(matches.length!==1||x.entity_id!==id||x.id!==seed.registry||x.unique_id!==seed.uid||x.platform!=='hue'||
       x.translation_key!=='hue_light'||x.device_id!==seed.device||x.hidden_by!==null||x.disabled_by!==null||
       !zoneLabelSet(x.labels,id===hueTarget?['direct_fixture_zone']:[])||
       (id===hueTarget?x.area_id!==data.area:x.area_id===data.area)||
       row.result.filter(y=>y?.entity_id?.startsWith('light.')&&y.device_id===seed.device).length!==1)return false;
     }
     if(hueCoreRows)return false;hueCoreRows=true;
    }
    if(rulesScenes&&key===lists[2])for(const [id,platform] of [[rule,'automation'],[scene,'homeassistant']]){
     const matches=row.result.filter(x=>x?.entity_id===id),x=matches[0];
     if(matches.length!==1||x.platform!==platform||x.area_id!==data.area||x.hidden_by||x.disabled_by||
        !Array.isArray(x.labels)||x.labels.length!==1||x.labels[0]!=='direct_fixture_zone')return false;
     if(editorCase&&id===editorCase.entity&&!editorRegistryAnswer(x,editorCase,data.editor.registry_id,data.area))return false;
     if(rulesCurrent){const exact=data.rules_current[id];
      if(!editorRegistryAnswer(x,{entity:id,id:exact.id,kind:id===rule?'automation':'scene'},exact.registry_id,data.area))return false;
     }
    }
   }
   acked.add(key);return true;
  }
  await c.routeWebSocket(u=>mainApp||u.host===new URL(origin).host&&u.pathname==='/api/websocket',socket=>{
   if(mainApp&&(socket.url()!==origin.replace('http:','ws:')+'/api/websocket'||++sockets!==1)){denied.push('socket');return socket.close();}
   const server=socket.connectToServer(),pending=new Map();
   server.onMessage(raw=>{
    let decoded;try{decoded=typeof raw==='string'?JSON.parse(raw):null;}catch{}
    for(const row of Array.isArray(decoded)?decoded:[decoded])if(row?.type==='result'&&pending.has(row.id)){customResults.push({type:pending.get(row.id),success:row.success,code:row.error?.code});pending.delete(row.id);}
    const rows=Array.isArray(decoded)?decoded:[decoded];
    if(mainApp&&!rows.every(incoming)){denied.push('result');return;}
    if(observationMode==='--zone-observation-stale'&&observationHistoryId!==null&&rows.some(row=>row?.id===observationHistoryId)){
     if(rows.length!==1||observationHeld||!observationHistoryReceipt){denied.push('observation hold');return;}
     observationHeld=raw;observationRelease=()=>{observationRelease=null;socket.send(raw);};
     observationReady();return;
    }
    socket.send(raw);
    if(labelChipDiagnostic())for(const row of rows)if(row?.type==='result'&&row.success===true&&labelContextKind(row.id)&&labelResults.has(row.id))labelContextDelivered.add(row.id);
    if(observationMode&&observationHistoryId!==null&&rows.some(row=>row?.id===observationHistoryId))observationReady();
   });
   socket.onMessage(raw=>{
    let r;try{r=typeof raw==='string'?JSON.parse(raw):null;}catch{}
    let result;
    if(r?.type==='supervisor/ingress/session'&&r.slug==='0d79c5e8_pilotsuite')result={session:'fixture-only-session'};
    else if(r?.type==='supervisor/ingress/info'&&r.slug==='0d79c5e8_pilotsuite')result={name:'Fixture PilotSuite App',slug:'0d79c5e8_pilotsuite',state:'started',version:'0.0.0-fixture',ingress_url:ingress};
    else if(r?.type==='supervisor/ingress/validate_session'&&r.session==='fixture-only-session')result={};
    else if(r?.type==='supervisor/api'&&r.endpoint==='/ingress/panels')result={panels:{}};
    const duplicate=mainApp&&seen.has(r?.id);
    if(mainApp&&Number.isSafeInteger(r?.id)&&(duplicate||tracked.includes(r.id)))collisions.add(r.id);
    const action=actionService&&(r?.type==='call_service'||r?.type==='config/entity_registry/get')||(brainOriginal||zoneBJourney||hueDevice)&&r?.type==='config/entity_registry/get';
    const afterrunWire=!!afterrunReader&&afterrunReader.types.includes(r?.type);
    const afterrunPermit=()=>result===undefined&&authenticated&&!!appFrame&&!closing&&!denied.length&&acked.size===7&&
     afterrunReader.permit(r,raw,stage,proofReady()&&proofNumber===(stage===afterrunFixture.configuredPhase?2:3),seen);
    const conditionWire=!!conditionReader&&(['automation/config','trace/list'].includes(r?.type)||
      r?.type==='config/entity_registry/get'&&r.entity_id===conditionSeed.entity);
    const conditionPermit=()=>result===undefined&&authenticated&&!!appFrame&&!closing&&!denied.length&&acked.size===7&&
     conditionReader.permit(r,raw,stage,proofReady()&&proofNumber===(stage==='journey-condition-read'?3:4),seen);
    const labelSpecial=labelOutgoing(r,raw,result!==undefined),special=editorOutgoing(r,raw,result!==undefined);
    // The parent stock App bootstrap after Back may only reuse simulated
    // Supervisor's existing bounded read-only session commands, never the
    // broad pre-frame dashboard allowance.
    const nativeKind=deviceLedger&&result===undefined&&deviceLedger.permit(r,raw,devicePhase,seen,
     hueDevice&&!closing&&!denied.length&&devicePhase!=='app');
    const nativePing=hueDevice&&['outside','returning'].includes(devicePhase)&&!closing&&!denied.length&&result===undefined&&
     r?.type==='ping'&&editorExact(r,['id','type'])&&Number.isSafeInteger(r.id)&&r.id>0&&!seen.has(r.id)&&JSON.stringify(r)===raw;
    if(nativePing)seen.add(r.id);
    const deviceReentry=hueDevice&&devicePhase==='returning'&&!appFrame;
    const reentry=deviceReentry||editorCase?.edit===true&&editorPhase==='returning'&&!appFrame;
    const legalReentry=reentry&&result!==undefined&&['supervisor/ingress/info','supervisor/ingress/session','supervisor/ingress/validate_session','supervisor/api'].includes(r.type)&&
      Number.isSafeInteger(r.id)&&r.id>0&&!seen.has(r.id)&&JSON.stringify(r)===raw&&
      (r.type==='supervisor/ingress/info'||r.type==='supervisor/ingress/session'?keys(r,'id','type','slug')&&r.slug===slug:
       r.type==='supervisor/ingress/validate_session'?keys(r,'id','type','session')&&r.session==='fixture-only-session':
       keys(r,'id','type','endpoint','method')&&r.endpoint==='/ingress/panels'&&r.method==='GET');
    if(legalReentry)seen.add(r.id);
    // During the device route there is no fallback to the ordinary
    // stock/App read allowlist: exact native ledger only. The existing
    // harmless stock ping and simulated same App session remain separate.
    const nativeBlocked=hueDevice&&devicePhase==='outside'&&!nativeKind&&r?.type!=='ping';
    if(mainApp&&!(nativeKind||nativePing?true:nativeBlocked?false:reentry?legalReentry:labelSpecial!==null?labelSpecial:special!==null?special:afterrunWire?afterrunPermit():conditionWire?conditionPermit():action?actionFrame(r,raw):outgoing(r,result!==undefined,raw))){
     // Classify only the first actual denied frame in this exact gesture.
     // No arbitrary command, entity, raw payload or ID is emitted; the old
     // denial and all transport gates below remain unchanged.
     noteLabelFrameDenial(r,raw,duplicate);
     if(labelChipDiagnostic()&&labelSpecial===false&&Number.isSafeInteger(r?.id)&&r.id>0&&JSON.stringify(r)===raw){
      if(r.type==='config/label_registry/list'&&editorExact(r,['id','type']))noteLabelContextDenial('list','frame');
      if(r.type==='subscribe_events'&&r.event_type==='label_registry_updated'&&editorExact(r,['id','type','event_type']))noteLabelContextDenial('watch','frame');
     }
     if(failureTelemetry&&conditionReader&&stage==='journey-condition-original'&&!denied.length&&conditionOriginalFirstFrameKind===null){
      try{conditionOriginalFirstFrameKind=require('./direct_fixture_failure_receipt.cjs').editorOriginalFrameKind({command:r?.type,
       exactRegistry:editorExact(r,['id','type','entity_id'])&&Number.isSafeInteger(r.id)&&r.id>0&&r.type==='config/entity_registry/get'&&r.entity_id===conditionSeed.entity&&JSON.stringify(r)===raw,
       priorOriginal:conditionReader.wires.size===3,duplicate,packet:r===undefined?null:r,selectedEntity:conditionSeed.entity});}
      catch{conditionOriginalFirstFrameKind='other';}
     }
     if(failureTelemetry&&editorCase&&stage==='stock-main-editor-original'&&!denied.length&&editorOriginalFirstFrameKind===null){
      try{editorOriginalFirstFrameKind=require('./direct_fixture_failure_receipt.cjs').editorOriginalFrameKind({command:r?.type,
       exactRegistry:editorSelectedRead(r,raw,editorCase,'original'),priorOriginal:[...editorWire.values()].some(v=>v.phase==='original'),duplicate,packet:r===undefined?null:r,selectedEntity:editorCase.entity});}
      catch{editorOriginalFirstFrameKind='other';}
     }
     noteFrame(r,result!==undefined,duplicate);
     firstFrame??=Array.isArray(r)?'batch':stockReads.has(r?.type)||lists.includes(r?.type)?r.type:
      ['subscribe_events','call_service','supervisor/ingress/validate_session'].includes(r?.type)?r.type:
      typeof r?.type==='string'&&r.type.startsWith('pilotsuite_single_action/')?'custom':'other';
     denied.push('frame');return;
    }
    if(conditionWire||afterrunWire)traffic.frame[r.type]=(traffic.frame[r.type]??0)+1;
    if(result!==undefined){
     if(reentry){queue=queue.then(async()=>{if(!(deviceReentry?await deviceReturnCurrent():await editorReturnCurrent()))throw Error('Retired stock return');
       mocks.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));}).catch(()=>{denied.push('owner');});return;}
     mocks.push(r.type);socket.send(JSON.stringify({id:r.id,type:'result',success:true,result}));return;
    }
    if(afterLogin&&typeof r?.type==='string'){
     if(r.type.startsWith('pilotsuite_single_action/')){custom.push({type:r.type,selected:Object.hasOwn(r,'anchor')});pending.set(r.id,r.type);}
     if(r.type==='call_service'||/^config\/(?:entity|label|device|area)_registry\/(?:create|update|delete|remove)$/.test(r.type))writes.push(r.type);
    }
    if(nativePing){
     queue=queue.then(async()=>{
      if(!await deviceMenuClicked()||!await deviceParent(nativeDevicePath,'/'+slug)||closing||denied.length)throw Error('Retired stock device connection ping');
      server.send(raw);sentToCore.afterFrame++;
     }).catch(()=>{denied.push('owner');});return;
    }
    if(nativeKind){
     queue=queue.then(async()=>{
      const old=nativeKind==='old-off',contextOff=nativeKind==='context-off';
      const valid=old?await deviceMenuClicked()&&await deviceParent('/'+slug,nativeDevicePath):
       contextOff?['returning','returned'].includes(devicePhase)&&await deviceMenuClicked()&&await deviceParent('/'+slug):
       await deviceOutsideCurrent();
      if(!valid||closing||denied.length||deviceLedger.wires.get(r.id)!==nativeKind||
       !old&&!contextOff&&devicePhase!=='outside')throw Error('Retired stock native device read');
      server.send(raw);sentToCore.afterFrame++;
     }).catch(()=>{denied.push('owner');});return;
    }
    if(labelSpecial===true){
     queue=queue.then(async()=>{await forwardLabel(r,raw);server.send(raw);sentToCore.afterFrame++;
      if(labelChipDiagnostic()&&labelContextKind(r.id))labelContextForwarded.add(r.id);
     }).catch(()=>{noteLabelContextDenial(labelContextKind(r.id),'owner');denied.push('owner');});return;
    }
    if(special===true){
     queue=queue.then(async()=>{
      if(editorPhase==='app'){
       if(!proofReady()||!await clicked()||!await physical(appFrame)||!await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.host.hass.states[v.sample.entity_id]===v.sample))throw Error('Retired stock Original');
      }else if(!await editingCurrent())throw Error('Retired stock editor');
      server.send(raw);sentToCore.afterFrame++;
     }).catch(()=>{denied.push('owner');});return;
    }
    // Preserve increasing Core command IDs while verifying the live host locally.
    if(mainApp&&!appFrame&&(checking||hostOps.has(r.id)&&r.type!==brands)){
     checking++;
     queue=queue.then(async()=>{
      if(appFrame||closing)throw Error('Retired host');
      if(hostOps.has(r.id)){
       const valid=await p.evaluate(({id,actor,watch})=>{
        const root=document.querySelector('home-assistant'),h=root?.hass,conn=h?.connection,cmd=conn?.commands?.get(id);
        return root?.isConnected&&h.user?.id===actor&&h.user.is_admin===true&&conn.connected===true&&
         conn.socket?.readyState===1&&!!cmd&&(watch?typeof cmd.callback==='function'&&
          Object.getPrototypeOf(cmd.callback)===Function.prototype:!Object.hasOwn(cmd,'callback'));
       },{id:r.id,actor:data.owner,watch:r.type===labs});
       if(!valid||!hostPhase(r.type))throw Error('Retired host');
      }
      server.send(raw);sentToCore.beforeFrame++;
     }).catch(()=>{denied.push('owner');}).finally(()=>{checking--;settleHost();});return;
    }
    if(roleRevocation&&roleOffIds.has(r.id)){
     queue=queue.then(async()=>{
      if(!await roleCleanupCurrent()||!roleRefusal||roleOffAcks.has(r.id)||roleOffIds.get(r.id)!==r.subscription)throw Error('Retired role cleanup');
      server.send(raw);sentToCore.afterFrame++;
     }).catch(()=>{denied.push('owner');});return;
    }
    if(hueOffs.has(r.id)){
     queue=queue.then(async()=>{if(!await hueCleanupCurrent())throw Error('Retired Hue cleanup owner');server.send(raw);sentToCore.afterFrame++;})
      .catch(()=>{denied.push('owner');});return;
    }
    if(mainApp&&appFrame&&!closing){
     queue=queue.then(async()=>{
      if(!await physical(appFrame))throw Error('Retired owner');
      if(roleRevocation&&proofNumber===2&&r.type==='auth/current_user'&&
       (!roleCore||stage!==rolePhase||!attested||roleRefusal||!await liveAction()||closing||denied.length))throw Error('Retired role gesture');
      if(observationMode&&(r.id===observationHistoryId||r.type==='auth/current_user'&&proofNumber>1)&&
         (!await observationClick()||closing||denied.length||r.id===observationHistoryId&&!proofReady()))throw Error('Retired observation gesture');
      const traceProbe=m5&&failureTelemetry&&stage==='m5-trace'&&r.type==='trace/get'&&m5.wires.get(r.id)===2&&m5TraceProbe?.frame===appFrame?
       {id:r.id,ticket:m5TraceProbe.ticket}:null;
      if(m5&&(m5.wires.has(r.id)||r.type==='auth/current_user'&&proofNumber>1)&&
         (!await effectClick(traceProbe)||closing||denied.length||m5.wires.has(r.id)&&!proofReady()))throw Error('Retired effect gesture');
      if(hueScene&&(r.id===hueServiceId||r.type==='auth/current_user'&&proofNumber>1)&&
       (!await hueCurrent()||closing||denied.length||!hueStage()||r.id===hueServiceId&&!hueReady()))throw Error('Retired isolated Hue scene gesture');
      if(zoneBOriginalRepeat&&r.type==='auth/current_user'&&proofNumber>1&&
         (!await liveAction()||closing||denied.length||!attested))throw Error('Retired repeat Original actor');
      if(afterrunReader&&(afterrunWire||r.type==='auth/current_user'&&proofNumber>1)){
       if(!await afterrunClick()||closing||denied.length||(afterrunWire?!proofReady():!attested)||
          !await labelHostCommand(r,false)||!await afterrunClick())throw Error('Retired afterrun owner');
      }
      if(conditionReader&&(conditionWire||r.type==='auth/current_user'&&proofNumber>=3)){
       if(!await journeyConditionClick(conditionWire&&r.type==='config/entity_registry/get')||closing||denied.length||
          (conditionWire?!proofReady():!attested)||!await labelHostCommand(r,false)||closing||denied.length)
        throw Error('Retired Zone B condition owner');
      }
      if(action&&!conditionWire){
       const ok=r.id===serviceID?await liveAction():await clicked()&&await owner.evaluate((v,{id,expected,fan,climate,vacuum,events})=>
        v.requests.length===events&&v.requests.every(Boolean)&&v.host.hass.states[id]===v.sample&&v.sample.state===expected&&
        (!fan||v.sample.attributes?.percentage===100&&v.sample.attributes.supported_features===1)&&
        (!climate||v.sample.attributes?.temperature===21.5&&v.sample.attributes.current_temperature===19.5&&v.sample.attributes.target_temp_step===.5&&
         v.sample.attributes.temperature_unit==='°C'&&v.sample.attributes.supported_features===1)&&
        (!vacuum||v.sample.attributes?.supported_features===(8192|4096|4|16)&&v.sample.attributes.battery_level===73),
        {id:actionEntity,expected:dailyMedia?mediaProof.after:dailyClimate?'heat':dailyVacuum?'cleaning':actionService?'on':'off',fan:dailyFan,climate:dailyClimate,vacuum:dailyVacuum,events:zoneBOriginalRepeat?proofNumber-1:1});
       if(!ok||closing||denied.length||!proofReady())throw Error('Gesture retired');
       if(zoneBJourney&&(!await labelHostCommand(r,false)||closing||denied.length||!proofReady()))throw Error('Journey Original owner retired');
       if(dailyFan&&(!await labelHostCommand(r,false)||closing||denied.length||!proofReady()))throw Error('Fan stock action owner retired');
       if(dailyClimate&&(!await labelHostCommand(r,false)||closing||denied.length||!proofReady()))throw Error('Climate stock action owner retired');
       if(dailyMedia&&(!await labelHostCommand(r,false)||closing||denied.length||!proofReady()))throw Error('Media stock action owner retired');
       if(dailyVacuum&&(!await labelHostCommand(r,false)||closing||denied.length||!proofReady()))throw Error('Vacuum stock action owner retired');
       if(hueDevice&&(!await labelHostCommand(r,false)||closing||denied.length||!proofReady()))throw Error('Hue Original owner retired');
      }
      server.send(raw);
      sentToCore.afterFrame++;if(sent.has(r.id))forwarded.add(sent.get(r.id));
     }).catch(()=>{denied.push('owner');});return;
    }
    server.send(raw);
    if(mainApp)sentToCore[appFrame?'afterFrame':'beforeFrame']++;
   });
  });
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());let brainAsset=null,effectAsset=null,journeyAsset=null,currentMiniAsset=null,temperatureAsset=null;
   if(mainApp){
    const method=req.method(),reject=reason=>{
     firstHTTP??=u.pathname===ingress+'api/v1/status'?'status':u.pathname===ingress+'api/v1/maintenance'?'maintenance':
      u.pathname===ingress+'api/v1/app-host-session'?'attestation':u.pathname.startsWith(ingress+'assets/')?'asset':
      u.pathname.startsWith(ingress)?'ingress':u.pathname.startsWith('/api/')?'stock-api':'other';
     denied.push(reason);return r.abort();
    };
    if(u.origin!==origin)return reject('origin');
    if(!u.pathname.startsWith(ingress)){
     if(hueCheckMode&&u.pathname===hueCheckFixture.statePath){
      if(!hueCheckFixture.stateRequest({url:u,method,frame:req.frame(),main:p.mainFrame(),bytes:req.postDataBuffer()?.length,
        redirect:req.redirectedFrom(),authorization:await req.headerValue('authorization'),bearer:hueBearer,cache:await req.headerValue('cache-control'),
        ready:!!hueReady()&&stage===hueCheckFixture.phase&&proofNumber===4&&!!hueContext&&!hueStateRequest})||
        !await hueCurrent()||!hueReady()||hueStateRequest)return reject('Hue aftercheck state custody');
      hueStateRequest=req;
      try{
       const upstream=await r.fetch({timeout:5000,maxRedirects:0});
       if(upstream.status()!==200||upstream.url()!==req.url()||
          !/^application\/json(?:;|$)/i.test(upstream.headers()['content-type']??''))return reject('Hue aftercheck upstream');
       const actual=await upstream.body(),state=hueCheckFixture.stateBody(actual);
       if(!state||!await hueCurrent()||!hueReady())return reject('Hue aftercheck exact state');
       const forwarded=hueCheckMode===hueCheckFixture.malformed?hueCheckFixture.malformedBody(actual):actual;
       hueStateReceipt={req,upstreamSHA:state.sha256,forwardedSHA:hueCheckFixture.hash(forwarded),delivery:null};
       resolveHueState(hueStateReceipt);
       if(hueStateHold)await bounded(hueStateHold,7500);
       if(hueCheckMode===hueCheckFixture.stale){
        if(stage!==hueCheckFixture.phase+'-stale-return'||!await physical(appFrame)||hueFinalId!==null||closing||denied.length)return reject('Hue aftercheck stale release');
       }else{
        if(!await hueCurrent()||!hueReady()||hueCheckMode===hueCheckFixture.revoked&&!hueRoleCore)return reject('Hue aftercheck body custody');
       }
       const headers={...upstream.headers()};delete headers['content-encoding'];delete headers['content-length'];
       hueStateDelivered=true;hueStateReceipt.delivery=r.fulfill({status:200,headers,body:forwarded});await hueStateReceipt.delivery;return;
      }catch{return reject('Hue aftercheck state transport');}
     }
     if(hueScene&&u.pathname==='/api/config/scene/config/'+hueSceneKey){
      if(!hueHTTP(u,method,req.frame(),p.mainFrame(),req.postDataBuffer()?.length,req.redirectedFrom(),
       await req.headerValue('authorization'),hueBearer,!!hueReady()&&stage==='scene-hue-config'&&proofNumber===2&&!hueConfigRequest)||
       !await hueCurrent()||!hueReady()||stage!=='scene-hue-config'||proofNumber!==2||hueConfigRequest)return reject('Hue scene config custody');
      hueConfigRequest=req;return r.continue();
     }
     if(editorCase?.edit===true&&u.pathname===editorAPI(editorCase)){
      if(editorConfig||!editorConfigRequest(u,method,req.frame(),p.mainFrame(),req.postDataBuffer()?.length,editorCase,editorPhase)||
         req.redirectedFrom()||!await editingCurrent().catch(()=>false))return reject('editor config');
      editorConfig=req;return r.continue();
     }
     if(editorCase?.edit===true&&u.pathname==='/frontend_latest/'+editorCase.asset&&editorPhase==='editing'){
      if(editorChunk||method!=='GET'||u.search||req.frame()!==p.mainFrame()||req.redirectedFrom()||!await editingCurrent().catch(()=>false))return reject('editor module');
      editorChunk=req;return r.continue();
     }
     if(u.pathname.startsWith('/api/hassio_ingress')||afterLogin&&(u.pathname.startsWith('/auth/')||u.pathname.startsWith('/api/'))||
        req.frame()!==p.mainFrame())return reject('outside');
     if(method==='GET'||method==='HEAD')return r.continue();
     if(method==='POST'&&!afterLogin&&!u.search&&(u.pathname==='/auth/login_flow'&&++loginSteps===1||
        /^\/auth\/login_flow\/[a-f0-9]{32}$/.test(u.pathname)&&++loginSteps===2||
        u.pathname==='/auth/token'&&loginSteps===2&&++tokens===1))return r.continue();
     return reject('http');
    }
    const path=u.href.slice((origin+ingress).length),f=req.frame();
    if(!afterLogin||!await physical(f).catch(()=>false))return reject('owner');
    if(!appFrame&&path===''&&method==='GET'&&req.isNavigationRequest()){
      if(editorPhase==='returning'&&(!await editorReturnCurrent().catch(()=>false)||f===firstEditorFrame))return reject('editor return owner');
      if(hueDevice&&devicePhase==='returning'&&(!await deviceReturnCurrent().catch(()=>false)||f===firstDeviceFrame))return reject('device return owner');
     appFrame=f;
    }
    else if(!appFrame||req.isNavigationRequest())return reject('document');
    else if(method==='POST'&&path==='api/v1/app-host-session'&&req.headers()['x-pilotsuite-expected-actor']===data.owner&&
            !req.postDataBuffer()?.length&&++posted===proofNumber){
      if(proofNumber>1&&!(hueDevice&&proofNumber===3?await deviceReturnCurrent().catch(()=>false):hueScene?await hueCurrent().catch(()=>false):afterrunMode?await afterrunClick().catch(()=>false):observationMode?await observationClick().catch(()=>false):zoneLabelMode?(proofNumber===2?await labelOriginalCurrent().catch(()=>false):proofNumber===3&&await labelRetryCurrent().catch(()=>false)):m5?await effectClick().catch(()=>false):editorCase?(proofNumber===2?await originalClickCurrent().catch(()=>false):proofNumber===3&&await editorReturnCurrent().catch(()=>false)):
          conditionReader&&proofNumber>=3?await journeyConditionClick().catch(()=>false):await liveAction().catch(()=>false)))return reject('gesture');
      postRequest=req;
    }
    else if(directStyxMenu&&path===styxModule){
     if(styxModuleRequest||stage!=='direct-styx-selected'||method!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom()||
        f!==appFrame||closing||denied.length||!proofReady()||acked.size!==7||
        !await f.evaluate(anchor=>location.hash==='#ps-native-styx'&&JSON.stringify(history.state)===JSON.stringify({psNativeStyx:{anchor}}),data.anchor).catch(()=>false))return reject('Styx module scope');
     styxModuleRequest=req;
    }
    else if(directAuthContract&&path==='assets/stock-scene-preview.js'){
     // Exact failure of the *current* Automation module after normal direct
     // owner UI navigation, not the retired native App's login or helper.
     authFaultAttempts++;
     if(authFaultRequest||authFaultAttempts!==1||stage!=='direct-auth-module-failure'||method!=='GET'||req.postDataBuffer()?.length||
        req.redirectedFrom()||f!==appFrame||closing||denied.length||!proofReady()||!authFaultGesture||
        !await authFaultGesture.evaluate(g=>g.hits===1&&g.valid===true).catch(()=>false)||
        !await f.evaluate(()=>location.hash==='#ps-native-rules'&&JSON.stringify(history.state)===JSON.stringify({psNativeRules:{anchor:null,section:'rules'}})).catch(()=>false))return reject('auth contract fault scope');
     authFaultRequest=req;
     return r.fulfill({status:503,contentType:'text/javascript',headers:{'cache-control':'no-store'},body:''});
    }
    else if(singletonTemperatureHistoryMode&&path===observationAssetPath){
     const count=temperatureHistoryReceipt?1:0,hasBody=!!req.postDataBuffer()?.length,redirected=!!req.redirectedFrom(),sameFrame=f===appFrame;
     if(count||method!=='GET'||hasBody||redirected||!sameFrame){noteTemperatureHistoryDenial(count?'count':sameFrame?'request':'frame');return reject('temperature history module');}
     const current=await temperatureHistoryCurrent(f).catch(()=>false);
     const pin=currentTemperatureHistoryOffer({enabled:singletonTemperatureHistoryMode,path,stage,method,sameFrame,hasBody,redirected,
      count:temperatureHistoryReceipt?1:0,ownerCurrent:temperatureHistoryBasis(f),cardCurrent:current&&req.frame()===f});
     if(!pin){noteTemperatureHistoryDenial(temperatureHistoryReceipt?'count':'retired');return reject('temperature history module');}
     temperatureAsset={req,frame:f,pin,delivery:null};temperatureAsset.finished=new Promise(end=>{temperatureAsset.end=end;});temperatureHistoryReceipt=temperatureAsset;
    }
    else if(observationMode&&path===observationAssetPath){
     if(method!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom()||f!==appFrame||closing||denied.length||
        observationAsset||acked.size!==7||!await observationClick().catch(()=>false))return reject('observation module');
     observationAsset=req;
    }
    else if(observationMode&&path==='api/v1/motion-relevance-choice'){
     const raw=req.postDataBuffer()?.toString('utf8');
     if(method!=='POST'||req.redirectedFrom()||f!==appFrame||closing||denied.length||!proofReady()||
        !observationAsset||req.headers()['x-pilotsuite-expected-actor']!==data.owner||!observationInspectBody(raw,observation)||
        !await observationClick().catch(()=>false)||observationLocalRequests.length>=(observationMode==='--zone-observation'?2:1)||
        observationLocalRequests.length===1&&(!observationHistoryReceipt||raw!==observationLocalRequests[0].raw))return reject('observation inspect');
     observationLocalRequests.push({req,raw});
    }
    else if(afterrunMode&&afterrunFixture.assets.has(path)){
     const pin=afterrunFixture.assets.get(path);
     if(method!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom()||f!==appFrame||afterrunAssets.has(path)||
        stage!==afterrunFixture.configuredPhase||proofNumber!==2||!proofReady()||afterrunReader.done!==2||
        !await afterrunClick().catch(()=>false))return reject('afterrun module scope');
     afterrunAssets.set(path,{req,pin,delivery:null});
    }
    else if(conditionReader&&path===journeyConditionModule){
     if(conditionAsset||method!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom()||f!==appFrame||
        stage!=='journey-condition-read'||proofNumber!==3||!proofReady()||conditionReader.done!==2||
        !await journeyConditionClick().catch(()=>false))return reject('condition projector scope');
     conditionAsset={req,delivery:null};
    }
    else if(zoneBJourney&&(journeyAssetPins.has(path)||path===journeyMetadata||journeyGeometryPins.has(path))){
     const original=path===journeyHelper,phase=stage;
     if(method!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom()||f!==appFrame||closing||denied.length||
        sent.size!==7||acked.size!==7||!proofReady())return reject('journey asset');
     if(original){if(helper||proofNumber!==2||!await liveAction().catch(()=>false)||helper)return reject('journey helper');}
     else if(journeyMiniStages.includes(phase)){
      const row=miniPhaseRow(phase);
      if(!await miniRouteCurrent(phase,f,row).catch(()=>false)||!miniRouteBasis(phase,f,row)||req.frame()!==f)return reject('journey mini');
     }else if(proofNumber!==journeyProofs||!entry||!readID)return reject('journey brain');
     if(closing||denied.length||!proofReady()||phase!==stage)return reject('journey asset retired');
     const offer=journeyR48Offer(path,phase,journeyPlan,journeyGeometryPins,journeyRequests);
     if(!offer)return reject('journey asset scope');
     const {key,count,pin}=offer;
     journeyRequests.set(key,count+1);if(original)helper=true;
     journeyAsset={req,path,pin,phase,delivery:null};journeyAssets.set(key+'|'+count,journeyAsset);
    }
    else if(currentMiniStock&&(currentMiniModules.has(path)||path===currentMiniMeta||currentMiniGeometry.has(path))&&
      !(editorCase?.edit===true&&editorPhase==='returning'&&stage==='stock-main-editor-return'&&path===currentMiniScenePath)){
     if(method!=='GET'||req.postDataBuffer()?.length||req.redirectedFrom()||f!==appFrame||currentMiniAssets.has(req)){noteMiniDenial(f!==appFrame?'frame':'request',path);return reject('current Mini asset');}
     const phase=stage===currentMiniStage?'mini':stage===currentObservationReturnStage&&observationReturnBasis()?'observation-return-mini':stage===deviceReturnStage&&deviceReturnBasis()?deviceReturnMini:
      currentFullBasis(f)?'full-'+await currentFullLevel(f).catch(()=>null):null;
     if(!phase||!await currentStockAssetCurrent(phase,f).catch(()=>false)||!currentStockAssetBasis(phase,f)||req.frame()!==f){noteMiniDenial('retired',path,phase);return reject('current Mini retired');}
     const offer=phase===deviceReturnMini?deviceMiniOffer(path,currentMiniCounts):currentMiniOffer(path,phase,currentMiniCounts);if(!offer){noteMiniDenial('scope',path,phase);return reject('current Mini scope');}
     const {key,count,pin}=offer;currentMiniCounts.set(key,count+1);
     currentMiniAsset={req,frame:f,path,phase,pin,delivery:null};currentMiniAsset.finished=new Promise(end=>{currentMiniAsset.end=end;});currentMiniAssets.set(req,currentMiniAsset);
     if((rulesScenes||afterrunMode)&&path===currentMiniScenePath){if(moduleRequest||phase!=='mini')return reject('current rules module');moduleRequest=req;}
    }
    else if(rulesScenes&&path==='assets/stock-scene-preview.js'){
     const returning=editorCase?.edit===true&&editorPhase==='returning'&&stage==='stock-main-editor-return';
     if((returning?returnedModule||proofNumber!==3:stage!=='stock-main-rules'||moduleRequest||proofNumber!==1)||
        method!=='GET'||req.postDataBuffer()?.length||f!==appFrame||closing||denied.length||!proofReady()||acked.size!==7)return reject('rules module');
     if(returning)returnedModule=req;else moduleRequest=req;
     if(!await f.evaluate(({anchor,key})=>location.hash==='#ps-native-'+key&&history.state?.psNativeRules?.anchor===anchor&&
       history.state.psNativeRules.section===key,{anchor:data.anchor,key:returning?editorCase.section:'rules'}).catch(()=>false))return reject('rules route');
    }
    else if(zoneLabelMode&&method==='GET'&&path==='assets/app-panel/zone-v27.js'){
     if(helper||!proofReady()||proofNumber!==2||!await labelOriginalCurrent().catch(()=>false))return reject('label helper');
     helper=true;
    }
    else if(editorCase&&method==='GET'&&path==='assets/app-panel/zone-v27.js'){
     if(helper||!proofReady()||!(proofNumber===2&&await originalClickCurrent().catch(()=>false)))return reject('helper');
     helper=true;
    }
    else if((actionService||brainOriginal||hueDevice)&&method==='GET'&&path==='assets/app-panel/zone-v27.js'){
     if(helper||proofNumber!==(actionService?3:2)||!proofReady()||hueDevice&&stage!=='stock-main-hue-device-original'||actionService&&!contextID||dailyFan&&stage!=='stock-main-fan-original'||dailyClimate&&stage!=='stock-main-climate-original'||dailyMedia&&stage!=='stock-main-media-original'||dailyVacuum&&stage!=='stock-main-vacuum-original'||!await liveAction().catch(()=>false)){
      if(m3&&!firstBrainAssetDenial)try{firstBrainAssetDenial={assetKey:'original-helper',kind:'helper',phase:m3.assetPhase(stage),reason:'helper-gate'};}catch{/* Still deny. */}
      return reject('helper');
     }
     helper=true;
    }
    else if(m5&&m5.modules.has(path)){
     const pin=m5.modules.get(path);
     if(method!=='GET'||stage!==pin.stage||closing||denied.length||effectAssets.has(path)||f!==appFrame||
        req.postDataBuffer()?.length||req.redirectedFrom()||acked.size!==7)return reject('brain-asset');
     effectAsset={req,sha:pin.sha};effectAssets.set(path,effectAsset);
     effectAsset.finished=new Promise(end=>{effectAsset.end=end;});
     if(!(stage==='m5-zone'?proofNumber===1&&proofReady():await effectClick().catch(()=>false)))return reject('brain-asset');
    }
    else if(m3&&m3.files.has(path)){
     const hasBody=!!req.postDataBuffer()?.length,phase=stage;
     if(m3.miniPhase(phase)){
      const row=miniPhaseRow(phase);
      if(req.redirectedFrom()||!await miniRouteCurrent(phase,f,row).catch(()=>false)||!miniRouteBasis(phase,f,row)||req.frame()!==f)return reject('brain mini');
     }
     let prePermit=null;
     try{prePermit=m3.diagnosticPermit(path,method,phase,hasBody);}catch{/* Diagnostics cannot change admission. */}
     brainAsset=m3.permit(path,method,phase,hasBody);
     if(!brainAsset){if(!firstBrainAssetDenial)firstBrainAssetDenial=prePermit;return reject('brain-asset');}
    }
    else if(!['GET','HEAD'].includes(method)||!assets.has(path))return reject('proxy');
   }
   if(u.origin!==origin)return r.abort();
   if(afterLogin&&u.pathname.startsWith('/auth/')){
    let appInitiated=false;try{appInitiated=new URL(req.frame().url()).pathname.startsWith(ingress);}catch{}
    if(afterAppReady||appInitiated)authRequests++;
   }
   if(!u.pathname.startsWith(ingress))return r.continue();
   if(liveActor!==data.owner)return r.abort();
   if(u.pathname.startsWith(ingress+'api/v1/')&&['app-host-session','habitus-inventory','history',...(observationMode?['motion-relevance-choice']:[])].includes(u.pathname.split('/').at(-1))){
    const current=await p.evaluate(()=>{const h=document.querySelector('home-assistant')?.hass;return {actor:h?.user?.id,admin:h?.user?.is_admin,connected:h?.connection?.connected===true};});
    if(current.actor!==data.owner||current.admin!==true||!current.connected){consoleEvidence.failedHostCheck++;return r.abort();}
   }
   const headers={'X-Fixture-Verified-Owner':liveActor};
   for(const key of ['x-pilotsuite-expected-actor','sec-fetch-site','content-type','x-pilotsuite-session-handoff']){
    const value=req.headers()[key];if(value!==undefined)headers[key]=value;
   }
   const response=await fetch(appURL.origin+u.pathname+u.search,{method:req.method(),headers,body:req.postDataBuffer()??undefined,redirect:'manual'});
   const returned=Object.fromEntries(response.headers);delete returned['content-encoding'];delete returned['content-length'];
   const body=Buffer.from(await response.arrayBuffer());
   if(u.pathname===ingress+'api/v1/app-host-session'){
    let doc;try{doc=JSON.parse(body);}catch{}
    httpEvidence.push({kind:'attestation',status:response.status,receipt:['available','unavailable'].includes(doc?.status)?doc.status:'other'});
   }
   if(u.pathname===ingress+'api/v1/habitus-inventory'){
    inventoryReads++;if(response.ok)inventory=JSON.parse(body);
    let doc;try{doc=JSON.parse(body);}catch{}
    httpEvidence.push({kind:'inventory',status:response.status,receipt:['current','label_missing','limit_exceeded','unavailable','lab_snapshot','lab_snapshot_unavailable'].includes(doc?.source_status)?doc.source_status:doc?.error==='authority_unavailable'?'authority_unavailable':'other',total:Number.isSafeInteger(doc?.total)?doc.total:null});
   }
   if(u.pathname===ingress+'api/v1/zones/'+ap.zone_id+'/history')historyReads++;
   if(mainApp){
    const proof=u.pathname===ingress+'api/v1/app-host-session';
    const local=observationMode&&observationLocalRequests.some(entry=>entry.req===req);
    if(local){
     let doc;try{doc=JSON.parse(body);}catch{denied.push('observation inspect response');return r.abort();}
     if(observationMode==='--zone-observation-no-profile'){
      if(response.status!==409||!editorExact(doc,['error'])||doc.error!=='local_binding_unavailable'){denied.push('observation missing profile');return r.abort();}
     }else{
      const expected={zone_id:ap.zone_id,revision:ap.revision,label_id:observation.label_id,
       choices:{[observationRelevant]:{decision:'relevant',status:'bound'},[observationIgnored]:{decision:'ignored',status:'bound'}}};
      if(response.status!==200||!editorExact(doc,Object.keys(expected))||doc.zone_id!==expected.zone_id||doc.revision!==expected.revision||
         doc.label_id!==expected.label_id||!editorExact(doc.choices,Object.keys(expected.choices))||
         !Object.entries(expected.choices).every(([id,want])=>editorExact(doc.choices[id],Object.keys(want))&&Object.entries(want).every(([k,v])=>doc.choices[id][k]===v))){
       denied.push('observation local binding');return r.abort();}
     }
     if(!await observationClick().catch(()=>false)){denied.push('observation retired response');return r.abort();}
     observationLocalReplies.push(response.status);
    }
    if(req===observationAsset&&(body.length!==observationExpectedPin.bytes||observationHash(body)!==observationExpectedPin.sha256)){
     denied.push('observation module bytes');return r.abort();
    }
    if(response.status!==200&&!(local&&observationMode==='--zone-observation-no-profile'&&response.status===409)||!await physical(req.frame()).catch(()=>false)||
       proof&&httpEvidence.at(-1)?.receipt!=='available'){denied.push('upstream');return r.abort();}
    if(proof&&roleRevocation&&proofNumber===2){
     // The real App POST has already checked genuine stock Core's admin
     // list and returned 200. Deliberately hold only those response bytes
     // while the isolated Core changes the test actor's group. Return the
     // unchanged response; the next real stock auth/current_user must deny.
     if(roleCore||roleRefusal||req!==postRequest||stage!==rolePhase||!await liveAction().catch(()=>false)){denied.push('role custody');return r.abort();}
     core.send({operation:'role-revoke'});const demoted=await core.receive(5000);
     assert.deepEqual(demoted,{actor:data.owner,is_admin:false,is_owner:false,group:'system-read-only'});
     if(!await liveAction().catch(()=>false)||closing||denied.length||stage!==rolePhase||req!==postRequest){denied.push('role retired before stock reply');return r.abort();}
     roleCore=demoted;
    }
    if(proof)attested=true;
    if(dailyFan){
     const key=u.pathname.slice(ingress.length),pin=fanPins.get(key);
     if(pin){
      if(fanAssets.has(key)||req.method()!=='GET'||req.frame()!==appFrame||response.status!==200||
         body.length!==pin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==pin.sha256){
       denied.push('fan asset bytes');return r.abort();
      }
      fanAssets.set(key,{req,pin});
     }
    }
    if(houseShared||houseOverview){
     const key=u.pathname.slice(ingress.length),pin=housePins.get(key);
     if(pin){
      if(houseAssets.has(key)||req.method()!=='GET'||req.frame()!==appFrame||response.status!==200||
         body.length!==pin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==pin.sha256){
       denied.push('House asset bytes');return r.abort();
      }
      houseAssets.set(key,{req,pin});
     }
    }
    const miniPackagePin=miniPackagePins.get(u.href.slice((origin+ingress).length));
    if(miniPackagePin&&(req.method()!=='GET'||response.status!==200||body.length!==miniPackagePin.bytes||
       require('node:crypto').createHash('sha256').update(body).digest('hex')!==miniPackagePin.sha256)){
     if(currentMiniAsset)noteMiniDenial('body-pin',currentMiniAsset.path,currentMiniAsset.phase);denied.push('mini package bytes');return r.abort();
    }
    const selectedMiniPhase=journeyAsset&&journeyMiniStages.includes(journeyAsset.phase)?journeyAsset.phase:
      brainAsset&&m3?.miniPhase(brainAsset.stage)?brainAsset.stage:null;
    const selectedMiniFrame=selectedMiniPhase?req.frame():null,selectedMiniRow=selectedMiniPhase?miniPhaseRow(selectedMiniPhase):null;
    if(selectedMiniPhase&&(!await miniRouteCurrent(selectedMiniPhase,selectedMiniFrame,selectedMiniRow).catch(()=>false)||
       !miniRouteBasis(selectedMiniPhase,selectedMiniFrame,selectedMiniRow)||req.frame()!==selectedMiniFrame)){
     denied.push('mini retired body');return r.abort();
    }
    if(temperatureAsset&&(!currentTemperatureHistoryBody(temperatureAsset.pin,body,response.status)||
       !await temperatureHistoryCurrent(temperatureAsset.frame).catch(()=>false)||req.frame()!==temperatureAsset.frame||temperatureHistoryReceipt!==temperatureAsset)){
     noteTemperatureHistoryDenial(currentTemperatureHistoryBody(temperatureAsset.pin,body,response.status)?'body-custody':'body-pin');denied.push('temperature history module body');return r.abort();
    }
    if(currentMiniAsset&&(!await currentStockAssetCurrent(currentMiniAsset.phase,currentMiniAsset.frame).catch(()=>false)||
       !currentStockAssetBasis(currentMiniAsset.phase,currentMiniAsset.frame)||req.frame()!==currentMiniAsset.frame||
       body.length!==currentMiniAsset.pin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==currentMiniAsset.pin.sha256)){
     if(failureTelemetry)noteMiniDenial(body.length!==currentMiniAsset.pin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==currentMiniAsset.pin.sha256?'body-pin':'body-custody',currentMiniAsset.path,currentMiniAsset.phase);denied.push('current Mini retired body');return r.abort();
    }
    if(req===styxModuleRequest&&(stage!=='direct-styx-selected'||closing||denied.length||!proofReady()||
       response.status!==200||body.length!==styxModulePin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==styxModulePin.sha256)){
     denied.push('Styx module bytes');return r.abort();
    }
    if(afterrunMode){
     const asset=afterrunAssets.get(u.pathname.slice(ingress.length));
     if(asset?.req===req&&(stage!==afterrunFixture.configuredPhase||proofNumber!==2||!proofReady()||afterrunReader.done!==2||
        body.length!==asset.pin.bytes||afterrunFixture.hash(body)!==asset.pin.sha256||!await afterrunClick().catch(()=>false))){
      denied.push('afterrun module bytes');return r.abort();
     }
    }
    if(req===conditionAsset?.req&&(stage!=='journey-condition-read'||proofNumber!==3||!proofReady()||conditionReader.done!==2||
       body.length!==journeyConditionPin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==journeyConditionPin.sha256||
       !await journeyConditionClick().catch(()=>false))){denied.push('condition projector bytes');return r.abort();}
    if(journeyAsset&&(stage!==journeyAsset.phase||closing||denied.length||!proofReady()||body.length!==journeyAsset.pin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==journeyAsset.pin.sha256)){
     denied.push('journey asset bytes');return r.abort();
    }
    if(effectAsset&&m5.hash(body)!==effectAsset.sha){denied.push('upstream');return r.abort();}
    if(brainAsset&&(body.length!==brainAsset.pin.bytes||require('node:crypto').createHash('sha256').update(body).digest('hex')!==brainAsset.pin.sha256)){
     denied.push('upstream');return r.abort();
    }
    if(brainOriginal&&u.pathname===ingress+'assets/app-panel/zone-v27.js'&&(body.length!==m3.originalPin.bytes||
       require('node:crypto').createHash('sha256').update(body).digest('hex')!==m3.originalPin.sha256)){
     denied.push('upstream');return r.abort();
    }
    if((req===moduleRequest||req===returnedModule)&&require('node:crypto').createHash('sha256').update(body).digest('hex')!==
       (currentMiniStock?currentMiniPinSource['stock-scene-preview.js'].sha256:editorCase||rulesCurrent?'85d7c108a42abfa8dedbbb4be37633a5ee8f8938dc278b355075c1119f7ff044':'d456080a895f1bd1a20741d6c52749a7897486f37b3d0f8fbb6b18389bea2b64')){
     denied.push('rules bytes');return r.abort();
    }
    if(zoneLabelMode&&u.pathname===ingress+'assets/app-panel/zone-v27.js'&&require('node:crypto').createHash('sha256').update(body).digest('hex')!==
      (currentMiniStock?currentMiniPinSource['app-panel/zone-v27.js'].sha256:zoneLabelHelperSHA)){denied.push('label helper bytes');return r.abort();}
    if(editorCase&&u.pathname===ingress+'assets/app-panel/zone-v27.js'&&require('node:crypto').createHash('sha256').update(body).digest('hex')!==(currentMiniStock?currentMiniPinSource['app-panel/zone-v27.js'].sha256:'fec68ccf00f0097eeed7ac4453c0d5d38a679bec53c32b1f621f718425875637')){
     denied.push('helper bytes');return r.abort();
    }
    if(selectedMiniPhase&&(!miniRouteBasis(selectedMiniPhase,selectedMiniFrame,selectedMiniRow)||req.frame()!==selectedMiniFrame)){
     denied.push('mini retired body');return r.abort();
    }
    if(temperatureAsset&&(!temperatureHistoryBasis(temperatureAsset.frame)||req.frame()!==temperatureAsset.frame||temperatureHistoryReceipt!==temperatureAsset)){
     noteTemperatureHistoryDenial('body-custody');denied.push('temperature history module retired body');return r.abort();
    }
    if(currentMiniAsset&&(!currentStockAssetBasis(currentMiniAsset.phase,currentMiniAsset.frame)||req.frame()!==currentMiniAsset.frame)){
     noteMiniDenial('body-custody',currentMiniAsset.path,currentMiniAsset.phase);denied.push('current Mini retired body');return r.abort();
    }
    try{
     const delivery=r.fulfill({status:response.status,headers:returned,body});
     if(currentMiniAsset)currentMiniAsset.delivery=delivery;
     if(temperatureAsset)temperatureHistoryReceipt.delivery=delivery;
     if(effectAsset)effectAsset.delivery=delivery;
     if(journeyAsset)journeyAsset.delivery=delivery;
     if(req===conditionAsset?.req)conditionAsset.delivery=delivery;
     if(afterrunMode){const asset=afterrunAssets.get(u.pathname.slice(ingress.length));if(asset?.req===req)asset.delivery=delivery;}
     if(dailyFan){const fanAsset=fanAssets.get(u.pathname.slice(ingress.length));if(fanAsset?.req===req)fanAsset.delivery=delivery;}
     if(houseShared||houseOverview){const houseAsset=houseAssets.get(u.pathname.slice(ingress.length));if(houseAsset?.req===req)houseAsset.delivery=delivery;}
     if(req===moduleRequest)moduleFulfill=delivery;
     if(req===returnedModule)returnModuleFulfill=delivery;
     await delivery;if(proof)postFulfilled=true;
     if(brainAsset&&!m3.complete(brainAsset,stage,body))denied.push('upstream');return;
    }
    catch{denied.push('fulfill');return;}
   }
   return r.fulfill({status:response.status,headers:returned,body});
  });
  stage='one-stock-owner-login';
  await p.goto(origin+(mainApp?'/profile/dashboard':'/profile/general'));
  await p.locator('input[name="username"]').fill(data.browser.username);
  await p.locator('input[name="password"]').fill(data.browser.password);
  const loginResponse=p.waitForResponse(r=>r.request().method()==='POST'&&/\/auth\/login_flow\//.test(new URL(r.url()).pathname));
  await p.getByRole('button',{name:/^(log in|sign in)$/i}).click();
  assert.equal((await (await loginResponse).json()).type,'create_entry');
  await p.waitForFunction(()=>document.querySelector('home-assistant')?.hass?.connection?.connected===true&&document.querySelector('home-assistant')?.hass?.user?.is_admin===true);
  liveActor=await p.evaluate(()=>document.querySelector('home-assistant').hass.user.id);assert.equal(liveActor,data.owner);afterLogin=true;
  const stock=await p.evaluate(async()=>{
   const h=document.querySelector('home-assistant').hass;
   const panels=await h.connection.sendMessagePromise({type:'get_panels'});
   return {nativeAbsent:!Object.hasOwn(panels,'pilotsuite-zone'),componentAbsent:!h.config.components.includes('pilotsuite_single_action'),actor:h.user.id};
  });
  assert.deepEqual(stock,{nativeAbsent:true,componentAbsent:true,actor:data.owner});
  const operate=el=>width===320?el.tap():(zoneBJourney||observationMode)?el.focus().then(()=>el.press('Enter')):el.click();
  if(mainApp){
   stage='stock-sidebar';
   await Promise.all([p.locator('ha-profile-dashboard').waitFor({state:'attached'}),bounded(hostReady.then(()=>queue))]);
   assert(actorReceipts>0);assert.deepEqual(denied,[]);
   await p.waitForFunction(({area,light})=>{
    const h=document.querySelector('home-assistant')?.hass;
    return h?.areas?.[area]&&h.entities?.[light]&&h.states?.[light]?.state==='off';
   },{area:data.area,light:data.light});
   owner=await p.evaluateHandle(()=>{
    const host=document.querySelector('home-assistant'),conn=host.hass.connection;
    return {host,doc:document,conn,socket:conn.socket};
   });
   assert(await currentOwner());
   if(directAuthContract)ownerlessReceipts=await probeOwnerlessDirectApp(b,{origin,appURL,ingress,actor:data.owner,currentOwner});
   if(actionService||brainOriginal||rulesScenes||m5||zoneLabelMode||zoneBJourney||afterrunMode||roleRevocation||hueDevice)await owner.evaluate((v,{id,next})=>{
    v.requests=[];
    const record=e=>v.requests.push(e.composedPath()[0]===v.frame&&e.detail?.entityId===(next&&v.requests.length===1?next:id));
    window.addEventListener('hass-more-info',record,true);
    v.stop=()=>window.removeEventListener('hass-more-info',record,true);
   },{id:zoneLabelMode?labelProof.entity:editorCase?editorCase.entity:actionEntity,next:zoneBConditionOriginal?journey.rule:null});
   const entry=p.locator('ha-sidebar a[href="/'+slug+'"]');
   if(width===320)await p.locator('ha-profile-dashboard ha-menu-button').tap();
   await entry.waitFor();assert.equal(await entry.count(),1);
   assert.equal(await p.locator('ha-sidebar a[href="/pilotsuite-zone"]').count(),0);
   await operate(entry);await p.waitForURL(origin+'/'+slug);
  }else await p.goto(origin+'/0d79c5e8_pilotsuite');
  const ha=p.locator('ha-panel-app');await ha.waitFor();
  const frame=ha.frameLocator('iframe[title="Fixture PilotSuite App"]');await frame.locator('body.ps-workspace-ready').waitFor({timeout:60000});
  assert.equal(await ha.locator('iframe').getAttribute('sandbox'),null);afterAppReady=true;
  const close=frame.locator('#app-release-notice[open] #app-release-close');if(await close.count())await close.click();
  if(mainApp){
   stage='stock-main-zones';assert.deepEqual(denied,[]);
   const shell=frame.locator('body.ps-workspace-ready'),held=await shell.elementHandle();
   const section=frame.locator('#ps-native-workspace > section.panel.ps-stock-inventory');
   const check=async(expected='off')=>{
    assert(appFrame&&await physical(appFrame));assert.equal(await ha.count(),1);assert.equal(await ha.locator('iframe').count(),1);
    assert(await shell.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document,held));
    assert.equal(await frame.locator('aside#ps-sidebar').count(),1);
    assert.equal(await frame.locator('#ps-sidebar #ps-main-navigation').count(),1);
    assert.equal(await frame.locator('section.panel.ps-stock-inventory').count(),1);assert(await section.isVisible());
    assert.equal(await frame.locator('#ps-cockpit:visible,.ps-room-tile:visible,[data-pilot-app-shell]').count(),0);
    assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
    assert(await owner.evaluate((v,{a,l,t,expected})=>{
     const states=v.host.hass.states;
     return states[a]?.state==='on'&&states[l]?.state===expected&&states[t]?.state==='18.75';
    },{a:data.anchor,l:data.light,t:data.temperature,expected}));
    assert(actorConfirmed&&attested&&posted===proofNumber&&sent.size===7&&acked.size===7);
    assert.deepEqual(denied,[]);
   };
   if(roleRevocation)assert(await owner.evaluate((v,id)=>v.host.hass.user.id===id&&v.host.hass.user.is_admin===true&&v.host.hass.user.is_owner===false,data.owner));
   const sidebar=frame.locator('aside#ps-sidebar');
   const menu=frame.locator('button.ps-menu-toggle[aria-controls="ps-sidebar"]');
   await menu.waitFor();
   if(await menu.getAttribute('aria-expanded')==='false'){
    assert.equal(await menu.innerText(),'Menü öffnen');await operate(menu);
   }
   await sidebar.waitFor();assert.equal(await menu.getAttribute('aria-expanded'),'true');
   const branch=sidebar.locator('#ps-main-navigation > details.ps-sidebar-zones');
   let m3Receipt=null;
   if(directAuthContract){
    const overview=async()=>{
     await section.getByText('Aktuelle Habitus-Zonen: 1.',{exact:true}).waitFor();await check();
     const title=section.locator('[data-ps-stock-zone-title="true"]');await title.waitFor();assert.equal(await title.count(),1);
     assert.equal(await title.innerText(),'Direct Fixture Zone · Anwesend');
     assert.equal(await branch.locator('button[data-zone-anchor="'+data.anchor+'"]').count(),1);
     assert(await currentOwner()&&await physical(appFrame)&&proofReady());assert.equal(proofNumber,1);
    };
    await overview();assert(Array.isArray(ownerlessReceipts)&&ownerlessReceipts.length===2);
    const initial=await section.elementHandle();assert(initial);
    const automation=sidebar.locator('#ps-main-navigation a[href="#ps-native-rules"]');
    await automation.waitFor({state:'visible'});assert.equal(await automation.count(),1);
    authFaultGesture=await automation.evaluateHandle(el=>{
     const doc=el.ownerDocument,win=doc.defaultView,before=doc.location.hash,g={hits:0,valid:false,stop:()=>win.removeEventListener('click',listen,true)};
     // Product navigation captures on Document and stops propagation; observe
     // the trusted event on Window before that normal handler, not on the
     // unreachable target phase. Never intercept or replay the event.
     function listen(event){
      if(!event.composedPath().includes(el))return;
      g.hits++;g.valid=event.isTrusted&&event.type==='click'&&event.currentTarget===win&&!event.defaultPrevented&&event.button===0&&
       !event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&el.isConnected&&el.ownerDocument===doc&&
       el.getClientRects().length>0&&before==='#ps-native-zones'&&before===doc.location.hash&&el.getAttribute('href')==='#ps-native-rules';
     }
     win.addEventListener('click',listen,true);return g;
    });
    try{
     stage='direct-auth-module-failure';await operate(automation);
     await appFrame.waitForFunction(old=>!old.isConnected,initial);
     await section.getByText('Die aktuelle Ansicht konnte nicht geladen werden.',{exact:true}).waitFor();
     assert.equal(authFaultAttempts,1);assert(authFaultRequest&&authFaultRequest.frame()===appFrame);
     const failure=await authFaultRequest.response();assert.equal(failure?.status(),503);assert.equal(failure?.frame(),appFrame);
     assert(await authFaultGesture.evaluate(g=>g.hits===1&&g.valid===true));
     assert.equal(await section.getByRole('button',{name:'Automation in Home Assistant erstellen',exact:true}).count(),0);
     assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
     assert.equal(await frame.getByRole('button',{name:'Bestehende HA-Sitzung erneut prüfen',exact:true}).count(),0);
     assert(await currentOwner()&&await physical(appFrame)&&proofReady());
     // Observe the failed module in place without relogin, retry or new
     // authority. The ordinary route remains the same App document.
     await p.waitForTimeout(800);assert.equal(authFaultAttempts,1);assert.deepEqual(denied,[]);
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     if(!await branch.evaluate(el=>el.open))await operate(branch.locator(':scope > summary'));
     const back=branch.getByRole('link',{name:'Zonenübersicht',exact:true});await back.waitFor({state:'visible'});
     stage='direct-auth-module-return';await operate(back);await overview();
     assert.equal(authFaultAttempts,1);assert.deepEqual([denied,writes,custom],[[],[],[]]);
     authContractReceipt=Object.freeze({width,ownerless:ownerlessReceipts,oneExistingOwner:true,positiveOverview:2,module503:1,
      returnSameDocument:true,additionalRead:false,popup:false,mutation:false});
    }finally{
     try{if(authFaultGesture)await authFaultGesture.evaluate(g=>g.stop());}finally{await authFaultGesture?.dispose();authFaultGesture=null;await initial.dispose();}
    }
   }else if(directStyxMenu){
    const currentHumidityStates=()=>owner.evaluate(directStyxHumidityStateWitness,styxSeed);
    const group=sidebar.locator('#ps-main-navigation > details.ps-sidebar-styx');
    const reveal=async()=>{if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);await sidebar.waitFor();};
    await section.getByText('Aktuelle Habitus-Zonen: 1.',{exact:true}).waitFor();await check();
    assert(styxRegistryAccepted&&proofNumber===1&&await currentHumidityStates());
    assert.equal(await group.count(),1);
    const summary=group.locator(':scope > summary'),chat=group.getByRole('link',{name:'Chat',exact:true}),local=group.getByRole('link',{name:'Zonenauskunft',exact:true});
    assert.equal(await summary.textContent(),'Styx');assert.equal(await group.evaluate(el=>el.open),false);
    assert.equal(await chat.count(),0);assert.equal(await local.count(),0);
    await summary.focus();await summary.press('Enter');
    assert.equal(await chat.getAttribute('href'),'chat');assert.equal(await local.getAttribute('href'),'#ps-native-styx');
    assert.equal(await sidebar.locator('a[href="chat"]').count(),1);assert.equal(await sidebar.locator('a[href="#ps-native-styx"]').count(),1);
    stage='direct-styx-chooser';await operate(local);
    await frame.locator('#ps-view-title').filter({hasText:'Styx · Zonenauskunft'}).waitFor();
    await section.getByText('Wähle eine Habitus-Zone für die lokale Auskunft.',{exact:true}).waitFor();
    const currentLocal=group.locator('a[href="#ps-native-styx"]');
    assert.equal(await currentLocal.count(),1);assert.equal(await currentLocal.getAttribute('aria-current'),'page');assert.equal(styxModuleRequest,null);
    const pick=section.locator('.selection-tools').getByRole('button',{name:'Direct Fixture Zone',exact:true});
    await pick.waitFor();assert.equal(await pick.count(),1);stage='direct-styx-selected';await operate(pick);
    const field=section.getByRole('textbox',{name:'Frage zur Zone',exact:true}),submit=section.getByRole('button',{name:'Auskunft prüfen',exact:true});
    await field.waitFor();assert.equal(await field.inputValue(),'');assert(styxModuleRequest&&styxModuleRequest.frame()===appFrame);
    const asset=await styxModuleRequest.response();assert.equal(asset?.status(),200);assert.equal(asset?.frame(),appFrame);
    assert.equal((await asset.body()).length,styxModulePin.bytes);assert.equal(require('node:crypto').createHash('sha256').update(await asset.body()).digest('hex'),styxModulePin.sha256);
    assert.deepEqual(await section.getByRole('group',{name:'Beispielfragen einsetzen'}).getByRole('button').allTextContents(),['Präsenzsignal','Temperatur','Luftfeuchtigkeit','Lux']);
    const baseline={...traffic.frame};
    await field.fill('Synthetische freie Frage');await operate(submit);
    assert.equal(await section.locator('[data-verdict]').count(),0,'free prompt is not a typed measure');
    assert.deepEqual(traffic.frame,baseline);
    await operate(section.getByRole('button',{name:'Temperatur',exact:true}));
    assert.equal(await field.inputValue(),'Wie ist die Temperatur in „Direct Fixture Zone“?');await operate(submit);
    const temperature=section.locator('[data-verdict="measurement"]');
    await temperature.waitFor();assert.equal(await temperature.textContent(),'Direct Fixture Zone: Temperatur 18,75 °C. Beim Lesen gemeldeter Einzelmesswert eines aktuell lesbaren, direkt zugeordneten Sensors. Kein Geräteauftrag.');
    assert.deepEqual(traffic.frame,baseline);assert(await currentOwner()&&await physical(appFrame)&&proofReady());
    await operate(section.getByRole('button',{name:'Messwert neu wählen',exact:true}));
    assert.equal(await field.inputValue(),'');assert.equal(await temperature.count(),0);
    const humidityPreset=section.getByRole('button',{name:'Luftfeuchtigkeit',exact:true});
    const humidityQuestion='Wie ist die Luftfeuchtigkeit in „Direct Fixture Zone“?';
    await humidityPreset.waitFor();assert.equal(await humidityPreset.count(),1);
    // Synthetic click and hand-entered text cannot create a trusted typed intent.
    await humidityPreset.evaluate(el=>el.click());assert.equal(await field.inputValue(),'');
    await field.fill(humidityQuestion);await operate(submit);
    assert.equal(await section.locator('[data-verdict]').count(),0,'typed text without selected preset is not an admitted measure');
    assert.deepEqual(traffic.frame,baseline);assert(await currentOwner()&&await physical(appFrame)&&proofReady()&&await currentHumidityStates());
    await operate(humidityPreset);assert.equal(await field.inputValue(),humidityQuestion);await operate(submit);
    const humidity=section.locator('[data-verdict="measurement"]');
    await humidity.waitFor();assert.equal(await humidity.count(),1);
    assert.equal(await humidity.textContent(),'Direct Fixture Zone: Luftfeuchtigkeit 42,5 %. Beim Lesen gemeldeter Einzelmesswert eines aktuell lesbaren, direkt zugeordneten Sensors. Kein Geräteauftrag.');
    assert.deepEqual(traffic.frame,baseline);assert(await currentOwner()&&await physical(appFrame)&&proofReady()&&await currentHumidityStates());
    await operate(section.getByRole('button',{name:'Messwert neu wählen',exact:true}));
    assert.equal(await field.inputValue(),'');assert.equal(await section.locator('[data-verdict]').count(),0);
    assert.deepEqual(traffic.frame,baseline);assert(await currentOwner()&&await physical(appFrame)&&proofReady()&&await currentHumidityStates());
    await operate(section.getByRole('button',{name:'Präsenzsignal',exact:true}));await operate(submit);
    const presence=section.locator('[data-verdict="presence"]');
    await presence.waitFor();assert.equal(await presence.textContent(),'Direct Fixture Zone: Das Präsenzsignal war beim Lesen aktiv. Das ist kein sicherer Nachweis über Personen. Kein Geräteauftrag.');
    assert.deepEqual(traffic.frame,baseline);assert(await currentOwner()&&await physical(appFrame)&&proofReady());
    await operate(section.getByRole('button',{name:'Andere Habitus-Zone wählen',exact:true}));
    await section.getByText('Wähle eine Habitus-Zone für die lokale Auskunft.',{exact:true}).waitFor();
    assert.equal(await section.locator('[data-verdict]').count(),0);await reveal();
    if(!await branch.evaluate(el=>el.open))await operate(branch.locator(':scope > summary'));
    const back=branch.getByRole('link',{name:'Zonenübersicht',exact:true});await operate(back);
    await section.getByText('Aktuelle Habitus-Zonen: 1.',{exact:true}).waitFor();await check();
    assert.deepEqual(traffic.frame,baseline);assert.equal(proofNumber,1);assert(styxRegistryAccepted&&await currentHumidityStates());
    styxReceipt=Object.freeze({width,oneExistingOwner:true,menuEntries:2,localAnswers:3,freePromptDenied:true,humidityPresetRequired:true,humidityExact:true,humidityDecoysExcluded:true,humidityCleared:true,retiredValueCleared:true,additionalRead:false,popup:false,mutation:false,provider:false,chatOpened:false});
   }else if(houseShared){
    await check();assert(proofNumber===1&&proofReady()&&houseRegistryAccepted.size===3);
    const expected=houseSharedExpected(houseReceipt);
    const currentStates=()=>owner.evaluate((v,r)=>{
     const hass=v.host.hass;
     return !!hass.devices&&typeof hass.devices==='object'&&r.roots.every(row=>hass.states[row.entity]?.state===row.state&&
      hass.states[row.entity]?.attributes?.device_class==='occupancy')&&r.controls.filter(row=>row.hidden===null).every(row=>hass.states[row.entity]?.state===row.state);
    },houseReceipt);
    const hidden=houseReceipt.controls.find(v=>v.hidden==='user');
    assert(await currentStates());
    const house=section.locator('[data-ps-stock-house-overview="true"]');
    await house.getByRole('heading',{name:expected.text[0],exact:true}).waitFor();assert.equal(await house.count(),1);
    assert(await appFrame.evaluate(houseOverviewDOM,expected));
    const text=await section.textContent();assert(!text.includes(hidden.entity)&&!text.includes(hidden.name));
    await check();assert(await currentStates()&&proofNumber===1&&proofReady()&&!readID&&!serviceID&&!contextID&&!helper);
    await verifyHouseAssetReceipts();
    houseTerminal=Object.freeze({width,mode:'shared-switches',visibleRoots:2,controls:{on:1,off:2,unknown:1,shared:1,unmapped:4},
     omitted:1,registeredGroupingProven:false,wholeHouseComplete:false,oneExistingOwner:true,
     reviewNavigationOffered:expected.review.rows.filter(row=>row.caption).length,reviewNavigationClicked:false});
   }else if(m3){
    await check();
    if(houseOverview){
     assert(houseSeed&&proofNumber===1&&proofReady());
     const rootStates=()=>owner.evaluate((v,{roots,light})=>{
      const hass=v.host.hass;
      return !!hass.devices&&typeof hass.devices==='object'&&roots.every(row=>hass.states[row.entity]?.state===row.state&&
       hass.states[row.entity]?.attributes?.device_class==='occupancy')&&hass.states[light]?.state==='off';
     },{roots:m3.roots,light:data.light});
     assert(await rootStates());
     const house=section.locator('[data-ps-stock-house-overview="true"]');
     await house.getByRole('heading',{name:houseSeed.text[0],exact:true}).waitFor();
     assert.equal(await house.count(),1);
     assert(await appFrame.evaluate(houseOverviewDOM,houseSeed));
     await check();assert(await rootStates()&&proofNumber===1&&proofReady()&&!readID&&!serviceID&&!contextID);
     houseTerminal=Object.freeze({width,mode:houseSeed.mode,declaredRoots:houseSeed.declaredRoots,visibleRoots:houseSeed.rows.length,
      rootRosterComplete:houseSeed.rootComplete,presence:{on:5,off:7,unknown:1},controls:{on:0,off:1,unknown:0,unmapped:1},
      sharedOrRegisteredGroupingProven:false,omitted:houseSeed.rootComplete?0:null,wholeHouseComplete:false,oneExistingOwner:true,
      reviewNavigationOffered:houseSeed.review.rows.filter(row=>row.caption).length,reviewNavigationClicked:false});
     // Exact same overview owner, without Zone öffnen or camera action.
     // The old House and subsequent M3 proof remain separate and unchanged.
     assert(houseOrderRegistryAccepted&&await owner.evaluate(houseMixedOrderHostWitness,houseOrder));
     await verifyHouseAssetReceipts();
     const orderBaseline={...traffic.frame};
     const exactSummary=section.locator('details > summary').filter({has:frame.locator('[data-ps-stock-zone-title="true"]').filter({hasText:/^Direct Fixture Zone · Anwesend$/})});
     await exactSummary.waitFor();assert.equal(await exactSummary.count(),1);
     assert.equal(await exactSummary.evaluate(el=>el.parentElement.open),false);
     if(width===320){
      const drawerFrame=appFrame;
      await closeHouseMobileDrawer({appFrame:drawerFrame,menu,sidebar,summary:exactSummary,operate,current:async()=>{
       await check();
       assert(appFrame===drawerFrame&&await currentOwner()&&await physical(drawerFrame)&&proofReady()&&await owner.evaluate(houseMixedOrderHostWitness,houseOrder));
       assert.deepEqual(traffic.frame,orderBaseline);assert(!readID&&!serviceID&&!contextID&&!denied.length&&proofNumber===1);
      }});
     }
     await operate(exactSummary);
     const order=await exactSummary.evaluateHandle(houseMixedOrderWitness,{mode:houseOrder.mode});
     try{
      const checked=async open=>{
       assert(await order.evaluate((w,open)=>!!w&&w.current(open),open));
       assert(await currentOwner()&&await physical(appFrame)&&proofReady()&&await owner.evaluate(houseMixedOrderHostWitness,houseOrder));
       assert.deepEqual(traffic.frame,orderBaseline);assert(!readID&&!serviceID&&!contextID&&!denied.length&&proofNumber===1);
      };
      await checked(true);await operate(exactSummary);await checked(false);await operate(exactSummary);await checked(true);
      // Restore initial collapsed overview before the existing M3 navigation.
      await operate(exactSummary);await checked(false);
     }finally{await order.dispose();}
     assert(await appFrame.evaluate(houseOverviewDOM,houseSeed));
     houseOrderTerminal=Object.freeze({width,mode:houseOrder.mode,oneExistingOwner:true,sevenMembers:7,completeRoster:houseOrder.mode==='complete',
      actualPassiveRegistryPair:true,groupedPassive2:houseOrder.mode==='complete',exactOrder:true,distinctCardParents:true,cameraMounted:false,additionalRead:false,additionalService:false,stableSameDOM:true});
    }
    const brainCheck=async()=>{
     assert(appFrame&&await physical(appFrame));assert.equal(await ha.count(),1);assert.equal(await ha.locator('iframe').count(),1);
     assert(await shell.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document,held));
     assert.equal(await frame.locator('aside#ps-sidebar #ps-main-navigation').count(),1);
     assert.equal(await frame.locator('.ps-stock-brain-renderer > .brain-panel').count(),1);
     if(houseOverview)assert.equal(await frame.locator('[data-ps-stock-house-overview=\"true\"]').count(),0);
     assert.equal(await frame.locator('#ps-cockpit:visible,.ps-room-tile:visible,[data-pilot-app-shell]').count(),0);
     assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
     assert(await owner.evaluate((v,{roots,member,light,temperature})=>{
      const states=v.host.hass.states;
      return roots.filter(row=>!row.hidden).every(row=>states[row.entity]?.state===row.state&&states[row.entity]?.attributes?.device_class==='occupancy')&&
       states[member.entity]?.state===member.state&&states[light]?.state==='off'&&states[temperature]?.state==='18.75';
     },{roots:m3.roots,member:m3.member,light:data.light,temperature:data.temperature}));
     assert(actorConfirmed&&attested&&posted===proofNumber&&sent.size===7&&acked.size===7);
     assert.deepEqual(denied,[]);
    };
    const openOriginal=async(info,marker,fromMini=false)=>{
     assert(brainOriginal&&proofNumber===1&&!gesture&&!readID&&!serviceID&&!contextID);
     const target=info.getByRole('button',{name:fromMini?'Original in Home Assistant öffnen: Direct Fixture Light':'Original in Home Assistant öffnen',exact:true});
     await target.waitFor();assert.equal(await target.count(),1);
     assert(await physical(appFrame)&&proofReady()&&denied.length===0);
     assert(await owner.evaluate((v,id)=>{
      v.sample=v.host.hass.states[id];v.url=location.href;
      return !v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&
       !new URL(v.url).searchParams.has('more-info-entity-id')&&v.sample.state==='off';
     },data.light));
     gesture=await target.evaluateHandle((el,{marker,id,anchor,fromMini})=>{
      const info=el.closest('section.ps-stock-brain-info'),pane=info?.parentElement,body=el.parentNode,
        map=pane?.querySelector('.ps-stock-brain-renderer>.brain-panel[data-brain-level="zone"]'),
        card=fromMini?el.closest('details'):null,zone=card?.parentElement.closest('details');
      const current=()=>fromMini?el.isConnected&&el.ownerDocument===document&&el.closest('details')===card&&card.open&&
       !!zone&&zone.open&&zone.contains(card)&&card.querySelector(':scope > code')?.textContent===id&&
       !!zone.querySelector(':scope > section[data-ps-stock-selected-mini="true"]')&&
       location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor:
       el.isConnected&&el.ownerDocument===document&&el.parentNode===body&&info?.contains(el)&&!info.hidden&&
       pane?.isConnected&&map?.isConnected&&map.dataset.brainLevel==='zone'&&marker.isConnected&&map.contains(marker)&&
       marker.dataset.brainKey===id&&[...body.querySelectorAll('p')].some(row=>row.textContent===id)&&
       document.defaultView.location.hash==='#ps-native-brain'&&document.defaultView.history.state?.psNativeSensor?.anchor===anchor;
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
      function capture(e){
       g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();
      }
      el.addEventListener('click',capture,true);return g;
     },{marker,id:data.light,anchor:data.anchor,fromMini});
     try{
      proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
      await operate(target);assert(await clicked());
      const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
      await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
      const toggle=modal.locator('ha-state-control-toggle ha-control-switch').getByRole('switch');
      await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');
      await p.waitForFunction(id=>{
       const m=document.querySelector('home-assistant').shadowRoot.querySelector('ha-more-info-dialog');
       return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id;
      },data.light);
      assert(helper&&readID&&entry&&proofReady());assert(!serviceID&&!contextID);
      if(fromMini)assert(await owner.evaluate((v,registry)=>{
       const dialog=v.host.shadowRoot.querySelector('ha-more-info-dialog');return dialog?._entry?.id===registry;
      },miniLightIdentity.id));
      await (fromMini?check:brainCheck)();
      const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
      await dismiss.waitFor();await operate(dismiss);await dialog.waitFor({state:'detached'});
      await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled,gesture);
      assert(await owner.evaluate((v,id)=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&
       !history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame&&
       v.host.hass.states[id]===v.sample&&v.sample.state==='off',data.light));
      assert(await clicked());await (fromMini?check:brainCheck)();
     }finally{
      if(gesture){try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}}
     }
    };
    try{
     const phase=value=>{stage=value;brainSubstep=null;brainFocusFailure=null;brainRectFailure=null;};
     if(miniMode)m3Receipt=await brain.runMiniM3({m3,data,frame,appFrame,operate,menu,sidebar,branch,check,brainCheck,phase,openOriginal,width});
     else m3Receipt=await brain.runM3({m3,data,frame,p,operate,menu,sidebar,branch,check:brainCheck,miniCheck:check,
      phase,substep:recordBrainSubstep,reportFocusFailure:recordFocusFailure,reportMarkerReveal:recordMarkerReveal,reportRectFailure:recordRectFailure,openOriginal,moduleURL:origin+ingress+'assets/app-panel/brain-scene-v5.js',width});
    }finally{if(brainOriginal)await owner.evaluate(v=>v.stop());}
    assert.deepEqual(m3Receipt.variant,brainMode);
    m3Receipt.assets=m3.verifyAssets();assert.equal(m3Receipt.original,brainOriginal?1:0);
   }else if(observationMode){
    // Selected current zone, then existing Engine; no new profile creation,
    // service, or history until its sole deliberate stock action.
    await check();
    const settingsBranch=sidebar.locator('#ps-main-navigation > details.ps-sidebar-settings');
    const openMenu=async()=>{
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     await sidebar.waitFor();
    };
    const chooseZone=async(returning=false)=>{
     await openMenu();const summary=branch.locator(':scope > summary');
     if(!await branch.evaluate(el=>el.open))await operate(summary);
     const choice=branch.locator('button[data-zone-anchor="'+data.anchor+'"]');
     await choice.waitFor();assert.equal(await choice.count(),1);
     if(currentMiniStock){
      if(returning){
       assert(!observationReturnArmed&&observationReturnMiniCanvasId===null&&proofReady()&&await observationClick());
       observationReturnArmed=true;assert(observationReturnBasis());stage=currentObservationReturnStage;
      }else{
       assert(proofNumber===1&&singletonMiniCanvasId===null&&!observationReturnArmed&&proofReady());stage=currentMiniStage;
      }
     }
     await operate(choice);
     await appFrame.waitForFunction(a=>location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===a,data.anchor);
     await section.locator('[data-ps-stock-zone-title="true"]').filter({hasText:'Direct Fixture Zone'}).waitFor();
    };
    const verifyObservationMini=async returning=>{
     if(!currentMiniStock)return;
     const phase=returning?'observation-return-mini':'mini',stageExpected=returning?currentObservationReturnStage:currentMiniStage;
     const verified=await miniBrain.verifySelectedMini({frame,row:{entity:data.anchor,name:'Direct Fixture Zone',state:'on'},
      selectedView:currentMiniView,color:'#66b0f3',present:1});
     await verifyCurrentMiniAssets(phase);assert(await miniRouteCurrent(stageExpected,appFrame));
     assert(Number.isSafeInteger(verified.id)&&verified.id>0);
     if(returning){assert(observationReturnMiniCanvasId===null&&verified.id!==singletonMiniCanvasId&&observationReturnBasis());observationReturnMiniCanvasId=verified.id;}
     else{assert(singletonMiniCanvasId===null);singletonMiniCanvasId=verified.id;}
     stage='stock-main-selection';
    };
    const enterEngine=async()=>{
     await openMenu();if(!await settingsBranch.evaluate(el=>el.open))await operate(settingsBranch.locator(':scope > summary'));
     const engine=settingsBranch.locator('a[href="#ps-native-settings"]');await engine.waitFor();assert.equal(await engine.count(),1);await operate(engine);
     await appFrame.waitForFunction(a=>location.hash==='#ps-native-settings'&&history.state?.psNativeSettings?.anchor===a&&history.state.psNativeSettings.section==='habitus',data.anchor);
     const box=frame.locator('[data-ps-stock-zone-observation]');await box.waitFor();assert.equal(await box.count(),1);return box;
    };
    await chooseZone();await verifyObservationMini(false);await check();const box=await enterEngine(),button=box.getByRole('button',{name:'Bewegungsbeobachtung lesen (6 Std.)',exact:true});
    await button.waitFor();assert(await button.isEnabled());assert.equal(await button.count(),1);
    assert(await box.getByRole('status').filter({hasText:'Noch keine Recorder-Beobachtung gelesen.'}).isVisible());
    assert(!observationAsset&&!observationHistoryId&&observationLocalRequests.length===0&&proofReady());
    assert(await owner.evaluate((v,ids)=>[ids.root,ids.relevant,ids.ignored].every(id=>v.host.hass.states[id]?.state==='on'),
     {root:data.anchor,relevant:observationRelevant,ignored:observationIgnored}));
    assert(await shell.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document,held));
    gesture=await button.evaluateHandle((el,anchor)=>{
     const box=el.closest('[data-ps-stock-zone-observation]'),pane=box.closest('section.panel.ps-stock-inventory');
     const current=()=>el.isConnected&&el.ownerDocument===document&&el.parentElement===box&&box.isConnected&&pane.contains(box)&&
      !box.hidden&&el.getClientRects().length>0&&location.hash==='#ps-native-settings'&&history.state?.psNativeSettings?.anchor===anchor&&
      history.state.psNativeSettings.section==='habitus';
     const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
     function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();}
     el.addEventListener('click',capture,true);return g;
    },data.anchor);
    try{
     stage='observation';proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(button);assert(await clicked());
     if(observationMode==='--zone-observation'){
      await bounded(observationTerminal);
      await box.getByRole('status').filter({hasText:'Gemeldete Aktivierungen: 1 · Zusammengefasste Folgen mit mindestens 5 Minuten Abstand: 1.'}).waitFor();
      const status=await box.getByRole('status').innerText();assert.match(status,/Frühere Gerätezuordnung und durchgängige Abdeckung nicht belegt; beim Lesen geprüft, nichts gespeichert/);
      const rows=box.locator('ul > li');assert.equal(await rows.count(),1);
      assert.equal(await rows.innerText(),'Direct Fixture Relevant Motion ('+observationRelevant+'): 1 beobachtete Aktivierungen · 4 auswertbare Meldungen · Lücken oder fehlende Ausgangslage');
      assert(proofReady()&&observationHistoryReceipt&&observationLocalReplies.length===2&&observationAsset);
      await chooseZone(true);assert.equal(await box.count(),0);assert(!await clicked());
      await verifyObservationMini(true);const fresh=await enterEngine();await fresh.getByRole('status').filter({hasText:'Noch keine Recorder-Beobachtung gelesen.'}).waitFor();
      assert.equal(await fresh.locator('ul > li').count(),0);assert.equal(observationLocalRequests.length,2);
     }else if(observationMode==='--zone-observation-no-profile'){
      await box.getByRole('status').filter({hasText:'Beobachtung nicht mehr aktuell oder nicht verfügbar.'}).waitFor();
      assert.equal(await box.locator('ul > li').count(),0);assert(proofReady()&&observationLocalReplies.length===1&&observationLocalReplies[0]===409&&!observationHistoryId&&observationAsset);
     }else{
      // One genuine Core result held unchanged; leave the physical selected
      // read before releasing it. No second read or replacement response.
      await bounded(observationTerminal);assert(observationRelease&&observationHeld&&observationHistoryReceipt&&observationLocalReplies.length===1);
      await chooseZone(true);assert.equal(await box.count(),0);assert(!await clicked());
      observationRelease();
      await p.waitForFunction(id=>{const commands=document.querySelector('home-assistant')?.hass?.connection?.commands;return commands instanceof Map&&!commands.has(id);},observationHistoryId);
      await verifyObservationMini(true);const fresh=await enterEngine();
      await fresh.getByRole('status').filter({hasText:'Noch keine Recorder-Beobachtung gelesen.'}).waitFor();
      assert.equal(await fresh.locator('ul > li').count(),0);assert.equal(observationLocalRequests.length,1);assert.equal(observationLocalReplies.length,1);
     }
     assert(await currentOwner()&&await physical(appFrame));assert.equal(sent.size,7);assert.equal(acked.size,7);assert.deepEqual(denied,[]);
     assert(await shell.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document,held));
    }finally{
     if(observationRelease)observationRelease();
     if(gesture){try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}}
    }
   }else if(zoneBJourney){
    // One session and two distinct admitted HA roots. No fake anatomical
    // roster, no synthetic click, no injected route or history state.
    await check();
    const summary=branch.locator(':scope > summary');
    await summary.waitFor();if(!await branch.evaluate(el=>el.open))await operate(summary);
    const choices=branch.locator('button[data-zone-anchor]:visible');
    assert.equal(await choices.count(),2);
    assert.deepEqual((await choices.evaluateAll(nodes=>nodes.map(el=>el.dataset.zoneAnchor))).sort(),[data.anchor,journey.anchor].sort());
    const bChoice=branch.locator('button[data-zone-anchor="'+journey.anchor+'"]');
    assert.equal(await bChoice.count(),1);assert.equal(await bChoice.innerText(),journey.name);
    stage='journey-select';await operate(bChoice);
    const selected=section.locator('details[open]').filter({hasText:journey.name});
    const title=section.locator('[data-ps-stock-zone-title="true"]');
    const card=selected.locator('li > details').filter({hasText:journey.light});
    const historyIs=async(key,state)=>{
     assert.deepEqual(await appFrame.evaluate(({key})=>[location.hash,history.state?.[key]],{key}),state);
    };
    const exactZoneB=async()=>{
     await selected.waitFor();assert.equal(await selected.count(),1);
     assert.equal(await title.count(),1);assert.equal(await title.innerText(),journey.name+' · Nicht anwesend');
     assert.equal(await section.getByText(data.light,{exact:true}).count(),0);
     assert.equal(await section.getByText(rule,{exact:true}).count(),0);
     assert.equal(await section.getByText(scene,{exact:true}).count(),0);
     assert.equal(await card.count(),1);assert.equal(await card.locator(':scope > code').textContent(),journey.light);
     await historyIs('psNativeZone',['#ps-native-zones',{anchor:journey.anchor,room:null}]);await check();
    };
    const journeyMiniFrames=[];
    const checkMiniB=async()=>{
     assert(journeyPlan&&journeyMiniStages.includes(stage));
     const verified=await journeyBrain.verifySelectedMini({frame,row:{entity:journey.anchor,name:journey.name,state:'off'},
      selectedView:journeyPlan.selected,color:journeyPlan.color,present:0});
     assert(!journeyMiniFrames.includes(verified.id));journeyMiniFrames.push(verified.id);await check();
    };
    await exactZoneB();await checkMiniB();
    const summaryB=card.locator(':scope > summary');assert.equal(await summaryB.innerText(),'Direct Journey Light B');
    if(!await card.evaluate(el=>el.open))await operate(summaryB);
    const target=card.getByRole('button',{name:'Original in Home Assistant öffnen: Direct Journey Light B',exact:true});await target.waitFor();
    assert.equal(await target.count(),1);assert(await target.isEnabled()&&await physical(appFrame)&&proofReady());
    if(zoneBOriginalRepeat){
     assert.equal(await section.getByRole('button',{name:'Original in Home Assistant öffnen: Direct Fixture Light',exact:true}).count(),0);
     assert.equal(await section.getByText('light.nonexistent_fixture',{exact:true}).count(),0);
     assert(await owner.evaluate((v,{foreign,own})=>v.host.hass.states[foreign]?.state==='off'&&v.host.hass.states[own]?.state==='off'&&!v.requests.length,{foreign:data.light,own:journey.light}));
     // A DOM-generated untrusted activation must not open even this valid B.
     // The closed transport below admits no Original read in proof 1.
     await target.evaluate(el=>el.click());await bounded(queue);await exactZoneB();
     assert(proofNumber===1&&!helper&&!readID&&!entry&&await owner.evaluate(v=>!v.requests.length));
    }
    for(let modalCycle=0;modalCycle<journeyModalCount;modalCycle++){
    assert(await owner.evaluate((v,{id,previous})=>{
     v.sample=v.host.hass.states[id];v.url=location.href;
     return v.requests.length===previous&&v.requests.every(Boolean)&&!history.state?.dialog&&!history.state?.dialogData&&
      !new URL(v.url).searchParams.has('more-info-entity-id')&&v.sample?.entity_id===id&&v.sample.state==='off';
    },{id:journey.light,previous:modalCycle}));
    gesture=await target.evaluateHandle((el,{anchor,id,name})=>{
     const row=el.closest('details'),zone=row.parentElement.closest('details');
     const current=()=>el.isConnected&&el.ownerDocument===document&&el.closest('details')===row&&row.open&&
      zone.open&&zone.contains(row)&&row.querySelector(':scope > code').textContent===id&&
      zone.querySelector(':scope > summary > [data-ps-stock-zone-title="true"]')?.innerText===name+' · Nicht anwesend'&&
      location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor;
     const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
     function capture(e){
      g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();
     }
     el.addEventListener('click',capture,true);return g;
    },{anchor:journey.anchor,id:journey.light,name:journey.name});
    try{
     stage=modalCycle===0?'journey-original':'journey-original-repeat';proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(target);assert(await clicked());
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
     await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     const toggle=modal.locator('ha-state-control-toggle ha-control-switch').getByRole('switch');
     await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');
     const modalProof=await p.waitForFunction(({id,registry,uid,actor})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog');
      return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id&&m._entry.id===registry&&m._entry.unique_id===uid&&h.hass.user.id===actor&&h.hass.user.is_admin===true;
     },{id:journey.light,registry:journey.registry,uid:journey.uid,actor:data.owner});
     await modalProof.dispose();assert(helper&&readID&&entry&&proofReady()&&!serviceID&&!contextID);
     if(zoneBOriginalRepeat){assert.equal(await dialog.count(),1);assert.equal(c.pages().length,1);
      assert.equal(await frame.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);}
     await exactZoneB();
     stage='journey-close';
     const closeOriginal=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
     await closeOriginal.waitFor();assert.equal(await closeOriginal.count(),1);await operate(closeOriginal);await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled&&g.el.getAttribute('aria-busy')==='false',gesture);
     assert(await clicked());
     await exactZoneB();
     assert(await owner.evaluate((v,{id,count})=>v.requests.length===count&&v.requests.every(Boolean)&&v.url===location.href&&
      !history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame&&
      v.host.hass.states[id]===v.sample&&v.sample.state==='off',{id:journey.light,count:modalCycle+1}));
     if(zoneBOriginalRepeat){
      await appFrame.waitForFunction(()=>customElements.get('ps-zone-action')?.appOwnedOriginalHostFocusPending(window)===false);
      assert(await physical(appFrame)&&proofReady()&&await clicked());
      journeyOriginalReplies.push(readID);assert.equal(new Set(journeyOriginalReplies).size,modalCycle+1);
     }
    }finally{
     if(gesture){try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}}
    }
    if(zoneBOriginalRepeat&&modalCycle===0){assert(helper&&entry&&journeyOriginalReplies.length===1);readID=undefined;entry=false;}
    }
    const enterRoute=async(key,name)=>{
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     const link=sidebar.locator('#ps-main-navigation > a[href="#ps-native-'+key+'"]');
     await link.waitFor();assert.equal(await link.count(),1);assert.equal(await link.innerText(),name);
     await operate(link);return link;
    };
    const checkStable=async()=>{
     const complete=conditionReader?.done===3;
     await check();assert(proofNumber===(complete?4:journeyProofs)&&readID&&entry&&helper&&!serviceID&&!contextID&&proofReady());
     assert(await owner.evaluate((v,{k,count})=>{
      const s=v.host.hass.states;
      return v.requests.length===count&&v.requests.every(Boolean)&&location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData&&
       s[k.anchor]?.state==='off'&&s[k.light]===v.sample&&v.sample.state==='off'&&s[k.rule]?.state==='on'&&
       s[k.rule].attributes.id==='fixture_journey_rule_b'&&s[k.rule].attributes.last_triggered===null&&s[k.scene]?.state==='unknown';
     },{k:journey,count:journeyModalCount+Number(complete)}));
    };
    const journeyFrames=[];
    const checkBrainB=async()=>{
     const panel=frame.locator('.ps-stock-brain-renderer > .brain-panel[data-brain-level="zone"]');
     await panel.getByRole('heading',{name:'Zonenkarte: '+journey.name,exact:true}).waitFor();assert.equal(await panel.count(),1);
     const bMember=panel.locator('[data-brain-inventory-entity="'+journey.light+'"]');
     await bMember.waitFor({state:'visible'});assert.equal(await bMember.count(),1);
     for(const id of [data.light,data.temperature,rule,scene])assert.equal(await panel.locator('[data-brain-inventory-entity="'+id+'"]').count(),0);
     assert(journeyPlan&&journeyStages.includes(stage));
     const canvas=panel.locator('.brain-figure[data-anatomy-underlay="true"] > canvas.brain-anatomy-underlay');
     await canvas.waitFor({state:'visible'});assert.equal(await canvas.count(),1);
     const notice=panel.locator('.brain-mini-anatomy-status');
     await notice.filter({hasText:'Dieselbe anatomische Zone · aktuelle Zonenliste (nicht gespeichert)'}).waitFor({state:'visible'});
     const verified=await journeyBrain.actualCurrentFrame(canvas,journeyPlan.selected);
     journeyBrain.exactSelectedBounds(journeyPlan.selected,verified);
     assert.equal(verified.draws.length,1);journeyBrain.exactTint(verified.draws[0],journeyPlan.color,0);
     assert.equal(verified.draws[0].presentRead,0);assert.equal(verified.draws[0].proofRead,0);
     assert(!journeyFrames.includes(verified.id));journeyFrames.push(verified.id);
     assert(await owner.evaluate((v,ids)=>{
      const s=v.host.hass.states;
      return s[ids[0]]?.state==='on'&&s[ids[1]]?.state==='off'&&ids.every(id=>s[id].entity_id===id&&s[id].attributes.device_class==='occupancy');
     },[data.anchor,journey.anchor]));
     await historyIs('psNativeSensor',['#ps-native-brain',{anchor:journey.anchor}]);await checkStable();
    };
    const checkListB=async(key)=>{
     const ruleMode=key==='rules',name=ruleMode?'Automationen':'Szenen',id=ruleMode?journey.rule:journey.scene,
      label=ruleMode?'Route journey B rule fixture':'Route journey B scene fixture';
     await section.getByRole('heading',{name:name+' · '+journey.name,exact:true}).waitFor();
     const item=section.locator('ul > li');assert.equal(await item.count(),1);
     assert.equal(await item.locator(':scope > strong').innerText(),label);
     assert(await item.getByText('Dieser Zone zugeordnet',{exact:true}).isVisible());
     assert(await section.getByText(ruleMode?'1 Automation direkt zugeordnet.':'1 Szene direkt zugeordnet.',{exact:true}).isVisible());
     const original=item.getByRole('button',{name:'Original in Home Assistant · '+label+' ('+id+')',exact:true});
     assert.equal(await original.count(),1);assert(await original.isVisible());
     for(const other of [rule,scene])assert.equal(await item.getByText(other,{exact:true}).count(),0);
     await historyIs('psNativeRules',['#ps-native-'+key,{anchor:journey.anchor,section:key}]);await checkStable();
    };
    stage='journey-brain';const brainLink=await enterRoute('brain','3D-Brain');await checkBrainB();assert.equal(await brainLink.getAttribute('aria-current'),'page');
    stage='journey-rules';const rulesLink=await enterRoute('rules','Automationen');await checkListB('rules');assert.equal(await rulesLink.getAttribute('aria-current'),'page');
    stage='journey-scenes';const scenesLink=await enterRoute('scenes','Szenen');await checkListB('scenes');assert.equal(await scenesLink.getAttribute('aria-current'),'page');
    // Real child session-history traversal, not setState/route injection.
    stage='journey-back-rules';await appFrame.evaluate(()=>history.back());await checkListB('rules');
    stage='journey-back-brain';await appFrame.evaluate(()=>history.back());await checkBrainB();
    if(zoneBCrosslinks||zoneBConditionOriginal){
     // The genuine stock Brain/rule/scene and Original journey above remains
     // unchanged. Start from a freshly selected B, with no forward entry,
     // then exercise the two new contextual buttons without capture/action.
     stage='journey-crosslink-select';
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     if(!await branch.evaluate(el=>el.open))await operate(summary);
     await bChoice.waitFor({state:'visible'});assert.equal(await bChoice.count(),1);
     await operate(bChoice);await exactZoneB();await checkMiniB();await checkStable();
     const historyReceipt=()=>appFrame.evaluate(()=>({length:history.length,hash:location.hash,state:history.state}));
     const zoneState={psNativeZone:{anchor:journey.anchor,room:null}},sceneState={psNativeRules:{anchor:journey.anchor,section:'scenes'}};
     const initial=await historyReceipt();
     assert.deepEqual([initial.hash,initial.state],['#ps-native-zones',zoneState]);
     assert(Number.isSafeInteger(initial.length)&&initial.length>0);
     const captureCTA=section.getByRole('button',{name:'So gefällt’s mir · Lichtzustände erfassen',exact:true});
     const toScenes=section.getByRole('button',{name:'Szenen dieser Zone · Lichtzustände erfassen',exact:true});
     const toZone=section.getByRole('button',{name:'Aktuelle Geräte dieser Zone ansehen',exact:true});
     assert.equal(await toZone.count(),0);assert.equal(await captureCTA.count(),0);
     const clickExact=async(button,{hash,state})=>{
      await button.waitFor({state:'visible'});assert.equal(await button.count(),1);
      assert(await button.isEnabled()&&await physical(appFrame)&&proofReady());
      const mark=await button.evaluateHandle((el,{hash,state})=>{
       const panel=el.closest('#ps-native-workspace > section.panel.ps-stock-inventory'),parent=el.parentNode;
       const receipt={hits:0,valid:false,el,panel,stop:()=>el.removeEventListener('click',observe,true)};
       function observe(event){
        receipt.hits++;receipt.valid=event.isTrusted===true&&event.type==='click'&&event.currentTarget===el&&
         [2,3].includes(event.eventPhase)&&event.composedPath().includes(el)&&event.composedPath().includes(panel)&&
         el.isConnected&&el.ownerDocument===document&&el.parentNode===parent&&panel?.isConnected&&panel.contains(el)&&
         !el.hidden&&!el.disabled&&[...el.getClientRects()].some(r=>r.width>0&&r.height>0)&&location.hash===hash&&
         JSON.stringify(history.state)===JSON.stringify(state);
       }
       el.addEventListener('click',observe,true);return receipt;
      },{hash,state});
      try{
       await operate(button);
       assert(await mark.evaluate(v=>v.hits===1&&v.valid===true));
       await appFrame.waitForFunction(v=>!v.el.isConnected&&!v.panel.isConnected,mark);
       return true;
      }finally{try{await mark.evaluate(v=>v.stop());}finally{await mark.dispose();}}
     };
     stage='journey-crosslink-scenes';
     assert(await clickExact(toScenes,{hash:'#ps-native-zones',state:zoneState}));
     await checkListB('scenes');assert.equal(await toScenes.count(),0);
     assert.deepEqual(await historyReceipt(),{length:initial.length+1,hash:'#ps-native-scenes',state:sceneState});
     // The explicit capture control remains separate. It is not clicked,
     // and the unchanged closed HTTP/WS allowlist/audit rejects its load
     // or any unrequested read, mutation or service.
     assert.equal(await captureCTA.count(),1);assert(await captureCTA.isVisible());
     stage='journey-crosslink-zone';
     assert(await clickExact(toZone,{hash:'#ps-native-scenes',state:sceneState}));
     await exactZoneB();await checkMiniB();await checkStable();assert.equal(await toZone.count(),0);assert.equal(await captureCTA.count(),0);
     assert.deepEqual(await historyReceipt(),{length:initial.length+2,hash:'#ps-native-zones',state:zoneState});
     // Traverse actual child history, not a synthetic route or state write.
     stage='journey-crosslink-back-scenes';await appFrame.evaluate(()=>history.back());await checkListB('scenes');
     assert.deepEqual(await historyReceipt(),{length:initial.length+2,hash:'#ps-native-scenes',state:sceneState});
     assert.equal(await toZone.count(),1);assert.equal(await captureCTA.count(),1);
     stage='journey-crosslink-back-zone';await appFrame.evaluate(()=>history.back());await exactZoneB();await checkMiniB();await checkStable();
     assert.deepEqual(await historyReceipt(),{length:initial.length+2,hash:'#ps-native-zones',state:zoneState});
     assert.equal(await toScenes.count(),1);assert(await toScenes.isVisible());assert.equal(await toZone.count(),0);
     assert.equal(await captureCTA.count(),0);assert.deepEqual(denied,[]);assert.deepEqual(writes,[]);
     // The first complete Scenes round trip is retained above. Its two
     // forward entries remain until this new deliberate Automation click
     // truncates them; no synthetic history.replaceState or route injection.
     const rulesState={psNativeRules:{anchor:journey.anchor,section:'rules'}};
     const toRules=section.getByRole('button',{name:'Automationen dieser Zone öffnen',exact:true});
     const rulesToZone=section.getByRole('button',{name:'Zu den Geräten dieser Zone',exact:true});
     assert.equal(await toRules.count(),1);assert(await toRules.isVisible());
     assert.equal(await rulesToZone.count(),0);
     const backExact=async(button,{hash,state})=>{
      await button.waitFor({state:'visible'});assert.equal(await button.count(),1);
      assert(await physical(appFrame)&&proofReady());
      const mark=await button.evaluateHandle((el,{hash,state})=>{
       const panel=el.closest('#ps-native-workspace > section.panel.ps-stock-inventory');
       if(!panel?.isConnected||!el.isConnected||el.ownerDocument!==document||!panel.contains(el)||
          location.hash!==hash||JSON.stringify(history.state)!==JSON.stringify(state))throw Error('Retired journey crosslink');
       return {el,panel};
      },{hash,state});
      try{
       await appFrame.evaluate(()=>history.back());
       await appFrame.waitForFunction(v=>!v.el.isConnected&&!v.panel.isConnected,mark);
      }finally{await mark.dispose();}
     };
     stage='journey-rules-crosslink-rules';
     assert(await clickExact(toRules,{hash:'#ps-native-zones',state:zoneState}));
     await checkListB('rules');assert.equal(await toRules.count(),0);assert.equal(await toScenes.count(),0);
     assert.equal(await captureCTA.count(),0);assert.equal(await toZone.count(),0);
     assert.equal(await rulesToZone.count(),1);assert(await rulesToZone.isVisible());
     assert.deepEqual(await historyReceipt(),{length:initial.length+1,hash:'#ps-native-rules',state:rulesState});
     // This is navigation-only. The genuine B automation has an inert
     // event→stop config, not configured branches/waits. Do not click Details,
     // fabricate configured facts, execute a rule, or expand the closed wire.
     stage='journey-rules-crosslink-zone';
     assert(await clickExact(rulesToZone,{hash:'#ps-native-rules',state:rulesState}));
     await exactZoneB();await checkMiniB();await checkStable();
     assert.equal(await rulesToZone.count(),0);assert.equal(await captureCTA.count(),0);
     assert.deepEqual(await historyReceipt(),{length:initial.length+2,hash:'#ps-native-zones',state:zoneState});
     stage='journey-rules-crosslink-back-rules';
     await backExact(toRules,{hash:'#ps-native-zones',state:zoneState});await checkListB('rules');
     assert.deepEqual(await historyReceipt(),{length:initial.length+2,hash:'#ps-native-rules',state:rulesState});
     assert.equal(await rulesToZone.count(),1);assert(await rulesToZone.isVisible());
     assert.equal(await captureCTA.count(),0);assert.equal(await toZone.count(),0);
     stage='journey-rules-crosslink-back-zone';
     await backExact(rulesToZone,{hash:'#ps-native-rules',state:rulesState});
     await exactZoneB();await checkMiniB();await checkStable();
     assert.deepEqual(await historyReceipt(),{length:initial.length+2,hash:'#ps-native-zones',state:zoneState});
     assert.equal(await toRules.count(),1);assert(await toRules.isVisible());
     assert.equal(await toScenes.count(),1);assert(await toScenes.isVisible());
     assert.equal(await rulesToZone.count(),0);assert.equal(await toZone.count(),0);assert.equal(await captureCTA.count(),0);
     assert.deepEqual(denied,[]);assert.deepEqual(writes,[]);
     crosslinkTerminal=Object.freeze({width,trustedClicks:4,historyPushes:4,backSteps:4,
      scenes:{trustedClicks:2,historyPushes:2,backSteps:2},automations:{trustedClicks:2,historyPushes:2,backSteps:2},
      sameZone:true,sameOwner:true,capture:false,configuredBranchWaitProven:false});
     if(zoneBConditionOriginal){
      // A third, separate roundtrip starts only after the unchanged crosslinks
      // succeeded. Same existing Core, existing owner and actual B rule row.
      stage='journey-condition-list';
      assert(await clickExact(toRules,{hash:'#ps-native-zones',state:zoneState}));
      await checkListB('rules');
      const listHistory=await historyReceipt();
      assert.deepEqual(listHistory,{length:initial.length+1,hash:'#ps-native-rules',state:rulesState});
      const row=section.locator('ul > li'),caption='Route journey B rule fixture ('+journey.rule+')',
       details=row.getByRole('button',{name:'Konfiguration prüfen · '+caption,exact:true}),
       original=row.getByRole('button',{name:'Original in Home Assistant · '+caption,exact:true});
      const configured='Konfigurationsidentität beim Lesen bestätigt. Konfiguriert · Auslöser: Zustand von '+journey.anchor+
       ' · Bedingungen: '+journey.light+' = Aus · Aktionen: '+journey.light+' einschalten.'+
       ' Zustandsauslöser nennen die Entität, nicht die Übergangsrichtung. 0 Spuren beim Lesen. Kein aktuell laufender Pfad abgeleitet.';
      assert.equal(await row.count(),1);await details.waitFor();assert(await details.isEnabled());
      assert.equal(await row.getByText('Aktiviert · nicht gleichbedeutend mit laufender Ausführung',{exact:true}).count(),1);
      assert.equal(await row.getByText(configured,{exact:true}).count(),0);
      assert(await owner.evaluate((v,{j,key})=>{
       const s=v.host.hass.states;v.conditionRuleSample=s[j.rule];
       return v.conditionRuleSample?.state==='on'&&v.conditionRuleSample.attributes?.id===key&&v.conditionRuleSample.attributes.current===0&&
        v.conditionRuleSample.attributes.last_triggered===null&&s[j.anchor]?.state==='off'&&s[j.light]===v.sample&&v.sample.state==='off'&&
        v.requests.length===1&&v.requests[0]&&location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData;
      },{j:journey,key:journeyConditionKey}));
      const releaseCondition=async()=>{
       if(gesture){try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}}
      };
      const deliberateCondition=async(button,phase)=>{
       await button.waitFor({state:'visible'});assert.equal(await button.count(),1);
       assert(await button.isEnabled()&&await physical(appFrame)&&proofReady());
       gesture=await button.evaluateHandle((el,{anchor,label})=>{
        const item=el.closest('li'),panel=item?.closest('section.panel.ps-stock-inventory'),parent=el.parentNode,doc=el.ownerDocument;
        const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentNode===parent&&el.closest('li')===item&&
         item?.isConnected&&panel?.isConnected&&item.closest('section.panel.ps-stock-inventory')===panel&&
         item.querySelector(':scope > strong')?.textContent==='Route journey B rule fixture'&&el.getAttribute('aria-label')===label&&
         el.getClientRects().length>0&&location.hash==='#ps-native-rules'&&
         JSON.stringify(history.state)===JSON.stringify({psNativeRules:{anchor,section:'rules'}});
        const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',observe,true)};
        function observe(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();}
        el.addEventListener('click',observe,true);return g;
       },{anchor:journey.anchor,label:await button.getAttribute('aria-label')});
       stage=phase;proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
       await operate(button);assert(await clicked());
      };
      try{
       assert(conditionReader.done===0&&conditionReader.wires.size===0&&!conditionAsset);
       await deliberateCondition(details,'journey-condition-read');
       await row.getByText(configured,{exact:true}).waitFor({state:'visible'});
       await bounded(queue);
       assert(conditionAsset?.delivery&&conditionReader.done===2&&conditionReader.wires.size===2&&proofReady());
       await bounded(conditionAsset.delivery);
       const projected=await conditionAsset.req.response();assert(projected?.status()===200&&projected.request()===conditionAsset.req&&projected.frame()===appFrame);
       const bytes=await projected.body();assert.equal(bytes.length,journeyConditionPin.bytes);
       assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),journeyConditionPin.sha256);
       assert.equal(await row.locator('.brain-current-effect-path,[data-brain-current-stock-effect]').count(),0);
       assert.deepEqual(await historyReceipt(),listHistory);assert(await journeyConditionClick());
       await releaseCondition();
       // Separate deliberate native HA Original, no editor/execute or additional login.
       await deliberateCondition(original,'journey-condition-original');
       const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
       await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
       try{
       await p.waitForFunction(({entity,id,registry,actor})=>{
        const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog'),s=h.hass.states[entity];
        return (m?._entityId??m?.entityId)===entity&&m._entry?.entity_id===entity&&m._entry?.id===registry&&m._entry?.unique_id===id&&
         s?.attributes.id===id&&s.attributes.current===0&&s.attributes.last_triggered===null&&h.hass.user.id===actor&&h.hass.user.is_admin===true;
       },{entity:conditionSeed.entity,id:conditionSeed.id,registry:conditionSeed.registry,actor:data.owner});
       }catch(error){
        if(failureTelemetry&&stage==='journey-condition-original'){
         try{
          const helper=require('./direct_fixture_failure_receipt.cjs'),first=denied[0]??null,proof=!!proofReady(),
           wires=conditionReader.wires.size,replies=conditionReader.done;
          let snapshot=null;
          // Only after every prior transport term passes: at most one local
          // bounded read of the exact same native dialog/state predicates.
          // No HA call, grant, observer, new acceptance wait or success path.
          if(first===null&&proof&&wires===3&&replies===3)snapshot=await bounded(p.evaluate(({entity,id,registry,actor})=>{
           const h=document.querySelector('home-assistant'),m=h?.shadowRoot?.querySelector('ha-more-info-dialog'),s=h?.hass?.states?.[entity];
           return {host:!!h,modal:!!m,'modal-entity':(m?._entityId??m?.entityId)===entity,
            'entry-entity':m?._entry?.entity_id===entity,'entry-registry':m?._entry?.id===registry,'entry-unique':m?._entry?.unique_id===id,
            'state-id':s?.attributes?.id===id,'state-current':s?.attributes?.current===0,'state-last-triggered':s?.attributes?.last_triggered===null,
            actor:h?.hass?.user?.id===actor,admin:h?.hass?.user?.is_admin===true};
          },{entity:conditionSeed.entity,id:conditionSeed.id,registry:conditionSeed.registry,actor:data.owner}),1000).catch(()=>null);
          brainSubstep=helper.conditionOriginalSubstep({first,frameKind:conditionOriginalFirstFrameKind,httpReason:firstHTTP,proof,wires,replies,snapshot});
         }catch{brainSubstep='condition-original-probe-unavailable';}
        }
        throw error;
       }
       assert(conditionReader.done===3&&conditionReader.wires.size===3&&proofReady()&&await journeyConditionClick(true));
       assert.equal(c.pages().length,1);assert.deepEqual(await historyReceipt(),listHistory);
       stage='journey-condition-close';
       const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});await dismiss.waitFor();
       await operate(dismiss);await dialog.waitFor({state:'detached'});
       await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled,gesture);
       await appFrame.waitForFunction(()=>customElements.get('ps-zone-action')?.appOwnedOriginalHostFocusPending(window)===false);
       assert(await clicked()&&await physical(appFrame)&&proofReady());
       assert(await owner.evaluate(v=>v.requests.length===2&&v.requests.every(Boolean)&&v.host.hass.states[v.conditionRuleSample.entity_id]===v.conditionRuleSample&&
        v.url===location.href&&!history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
       assert.deepEqual(await historyReceipt(),listHistory);await releaseCondition();
       stage='journey-condition-back-zone';
       await backExact(rulesToZone,{hash:'#ps-native-rules',state:rulesState});await exactZoneB();await checkMiniB();await checkStable();
       assert.deepEqual(await historyReceipt(),{length:listHistory.length,hash:'#ps-native-zones',state:zoneState});
       assert.equal(await section.getByText(configured,{exact:true}).count(),0);
       assert.equal(await toRules.count(),1);assert(await toRules.isVisible());
       assert(conditionReader.done===3&&conditionReader.wires.size===3&&proofReady());
       assert.deepEqual([denied,writes,custom],[[],[],[]]);
       conditionTerminal=Object.freeze({width,configuredTriggerConditionAction:true,traceCount:0,currentActivityInferred:false,
        metadataReads:2,originalRegistryReads:1,nativeOriginal:true,returnedFocus:true,sameZone:true,sameOwner:true,back:true,noReplay:true});
      }finally{await releaseCondition();}
     }
    }
    assert.equal(journeyFrames.length,2);
    assert.equal(journeyMiniFrames.length,zoneBConditionOriginal?7:zoneBCrosslinks?6:1);
    assert(journeyMiniFrames.every(id=>!journeyFrames.includes(id)));
    assert(journeyR48Audit(journeyPlan,journeyRequests,zoneBCrosslinks||zoneBConditionOriginal?journeyMiniStages:['journey-select']));
    assert.equal(journeyAssets.size,[...journeyRequests.values()].reduce((a,b)=>a+b,0));
    for(const entry of journeyAssets.values()){
     await bounded(entry.delivery);const response=await entry.req.response();
     assert(response?.request()===entry.req&&response.status()===200&&response.frame()===appFrame&&entry.req.frame()===appFrame);
     const body=await response.body();assert.equal(body.length,entry.pin.bytes);
     assert.equal(require('node:crypto').createHash('sha256').update(body).digest('hex'),entry.pin.sha256);
    }
    assert(await owner.evaluate((v,count)=>{v.stop();return v.requests.length===count&&v.requests.every(Boolean);},journeyModalCount+Number(zoneBConditionOriginal)));
    if(zoneBOriginalRepeat){assert.equal(journeyOriginalReplies.length,2);assert.equal(new Set(journeyOriginalReplies).size,2);assert.equal(journeyOriginalReplies[1],readID);assert.equal(journeyRequests.get('module|'+journeyHelper),1);}
   }else{
   const summary=branch.locator(':scope > summary');
   await summary.waitFor();assert.equal(await summary.innerText(),'Habitus-Zonen');
   if(!await branch.evaluate(el=>el.open))await operate(summary);
   const zone=branch.locator('button[data-zone-anchor]:visible');
   await zone.waitFor();assert.equal(await zone.count(),1);assert(await branch.evaluate(el=>el.open));
   assert.equal(await zone.getAttribute('data-zone-anchor'),data.anchor);
   assert.match(await zone.innerText(),/Direct Fixture Zone/);await check();
   const selected=section.locator('details[open]').filter({hasText:'Direct Fixture Zone'});
   assert.equal(await selected.count(),0);
   if(currentMiniStock){stage=currentMiniStage;recordMiniSubstep('zone-click');}
   await operate(zone);
   if(!currentMiniStock)stage='stock-main-selection';
   if(currentMiniStock)recordMiniSubstep('selected-details');
   await selected.waitFor();assert.equal(await selected.count(),1);if(currentMiniStock)recordMiniSubstep('owner-check');await check();
   if(currentMiniStock){
    const verified=await miniBrain.verifySelectedMini({frame,row:{entity:data.anchor,name:'Direct Fixture Zone',state:'on'},
     selectedView:currentMiniView,color:'#66b0f3',present:1,substep:recordMiniSubstep});
    recordMiniSubstep('mini-asset-audit');await verifyCurrentMiniAssets('mini');assert(await miniRouteCurrent(currentMiniStage,appFrame));
    singletonMiniCanvasId=verified.id;assert(Number.isSafeInteger(singletonMiniCanvasId)&&singletonMiniCanvasId>0);
    stage='stock-main-selection';await check();
   }
   // The selected zone title and reported measurements occupy distinct owned spans.
   const checkSummary=async(expected='off')=>{
    assert(['off','on'].includes(expected));
    const title=selected.locator(':scope > summary > [data-ps-stock-zone-title="true"]');
    const coverage=selected.locator(':scope > summary > [data-ps-stock-zone-summary="true"]');
    assert.equal(await title.count(),1);assert.equal(await title.innerText(),'Direct Fixture Zone · Anwesend');
    assert.equal(await coverage.count(),1);assert(await coverage.isVisible());
    assert.equal(await coverage.getAttribute('aria-label'),'Aktuell gemeldete Werte');
    const values=coverage.locator(':scope > span');assert.equal(await coverage.locator(':scope > *').count(),2);
    assert.equal(await values.count(),2);assert(await values.nth(0).isVisible()&&await values.nth(1).isVisible());
    assert.deepEqual(await values.allTextContents(),
     ['Temperatur: 18.75 °C','Lesbare Lichter: '+(expected==='on'?'Ein gemeldet':'Aus gemeldet')]);
   };
   await checkSummary();
   if(hueScene||hueDevice){
    const admitted=selected.locator('li > details').filter({hasText:hueTarget});
    assert.equal(await admitted.count(),1);assert.equal(await admitted.locator(':scope > code').textContent(),hueTarget);
    assert.equal(await selected.locator('li > details').filter({hasText:huePeer}).count(),0);
    assert(await owner.evaluate((v,{target,peer})=>v.host.hass.states[target]?.state==='off'&&v.host.hass.states[peer]?.state==='off',{target:hueTarget,peer:huePeer}));
   }
   // The activation journey does not open unrelated device/history cards.
   // Their existing dedicated positive coverage remains unchanged.
   for(const [name,id,state] of hueScene||hueDevice||afterrunMode||dailyMedia?[]:[['Direct Fixture Light',data.light,'Aus'],['Direct Fixture Temperature',data.temperature,'18.75 °C']].filter(([,id])=>!roleRevocation||id===data.light)){
    const row=selected.locator('li > details').filter({hasText:id});
    const label=row.locator(':scope > summary');
    assert.equal(await label.innerText(),name);
    if(singletonTemperatureHistoryMode&&id===data.light)recordMiniSubstep('selection-light-open');
    if(singletonTemperatureHistoryMode&&id===data.temperature){
     recordMiniSubstep('selection-temperature-open');assert(!temperatureHistoryGesture&&!temperatureHistoryReceipt&&!await row.evaluate(el=>el.open));
     temperatureHistoryGesture=await label.evaluateHandle(currentTemperatureCardWitness,{anchor:data.anchor,entity:id});
     try{
      await operate(label);recordMiniSubstep('selection-temperature-invite');
      const invitation=row.getByRole('button',{name:'Verlauf (2 h)',exact:true});await invitation.waitFor({state:'visible'});assert.equal(await invitation.count(),1);assert(await invitation.isEnabled());
      recordMiniSubstep('selection-temperature-audit');const receipt=temperatureHistoryReceipt;
      assert(receipt&&receipt.frame===appFrame&&receipt.delivery&&await bounded(receipt.finished));await receipt.delivery;
      const response=await receipt.req.response();assert(response?.request()===receipt.req&&response.frame()===appFrame&&receipt.req.frame()===appFrame);
      assert(currentTemperatureHistoryBody(receipt.pin,await response.body(),response.status())&&await temperatureHistoryCurrent(appFrame));
      assert(!writes.length&&!custom.length); // The Recorder invitation was never clicked.
     }finally{const witness=temperatureHistoryGesture;temperatureHistoryGesture=null;try{await witness.evaluate(g=>g.stop());}finally{await witness.dispose();}}
    }else if(!await row.evaluate(el=>el.open))await operate(label);
    const reading=row.locator(':scope > p:not([role])');await reading.waitFor();
    assert.equal(await reading.innerText(),'Aktuell gemeldet: '+state);
    assert.equal(await row.locator(':scope > code').textContent(),id);
   }
   await check();await checkSummary();
   recordMiniSubstep(null); // temperature-selection evidence belongs to the previous stage
   if(roleRevocation){
    const row=selected.locator('li > details').filter({hasText:data.light});
    const original=row.getByRole('button',{name:'Original in Home Assistant öffnen: Direct Fixture Light',exact:true});
    await original.waitFor({state:'visible'});assert.equal(await original.count(),1);assert(await original.isEnabled()&&proofReady()&&proofNumber===1);
    assert(await owner.evaluate((v,id)=>{
     v.sample=v.host.hass.states[id];v.url=location.href;
     return v.sample.state==='off'&&!v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&
      v.host.hass.user.is_owner===false&&v.host.hass.user.is_admin===true;
    },data.light));
    const prior=await original.elementHandle();
    gesture=await original.evaluateHandle((el,{anchor,id})=>{
     const row=el.closest('details'),parent=el.parentNode,zone=row?.parentElement.closest('details'),doc=el.ownerDocument;
     const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentNode===parent&&el.closest('details')===row&&row.open&&
      !!zone&&zone.open&&zone.contains(row)&&row.querySelector(':scope > code')?.textContent===id&&
      el.getClientRects().length>0&&location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor&&history.state.psNativeZone.room===null;
     const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',observe,true)};
     function observe(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();}
     el.addEventListener('click',observe,true);return g;
    },{anchor:data.anchor,id:data.light});
    try{
     stage=rolePhase;proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(original);
     assert(await gesture.evaluate(g=>g.hits===1&&g.valid===true));
     const neutral=frame.getByText('Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.',{exact:true});
     await neutral.waitFor({state:'visible'});await bounded(roleOffDone,6000);await bounded(queue);
     assert(roleCore&&roleRefusal&&roleOffIds.size===4&&roleOffAcks.size===4&&offs.size===4&&proofNumber===2&&!actorConfirmed);
     assert(postRequest&&postFulfilled&&postResponse&&postDone&&posted===2&&attested&&!actorRequests.size);
     assert.equal(await frame.getByRole('button',{name:'Bestehende HA-Sitzung erneut prüfen',exact:true}).count(),1);
     assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
     assert.equal(await frame.locator('[data-ps-stock-selected-mini="true"],.ps-stock-brain-renderer,.ps-direct-media-controls').count(),0);
     assert.equal(await frame.getByRole('button',{name:'Original in Home Assistant öffnen: Direct Fixture Light',exact:true}).count(),0);
     assert(await prior.evaluate(el=>!el.isConnected));
     assert(await owner.evaluate((v,id)=>v.requests.length===0&&v.host.hass.states[v.sample.entity_id]===v.sample&&v.sample.state==='off'&&
      !history.state?.dialog&&!history.state?.dialogData&&v.host.hass.user.id===id,data.owner));
     assert.equal(await p.locator('ha-more-info-dialog ha-adaptive-dialog[open]').count(),0);
     assert.equal(c.pages().length,1);assert(await roleCleanupCurrent());
     assert.deepEqual([denied,writes,custom],[[],[],[]]);assert(!helper&&!readID&&!serviceID&&!contextID);
     // A retained old button cannot revive the spent owner even if code
     // invokes an untrusted click. No actual user retry or new grant.
     await prior.evaluate(el=>el.click());await bounded(queue);
     await appFrame.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
     assert.equal(posted,2);assert.equal(traffic.frame['auth/current_user'],2);assert.equal(roleOffIds.size,4);
     assert.deepEqual([denied,writes,custom],[[],[],[]]);
     roleTerminal=Object.freeze({width,oneExistingActor:true,nonOwner:true,roleDemotions:1,
      realCoreRefusal:true,oldOwnedOffs:4,oldOwnedOffAcks:4,neutral:true,dialogCount:0,
      staleClickDenied:true,deviceCommands:0,registryWrites:0,secondLogin:false});
    }finally{
     if(gesture){try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}}
     await prior.dispose();await owner.evaluate(v=>v.stop());
    }
   }
   if(hueDevice){
    const row=selected.locator('li > details').filter({hasText:hueTarget}),summary=row.locator(':scope > summary');
    assert.equal(await row.count(),1);assert.equal(await row.locator(':scope > code').textContent(),hueTarget);
    assert.equal(await selected.locator('li > details').filter({hasText:huePeer}).count(),0);
    if(!await row.evaluate(el=>el.open))await operate(summary);
    const original=row.getByRole('button',{name:/^Original in Home Assistant öffnen: /});
    await original.waitFor({state:'visible'});assert.equal(await original.count(),1);assert(await original.isEnabled()&&proofReady()&&proofNumber===1);
    const beforeHistory=await appFrame.evaluate(()=>[location.hash,history.state?.psNativeZone]);
    assert.deepEqual(beforeHistory,['#ps-native-zones',{anchor:data.anchor,room:null}]);
    assert(await owner.evaluate((v,{target,peer,device})=>{
     const h=v.host.hass;v.sample=h.states[target];v.peerSample=h.states[peer];v.url=location.href;
     return v.sample.state==='off'&&v.peerSample.state==='off'&&h.entities[target]?.device_id===device&&
      h.entities[peer]?.device_id!==device&&!v.requests.length&&!history.state?.dialog&&!history.state?.dialogData;
    },{target:hueTarget,peer:huePeer,device:data.device_hue[hueTarget].device}));
    gesture=await original.evaluateHandle((el,{anchor,id})=>{
     const card=el.closest('details'),parent=el.parentNode,zone=card?.parentElement.closest('details'),doc=el.ownerDocument;
     const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentNode===parent&&el.closest('details')===card&&card.open&&
      !!zone&&zone.open&&zone.contains(card)&&card.querySelector(':scope > code')?.textContent===id&&el.getClientRects().length>0&&
      location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor&&history.state.psNativeZone.room===null;
     const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',observe,true)};
     function observe(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();}
     el.addEventListener('click',observe,true);return g;
    },{anchor:data.anchor,id:hueTarget});
    const originalCaption=await original.getAttribute('aria-label');
    assert(typeof originalCaption==='string'&&originalCaption.startsWith('Original in Home Assistant öffnen: '));
    let oldElement=null,oldOriginal=await original.elementHandle();
    const oldOriginalFrame=appFrame;
    const retireDeviceOriginal=async(strict=false)=>{
     const g=gesture,el=oldOriginal;
     if(!g&&!el){assert(!strict);return;}
     // Take the old handles out of outer cleanup before any await. The
     // parent iframe ElementHandle (oldElement) is a separate witness.
     gesture=null;oldOriginal=null;
     const dispose=async handle=>{
      if(!handle)return;
      try{await handle.dispose();}catch(error){if(strict||!oldOriginalFrame?.isDetached())throw error;}
     };
     try{
      if(strict){
       assert(g&&el&&oldOriginalFrame&&oldOriginalFrame===firstDeviceFrame&&!oldOriginalFrame.isDetached()&&await physical(oldOriginalFrame));
       assert(await el.ownerFrame()===oldOriginalFrame);
       assert(await g.evaluate((g,el)=>g.el===el&&g.hits===1&&g.valid===true&&g.current(),el));
      }
      if(g&&oldOriginalFrame&&!oldOriginalFrame.isDetached()){
       try{await g.evaluate(g=>g.stop());}catch(error){if(strict||!oldOriginalFrame.isDetached())throw error;}
      }else if(strict)throw Error('Old Original frame retired before trusted native Device selection');
     }finally{try{await dispose(g);}finally{await dispose(el);}}
    };
    try{
     stage='stock-main-hue-device-original';proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(original);assert(await clicked());
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
     await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     const seed=data.device_hue[hueTarget];
     await p.waitForFunction(({target,registry,device,uid,actor})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog');
      return (m?._entityId??m?.entityId)===target&&m._entry?.entity_id===target&&m._entry?.id===registry&&
       m._entry?.unique_id===uid&&m._entry?.device_id===device&&h.hass.user.id===actor&&h.hass.user.is_admin===true;
     },{target:hueTarget,registry:seed.registry,device:seed.device,uid:seed.uid,actor:data.owner});
     assert(helper&&readID&&entry&&proofReady()&&!serviceID&&!contextID);
     assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]));
     // This is the actual stock HA more-info menu, not a PilotSuite
     // imitation or programmatic navigate call.
     const menuButton=modal.locator('ha-dropdown[slot="headerActionItems"] > ha-icon-button[slot="trigger"]');
     await menuButton.waitFor({state:'visible'});assert.equal(await menuButton.count(),1);await operate(menuButton);
     const deviceItem=modal.locator('ha-dropdown-item[value="device"]');
     await deviceItem.waitFor({state:'visible'});assert.equal(await deviceItem.count(),1);
     deviceMenu=await deviceItem.evaluateHandle((el,{target,device,actor})=>{
      const doc=el.ownerDocument,root=doc.querySelector('home-assistant'),m=root.shadowRoot.querySelector('ha-more-info-dialog'),parent=el.parentNode;
      const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentNode===parent&&el.getAttribute('value')==='device'&&
       el.getRootNode()?.host===m&&m.shadowRoot.querySelector('ha-adaptive-dialog[open]')&&
       (m._entityId??m.entityId)===target&&m._entry?.device_id===device&&root.hass.entities[target]?.device_id===device&&
       root.hass.user.id===actor&&root.hass.user.is_admin===true;
      const g={hits:0,valid:false,stop:()=>el.removeEventListener('click',observe,true)};
      function observe(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&current();}
      el.addEventListener('click',observe,true);return g;
     },{target:hueTarget,device:seed.device,actor:data.owner});
     firstDeviceFrame=appFrame;oldElement=await firstDeviceFrame.frameElement();deviceOldRoot=currentMiniRootReceipt;
     const oldSubs=new Set([...sent].filter(([,key])=>watches.includes(key)).map(([id])=>id));
     deviceLedger=deviceContract.makeNativeDeviceLedger(data.device_hue,data.area,data.anchor,data.light,data.temperature,oldSubs);
     await bounded(queue);assert.deepEqual([denied,writes,custom],[[],[],[]]);
     await retireDeviceOriginal(true);assert(gesture===null&&oldOriginal===null);
     stage='stock-main-hue-device-page';devicePhase='outside';
     await operate(deviceItem);assert(await deviceMenuClicked());
     await p.waitForURL(origin+nativeDevicePath);assert(await deviceOutsideCurrent());
     const nativePage=p.locator('ha-config-device-page');await nativePage.waitFor({state:'visible'});assert.equal(await nativePage.count(),1);
     await bounded(deviceOutsideDone,12000);await bounded(queue);assert(deviceLedger.outsideReady());
     // The actual stock device-page and its native entity cards must be
     // bound to this real DeviceRegistry identity; no peer device or
     // unrelated selected entity may substitute for it.
     const visible=await p.waitForFunction(({target,peer,device,uid,actor})=>{
      const find=(root,tag)=>{if(!root)return null;const hit=root.querySelector(tag);if(hit)return hit;for(const e of root.querySelectorAll('*')){if(e.shadowRoot){const x=find(e.shadowRoot,tag);if(x)return x;}}return null;};
      const root=document.querySelector('home-assistant'),page=find(root?.shadowRoot,'ha-config-device-page');
      const info=page?.shadowRoot?.querySelector('ha-device-info-card'),cards=page?.shadowRoot?.querySelectorAll('ha-device-entities-card');
      const entities=cards&&[...cards].flatMap(c=>c.entities??[]);
      return page?.isConnected&&page.deviceId===device&&info?.device?.id===device&&
       root.hass.user.id===actor&&root.hass.user.is_admin===true&&
       entities?.length===1&&entities[0].entity_id===target&&entities[0].unique_id===uid&&entities[0].device_id===device&&
       !entities.some(e=>e.entity_id===peer)&&root.hass.states[target]?.state==='off'&&root.hass.states[peer]?.state==='off';
     },{target:hueTarget,peer:huePeer,device:seed.device,uid:seed.uid,actor:data.owner},{timeout:10000});await visible.dispose();
     await dialog.waitFor({state:'detached'});
     devicePageProved=true;
     assert(await owner.evaluate((v,prior)=>v.frame===prior&&!prior.isConnected&&v.doc===document,oldElement));
     assert(firstDeviceFrame.isDetached()&&deviceLedger.oldOffs.size===4);
     assert.deepEqual([denied,writes,custom],[[],[],[]]);
     // The actual child execution context is gone. Never evaluate an
     // old-frame button or gesture after this observed physical detach.
     assert(gesture===null&&oldOriginal===null);
     await owner.evaluate(v=>{v.previousFrame=v.frame;v.frame=v.panel=null;});
     sent.clear();acked.clear();currentMiniRootReceipt=null;appFrame=null;proofNumber++;postRequest=appActor=null;
     attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     stage=deviceReturnStage;devicePhase='returning';
     // Actual browser Back only. Do NOT reselect the zone, inject history,
     // force a hash or claim a restored camera from an unrelated overview.
     await p.goBack();await p.waitForURL(origin+'/'+slug);
     const returned=p.locator('ha-panel-app');await returned.waitFor();assert.equal(await returned.count(),1);
     const returnedFrame=returned.locator('iframe[title="Fixture PilotSuite App"]');
     await returnedFrame.waitFor({state:'attached'});assert.equal(await returnedFrame.count(),1);assert.equal(await returned.locator('iframe').count(),1);
     // The existing FrameLocator re-resolves the current DOM on each
     // operation; do not retain the old Frame or select a first match.
     await frame.locator('body.ps-workspace-ready').waitFor();
     assert(appFrame&&appFrame!==firstDeviceFrame&&!appFrame.isDetached()&&firstDeviceFrame.isDetached()&&await physical(appFrame));
     const freshSelected=frame.locator('#ps-native-workspace section.panel.ps-stock-inventory details[open]').filter({hasText:'Direct Fixture Zone'});
     await freshSelected.waitFor({state:'visible'});assert.equal(await freshSelected.count(),1);
     assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeZone]),beforeHistory,
      'Native Device Back must restore original selected zone without manual selection');
     const refreshed=await miniBrain.verifySelectedMini({frame,row:{entity:data.anchor,name:'Direct Fixture Zone',state:'on'},
      selectedView:currentMiniView,color:'#66b0f3',present:1});
     deviceReturnCanvasId=refreshed.id;assert(Number.isSafeInteger(deviceReturnCanvasId)&&deviceReturnCanvasId>0);
     await verifyCurrentMiniAssets(deviceReturnMini);
     assert(await miniRouteCurrent(deviceReturnStage,appFrame)&&proofReady()&&deviceReturnBasis());
     assert.equal(await freshSelected.locator('li > details').filter({hasText:hueTarget}).count(),1);
     assert.equal(await freshSelected.locator('li > details').filter({hasText:huePeer}).count(),0);
     assert(await owner.evaluate(v=>v.previousFrame&&!v.previousFrame.isConnected&&v.frame?.isConnected&&v.frame!==v.previousFrame&&
      v.panel.shadowRoot.querySelector('iframe')===v.frame&&v.host.hass.states[v.sample.entity_id]===v.sample&&
      v.host.hass.states[v.peerSample.entity_id]===v.peerSample&&v.requests.length===1&&v.requests[0]&&v.url===location.href&&!history.state?.dialog&&!history.state?.dialogData));
     // Cross-document focus is a separate observed product requirement.
     // The existing exact FrameLocator performs a bounded strict re-resolve
     // on the fresh document; never open a card, focus a node or reselect.
     assert(gesture===null&&oldOriginal===null&&firstDeviceFrame.isDetached());
     assert(await currentOwner()&&c.pages().length===1);
     const freshCard=freshSelected.locator('li > details').filter({hasText:hueTarget});
     assert.equal(await freshCard.count(),1);assert.equal(await freshCard.locator(':scope > code').textContent(),hueTarget);
     const freshOriginal=freshCard.getByRole('button',{name:originalCaption,exact:true});
     await freshOriginal.waitForFunction((el,{anchor,id,label})=>{
      const doc=el.ownerDocument,win=doc.defaultView,card=el.closest('details'),zone=card?.parentElement?.closest('details');
      return el.isConnected&&doc.activeElement===el&&!el.disabled&&el.getAttribute('aria-label')===label&&
       !!card&&card.open&&card.querySelector(':scope > code')?.textContent===id&&!!zone&&zone.open&&zone.contains(card)&&
       el.getClientRects().length>0&&win.location.hash==='#ps-native-zones'&&win.history.state?.psNativeZone?.anchor===anchor&&win.history.state.psNativeZone.room===null;
     },{anchor:data.anchor,id:hueTarget,label:originalCaption},{timeout:1500});
     assert.equal(await freshOriginal.count(),1);
     assert(await physical(appFrame)&&proofReady()&&await owner.evaluate(v=>v.panel.shadowRoot.activeElement===v.frame));
     devicePhase='returned';await bounded(deviceOffDone,9000);await bounded(queue);
     assert(deviceLedger.complete()&&deviceLedger.contextOffs.size===2);
     assert.deepEqual([denied,writes,custom],[[],[],[]]);
     deviceTerminal=Object.freeze({width,entityOriginal:true,nativeDeviceMenu:true,exactPhysicalDevice:true,foreignPeerAbsent:true,
      sameOwner:true,oldAppRetired:true,oldAppOffs:4,nativeContextOffs:2,freshApp:true,sameSelectedZone:true,
      returnedMini:true,returnedFocus:true,manualReselection:false,configurationWrites:0,deviceCommands:0,physicalEffectClaimed:false});
    }finally{
     await retireDeviceOriginal(false);
     if(deviceMenu){try{await deviceMenu.evaluate(g=>g.stop());}finally{await deviceMenu.dispose();deviceMenu=null;}}
     await oldElement?.dispose();await owner.evaluate(v=>v.stop());
    }
   }
   if(m5){
    const {ids}=m5;
    const panel=frame.locator('.ps-stock-brain-renderer > .brain-panel[data-brain-layout="primary"]');
    const detail=frame.getByRole('region',{name:'Direkt zugeordnete Entität',exact:true});
    const proof=frame.getByRole('region',{name:'Direkt gelesene Regelspur',exact:true});
    const assertOwner=async()=>{
     assert(!closing&&!denied.length&&sent.size===7&&acked.size===7&&proofReady()&&await physical(appFrame));
     assert(await shell.evaluate((el,prior)=>el===prior&&el.isConnected&&el.ownerDocument===document,held));
     assert.equal(await panel.count(),1);assert(await panel.isVisible());
     if(!currentMiniStock)assert.equal(await frame.locator('#ps-cockpit:visible,.ps-room-tile:visible,[data-pilot-app-shell],.brain-anatomy-underlay,.brain-figure[data-anatomy-anchored],.brain-figure[data-anatomy-fully-bound]').count(),0);
     else{
      assert.equal(await frame.locator('#ps-cockpit:visible,.ps-room-tile:visible,[data-pilot-app-shell],[data-ps-stock-selected-mini="true"]').count(),0);
      const level=await panel.getAttribute('data-brain-level');
      assert(['zone','rule'].includes(level));
      assert.equal(await frame.locator('canvas.brain-anatomy-underlay').count(),level==='zone'?1:0);
     }
     assert(await panel.evaluate((el,a)=>location.hash==='#ps-native-brain'&&history.state?.psNativeSensor?.anchor===a,data.anchor));
     assert(await owner.evaluate(v=>!v.requests.length&&!history.state?.dialog&&!history.state?.dialogData));
    };
    async function deliberate(target,phase,ticket=null){
     await target.waitFor();assert.equal(await target.count(),1);await assertOwner();
     gesture=await target.evaluateHandle((el,{anchor,rule,trace,telemetry,ticket,clientDiagnostics,actor,slug})=>{
      const slot=el.parentElement,region=el.closest('section');
      const current=()=>el.isConnected&&el.ownerDocument===document&&el.parentElement===slot&&slot.closest('section')===region&&
       !region.hidden&&el.getClientRects().length>0&&location.hash==='#ps-native-brain'&&history.state?.psNativeSensor?.anchor===anchor&&
       (trace?region.getAttribute('aria-label')==='Direkt gelesene Regelspur'&&region.querySelector('h3')?.textContent==='Direct Effect':
        region.matches('section.ps-stock-brain-info')&&[...slot.querySelectorAll('p')].some(p=>p.textContent===rule));
      // This inert synthetic-run observer owns no product state or transport.
      // Report bounded, finite local transitions at their read moment. Do not
      // ask WebKit to deliver a delayed Promise (the prior 4 s sample timed out)
      // and never use this witness as the positive visible-note predicate.
      let traceObserver=null,noteSeen=false,armed=false,stopped=false,last=null,count=0,terminal=false;
      const marker='[data-brain-current-stock-effect][role="status"]';
      const isTrace=trace&&telemetry&&typeof ticket==='string'&&/^[a-f0-9]{32}$/.test(ticket);
      const emit=label=>{
       if(!isTrace||!armed||stopped||terminal||label===last)return;
       if(count===8){label='m5-trace-observer-overflow';terminal=true;}
       if(['m5-trace-observer-setup-failed','m5-trace-observer-capture-failed'].includes(label))terminal=true;
       last=label;count++;
       // Private transient test event only. Node accepts only the correlated
       // finite label from the active fixture; no raw DOM/state/ID is emitted.
       try{console.log('PSQA_M5_OBSERVER_V3:'+ticket+':'+count+':'+label);}catch{/* diagnostic unavailable, not a product failure */}
      };
      // Only the already-owned selected gesture gets these passive local
      // witnesses, and only under the existing failure telemetry switch.
      // No stock send/resolve/delete, no module import or raw output.
      const phaseEnabled=isTrace&&clientDiagnostics===true;
      let phaseStart=null,resourceObserver=null,clientStop=null,clientStarted=false,buttonPhase=null,parentBasis=null;
      const phaseEmit=label=>{
       if(!phaseEnabled||!armed||stopped||g.hits!==1||!g.valid)return;
       try{console.log('PSQA_M5_PHASE_V1:'+ticket+':'+label);}catch{/* diagnostic only */}
      };
      if(phaseEnabled){
       try{
        const parent=window.parent,doc=parent.document,host=doc.querySelector('home-assistant'),conn=host.hass.connection;
        const frame=window.frameElement,panel=frame.getRootNode().host;
        parentBasis={parent,doc,host,conn,socket:conn.socket,commands:conn.commands,frame,panel};
       }catch{/* no usable parent witness */}
       try{
        const expected=new URL('assets/stock-brain-trace-projection.js',location.href).href;
        resourceObserver=new PerformanceObserver(entries=>{
         if(!resourceObserver||!armed||stopped||!exactParent())return;
         try{
          for(const entry of entries.getEntries()){
           if(entry.entryType!=='resource'||entry.name!==expected||typeof phaseStart!=='number'||
            !Number.isFinite(entry.startTime)||entry.startTime<phaseStart||!Number.isFinite(entry.responseEnd)||entry.responseEnd<entry.startTime)continue;
           resourceObserver.disconnect();resourceObserver=null;phaseEmit('resource-observed');break;
          }
         }catch{try{resourceObserver?.disconnect();}catch{}resourceObserver=null;phaseEmit('resource-unavailable');}
        });
        resourceObserver.observe({type:'resource',buffered:false});
       }catch{try{resourceObserver?.disconnect();}catch{}resourceObserver=null;}
      }
      const exactParent=()=>{
       try{
        const b=parentBasis,h=b.host.hass,d=h?.panels?.[slug];
        return window.parent===b.parent&&b.parent.document===b.doc&&b.doc.querySelector('home-assistant')===b.host&&b.host.isConnected&&
         h.user?.id===actor&&h.user.is_admin===true&&h.connection===b.conn&&b.conn.connected===true&&
         d?.component_name==='app'&&d.url_path===slug&&d.config?.addon===slug&&d.require_admin===true&&
         b.conn.socket===b.socket&&b.socket.readyState===1&&b.conn.commands===b.commands&&b.commands instanceof b.parent.Map&&
         window.frameElement===b.frame&&b.frame.isConnected&&b.frame.ownerDocument===b.doc&&b.frame.contentWindow===window&&
         b.frame.getRootNode().host===b.panel&&b.panel.isConnected===true&&b.panel.localName==='ha-panel-app'&&b.panel.panel?.url_path===slug&&b.panel.shadowRoot.querySelector('iframe')===b.frame&&
         b.parent.location.pathname==='/'+slug&&current();
       }catch{return false;}
      };
      function attachClientTrace(probe){
       if(!phaseEnabled||!armed||stopped||g.hits!==1||!g.valid||clientStarted||!probe||Object.keys(probe).length!==2||probe.ticket!==ticket||
        !Number.isSafeInteger(probe.id)||probe.id<=0||!exactParent())return;
       clientStarted=true;
       const b=parentBasis,id=probe.id,entry=b.commands.get(id);
       if(!entry||Reflect.ownKeys(entry).length!==2||typeof Object.getOwnPropertyDescriptor(entry,'resolve')?.value!=='function'||
        typeof Object.getOwnPropertyDescriptor(entry,'reject')?.value!=='function'){phaseEmit('client-unavailable');return;}
       let stoppedClient=false;
       const stop=()=>{if(stoppedClient)return;stoppedClient=true;try{b.socket.removeEventListener('message',onMessage);}catch{}try{b.socket.removeEventListener('close',onClose);}catch{}clientStop=null;};
       const onClose=event=>{
        if(stoppedClient||stopped||event?.isTrusted!==true||event.currentTarget!==b.socket||![2,3].includes(b.socket.readyState))return;
        stop();phaseEmit('client-retired');
       };
       function onMessage(event){
        if(stoppedClient||stopped)return;
        if(g.hits!==1||!g.valid||!exactParent()){stop();phaseEmit('client-retired');return;}
        if(event.isTrusted!==true||event.currentTarget!==b.socket||typeof event.data!=='string'||event.data.length>256000)return;
        let rows;try{const raw=JSON.parse(event.data);rows=Array.isArray(raw)?raw:[raw];}catch{return;}
        if(rows.length>16)return;
        const matches=rows.filter(row=>row&&row.id===id);
        if(!matches.length)return;
        const row=matches[0];
        if(matches.length!==1||!row||Object.keys(row).sort().join(',')!=='id,result,success,type'||row.type!=='result'||row.success!==true){
         stop();phaseEmit('client-unavailable');return;
        }
        // The pinned stock websocket listener was registered first; the
        // result resolves/deletes a non-subscription command synchronously.
        // Removal on the same captured Map proves only stock reply handling.
        const outcome=!exactParent()?'client-retired':!b.commands.has(id)?'client-consumed':
         b.commands.get(id)===entry?'client-present':'client-unavailable';
        stop();phaseEmit(outcome);
       }
       try{b.socket.addEventListener('message',onMessage);b.socket.addEventListener('close',onClose);clientStop=stop;phaseEmit('client-armed');}
       catch{stop();phaseEmit('client-unavailable');}
      }
      const track=records=>{
       for(const record of records)for(const item of [...record.addedNodes,...record.removedNodes])
        if(item.nodeType===1&&(item.matches(marker)||item.querySelector(marker)))noteSeen=true;
      };
      const sample=()=>{
       const present=current(),notes=region.querySelectorAll(marker),status=region.querySelector('p[role="status"]:not([data-brain-current-stock-effect])')?.textContent;
       if(notes.length)noteSeen=true;
       // Exact retained-note precedence is unchanged. This means observed,
       // not necessarily still true when the original five-second wait ends.
       const label=noteSeen&&!notes.length?'effect-retired':!present?'surface-retired':notes.length?'effect-present':
        status?.startsWith('Historische Regelspur: erreichte Schritte, keine bestätigte Gerätewirkung.')===true?'historical-only':
        ['Regelspur nicht bestätigt.','Regelspur nicht mehr aktuell.','Regelspurliste nicht mehr aktuell.'].includes(status)?'unconfirmed':
        status==='Regelspur wird gelesen …'?'pending':'other';
       emit('m5-trace-observer-'+label);
       if(phaseEnabled&&present&&exactParent()&&status==='Regelspur wird gelesen …'&&typeof el.disabled==='boolean'){
        const next=el.disabled?'button-disabled':'button-enabled';if(next!==buttonPhase){buttonPhase=next;phaseEmit(next);}
       }
      };
      const observe=records=>{
       if(!armed||stopped||terminal)return;
       try{track(records);sample();}catch{emit('m5-trace-observer-capture-failed');}
      };
      if(isTrace){
       try{traceObserver=new MutationObserver(observe);traceObserver.observe(region,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:phaseEnabled?['hidden','role','aria-label','data-brain-current-stock-effect','disabled']:['hidden','role','aria-label','data-brain-current-stock-effect']});}
       catch{traceObserver?.disconnect();traceObserver=null;}
      }
      const g={current,hits:0,valid:false,attachClientTrace,stop:()=>{
       stopped=true;traceObserver?.disconnect();try{resourceObserver?.disconnect();}catch{}resourceObserver=null;
       clientStop?.();el.removeEventListener('click',capture,true);
      }};
      function capture(e){
       g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();
       if(!isTrace||g.hits!==1||!g.valid)return;
       armed=true;
       if(phaseEnabled){
        try{phaseStart=performance.now();}catch{}
        if(!resourceObserver||!Number.isFinite(phaseStart)){try{resourceObserver?.disconnect();}catch{}resourceObserver=null;phaseEmit('resource-unavailable');}
       }
       if(!traceObserver){emit('m5-trace-observer-setup-failed');return;}
       // Discard any pre-click observer records. Only the exact trusted
       // trace gesture and later current-region changes may report.
       try{
        traceObserver.takeRecords();
        // This capture-only receipt is deliberately not a post-click DOM
        // observation. A later relevant mutation must provide any status.
        emit('m5-trace-observer-capture-only');
       }catch{emit('m5-trace-observer-capture-failed');}
      }
      el.addEventListener('click',capture,true);return g;
     },{anchor:data.anchor,rule:ids.rule,trace:phase==='m5-trace',telemetry:failureTelemetry,ticket,clientDiagnostics:failureTelemetry&&phase==='m5-trace',actor:data.owner,slug});
     stage=phase;proofNumber++;postRequest=appActor=null;
     attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(target);
    }
    const release=async()=>{
     if(gesture){try{assert(await gesture.evaluate(g=>{g.stop();return g.hits===1&&g.valid;}));}
      finally{await gesture.dispose();gesture=null;}}
    };
    let map,traceButton;
    try{
     stage='m5-zone';
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     const link=sidebar.locator('#ps-main-navigation > a[href="#ps-native-brain"]');
     await link.waitFor();await operate(link);
     await panel.getByRole('heading',{name:'Zonenkarte: Direct Fixture Zone',exact:true}).waitFor();
     if(currentMiniStock){
      const canvas=panel.locator('.brain-figure > canvas.brain-anatomy-underlay');await canvas.waitFor({state:'visible'});
      const verified=await miniBrain.actualCurrentFrame(canvas,currentMiniView);
      miniBrain.exactSelectedBounds(currentMiniView,verified);assert.equal(verified.draws.length,1);miniBrain.exactTint(verified.draws[0],'#66b0f3',1);
      assert.deepEqual([verified.draws[0].presentRead,verified.draws[0].proof,verified.draws[0].proofRead],[1,0,0]);
      assert.notEqual(verified.id,singletonMiniCanvasId);await verifyCurrentMiniAssets('full-overview');await verifyCurrentMiniAssets('full-zone');
     }
     await assertOwner();assert.equal(await panel.getAttribute('data-brain-level'),'zone');
     const row=panel.locator('[data-brain-inventory-entity="'+ids.rule+'"]');
     await operate(row.locator(':scope > button'));
     await detail.getByRole('heading',{name:'Direct Effect',exact:true}).waitFor();
     assert.equal(await detail.getByText(ids.rule,{exact:true}).count(),1);
     const graph=detail.getByRole('button',{name:'Konfigurierten Regelpfad öffnen',exact:true});
     await graph.waitFor();await assertOwner();
     assert.equal(await frame.locator('.brain-current-effect-path,[data-brain-current-stock-effect]').count(),0);
     assert(await owner.evaluate((v,k)=>{
      const s=v.host.hass.states;
      return s[k.motion]?.state==='off'&&s[k.rule]?.attributes.current===0&&s[k.timer]?.state==='idle'&&s[k.output]?.state==='off';
     },ids));
     // Private pipe only. No App command triggers an automation or modifies a device.
     stage='m5-trigger';core.send({operation:'effect-trigger'});m5.bind(await core.receive(5000));
     const seed=m5.seed;
     const observed=await p.waitForFunction(({ids:k,seed:s})=>{
      const rows=document.querySelector('home-assistant').hass.states;
      return rows[k.motion].state==='on'&&rows[k.motion].context.id===s.parent&&rows[k.timer].state==='active'&&
       rows[k.output].state==='on'&&rows[k.rule].attributes.current===0&&
       [k.rule,k.output,k.timer].every(id=>rows[id].context.id===s.context&&rows[id].context.parent_id===s.parent);
     },{ids,seed},{timeout:5000});
     await observed.dispose();await deliberate(graph,'m5-rule');
     const pick=proof.getByRole('button',{name:/^Regelspur vom /});
     await pick.waitFor({timeout:6000});assert.equal(await pick.count(),1);await release();
     assert.equal(m5.done,2);await assertOwner();map=await panel.elementHandle();traceButton=await pick.elementHandle();
     const view=async(mode,other=null)=>{
      const h=await appFrame.waitForFunction(effectFrame,{panel:map,button:traceButton,ids,seed,anchor:data.anchor,mode,other,until:m5.until},{timeout:3000});
      await h.dispose();await assertOwner();
     };
     assert(m5.domain!=='switch'||Date.parse(seed.end)<m5.until);
     await view('configured');
     const traceFrame=appFrame,traceTicket=failureTelemetry?require('node:crypto').randomBytes(16).toString('hex'):null;
     const traceHelper=failureTelemetry?require('./direct_fixture_failure_receipt.cjs'):null;
     const traceLedger=traceHelper?.m5ObserverLedger(traceTicket),phaseLedger=traceHelper?.m5BrowserPhaseLedger(traceTicket);
     m5TraceProbe=traceLedger?{ticket:traceTicket,frame:traceFrame}:null;
     const traceConsole=message=>{
      // ConsoleMessage does not expose a frame. Correlate with the private
      // synthetic tag passed only into the exact gesture in traceFrame,
      // and accept only within this Page, current Frame and trace phase.
      // No raw message is copied to the child log or public telemetry.
      if(!traceLedger||closing||stage!=='m5-trace'||appFrame!==traceFrame)return;
      try{if(message.page()===p&&message.type()==='log'){const text=message.text();traceLedger.accept(text);phaseLedger?.accept(text);}}catch{/* preserve the original failure */}
     };
     if(traceLedger)p.on('console',traceConsole);
     try{
      await deliberate(pick,'m5-trace',traceTicket);
      const note=proof.locator('[data-brain-current-stock-effect]');
      try{await note.waitFor({timeout:5000});}
      catch(error){
       if(traceLedger){
        const entry=effectAssets.get('assets/stock-brain-trace-projection.js');
        // Real owner/wire/module receipts remain authoritative. The last
        // finite local observer event cannot hide missing transport or
        // prove a current effect at the deadline.
        try{brainSubstep=traceHelper.m5TraceObserverSubstep({denied:denied.length>0,ownerProof:!!proofReady(),
         wires:m5.wires.size,replies:m5.done,moduleRequested:!!entry,moduleTerminal:!!entry?.terminal&&!!entry.delivery,
         observation:traceLedger.outcome(),browserPhase:phaseLedger?.outcome()});}
        catch{brainSubstep='m5-trace-probe-classifier';}
       }
       // Never retry, extend the original wait, or turn missing active
       // evidence into a pass.
       throw error;
      }
     }finally{if(traceLedger)p.off('console',traceConsole);m5TraceProbe=null;}
     assert.equal(m5.done,3);await release();
     stage='m5-current';await panel.locator('.brain-figure').scrollIntoViewIfNeeded();await view('current');
     let other=null;
     if(m5.domain==='light'){
      stage='m5-reported-context';core.send({operation:'effect-context'});
      const answer=await core.receive(5000);
      assert(editorExact(answer,['changed'])&&answer.changed&&answer.changed!==seed.context);other=answer.changed;
     }else{
      stage='m5-natural-end';
      // Require continuity until the exact real end, independent of HA delivery latency.
      assert(await bounded(appFrame.evaluate(({map,end})=>new Promise(resolve=>{
       const sample=()=>[...map.querySelectorAll('svg.brain-drawing path.brain-current-effect-path')].map(path=>
        path.dataset.brainEdgeFrom+'>'+path.dataset.brainEdgeTo).sort();
       const first=sample();let n=0;
       const tick=()=>{
        if(Date.now()>=end)return resolve(n>=2);
        if(!map.isConnected||document.hidden||first.length!==5||JSON.stringify(sample())!==JSON.stringify(first))return resolve(false);
        n++;requestAnimationFrame(tick);
       };tick();
      }),{map,end:Date.parse(seed.end)}),13000));
     }
     await view(other?'context':'finished',other);
     await assertOwner();
     assert.equal(await frame.locator('.brain-current-effect-path,[data-brain-current-stock-effect]').count(),0);
     assert.equal(await proof.getByRole('button',{name:/^Regelspur vom /}).count(),1);
     assert.equal(await owner.evaluate(v=>v.requests.length),0);
    }finally{
     try{await release();}finally{await traceButton?.dispose();await map?.dispose();}
    }
   }


   const exerciseEditorOriginal=async(original,item,name,id,key,heading)=>{
    assert(editorCase?.entity===id&&key===editorCase.section&&await original.count()===1&&await currentOwner());
    assert(await owner.evaluate((v,{entity,key})=>{
     v.sample=v.host.hass.states[entity];v.url=location.href;
     return v.sample?.entity_id===entity&&v.sample.attributes?.id===key&&v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData;
    },{entity:id,key:editorCase.id}));
    gesture=await original.evaluateHandle((el,{anchor,key,label})=>{
     const row=el.closest('li'),section=row.closest('section.panel.ps-stock-inventory'),doc=el.ownerDocument;
     const current=()=>el.isConnected&&el.ownerDocument===doc&&el.closest('li')===row&&row.closest('section.panel.ps-stock-inventory')===section&&
      el.getAttribute('aria-label')===label&&el.getClientRects().length>0&&doc.location.hash==='#ps-native-'+key&&
      doc.defaultView.history.state?.psNativeRules?.anchor===anchor&&doc.defaultView.history.state.psNativeRules.section===key;
     const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
     function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&current();}
     el.addEventListener('click',capture,true);return g;
    },{anchor:data.anchor,key,label:'Original in Home Assistant · '+name+' ('+id+')'});
    stage='stock-main-editor-original';proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
    await operate(original);assert(await clicked());
    const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
    await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
    await p.waitForFunction(({id,key,registry,actor})=>{
     const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog'),s=h.hass.states[id];
     return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id&&m._entry?.id===registry&&m._entry?.unique_id===key&&
      s?.attributes?.id===key&&h.hass.user.id===actor&&h.hass.user.is_admin===true;
    },{id,key:editorCase.id,registry:data.editor.registry_id,actor:data.owner});
    assert(helper&&proofReady()&&editorResults.size===1&&await currentOwner()&&await clicked());
    assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.host.hass.states[v.sample.entity_id]===v.sample));
    // The existing check is the gate. If it fails on the actual first
    // denial, retain a finite stage-local reason before cleanup can add noise.
    try{await check();}catch(error){
     if(failureTelemetry&&stage==='stock-main-editor-original'&&denied.length){
      brainSubstep=require('./direct_fixture_failure_receipt.cjs').editorOriginalDenialSubstep(denied[0],editorOriginalFirstFrameKind,firstHTTP);
     }
     throw error;
    }
    const menuLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.common.menu'));assert(menuLabel);
    const menuButton=modal.getByRole('button',{name:menuLabel,exact:true}).filter({visible:true});
    await menuButton.waitFor();assert.equal(await menuButton.count(),1);
    // A uses the genuine native panel only, closing it without navigation.
    if(!editorCase.edit){
     stage='stock-main-editor-close';
     const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});await dismiss.waitFor();
     await operate(dismiss);await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled,gesture);
     assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&!history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
     assert(await clicked());await check();return;
    }
    // B only: the trusted stock menu's own Edit entry changes the parent.
    await operate(menuButton);
    const edit=modal.locator('ha-dropdown-item[value="edit"]:visible');await edit.waitFor();assert.equal(await edit.count(),1);
    editorMenu=await edit.evaluateHandle((el,{id,key,actor})=>{
     const doc=el.ownerDocument,root=doc.querySelector('home-assistant'),modal=root.shadowRoot.querySelector('ha-more-info-dialog');
     const current=()=>el.isConnected&&el.ownerDocument===doc&&el.getAttribute('value')==='edit'&&el.getClientRects().length>0&&
      root.hass.user.id===actor&&root.hass.user.is_admin===true&&modal===root.shadowRoot.querySelector('ha-more-info-dialog')&&
      modal.shadowRoot.querySelector('ha-adaptive-dialog[open]')&&(modal._entityId??modal.entityId)===id&&root.hass.states[id].attributes.id===key;
     const g={hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
     function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&current();}
     el.addEventListener('click',capture,true);return g;
    },{id,key:editorCase.id,actor:data.owner});
    firstEditorFrame=appFrame;const oldElement=await firstEditorFrame.frameElement();
    try{
     stage='stock-main-editor-open';editorPhase='editing';
     await operate(edit);assert(await editorMenuClicked());
     await p.waitForURL(origin+editorRoute(editorCase));assert(await editingCurrent());
     const nativeEditor=p.locator(editorCase.tag);await nativeEditor.waitFor({state:'visible'});assert.equal(await nativeEditor.count(),1);
     const req=await bounded(configDone),asset=await bounded(chunkDone);
     assert(req&&req===editorConfig&&req.frame()===p.mainFrame()&&asset&&asset===editorChunk);
     const response=await req.response(),assetResponse=await asset.response();
     assert(response?.request()===req&&response.status()===200&&response.frame()===p.mainFrame()&&assetResponse?.request()===asset&&assetResponse.status()===200);
     assert.deepEqual(await response.json(),editorExpectedConfig(editorCase));
     assert.equal(require('node:crypto').createHash('sha256').update(await assetResponse.body()).digest('hex'),editorCase.assetSHA);
     assert(await nativeEditor.evaluate((el,{kind,id,config})=>el.isConnected&&
      (kind==='automation'?el.automationId===id&&el.config?.id===config.id:el.sceneId===id&&el._mode==='review'&&el._config?.id===config.id),
      {kind:editorCase.kind,id:editorCase.id,config:editorExpectedConfig(editorCase)}));
     await dialog.waitFor({state:'detached'});
     assert(await editingCurrent()&&c.pages().length===1&&!writes.length&&!custom.length);
     await bounded(queue);
     assert.deepEqual(denied,[]);assert(editorOffs.size===4&&editorOffAck.size===4&&offs.size===4);
     // Observed old owner frame retirement, not a synthetic App route.
     assert(await owner.evaluate((v,prior)=>v.frame===prior&&!prior.isConnected&&v.doc===document,oldElement));
     assert(firstEditorFrame.isDetached());
     await owner.evaluate(v=>{v.previousFrame=v.frame;v.frame=v.panel=null;});
     sent.clear();acked.clear();appFrame=null;proofNumber++;postRequest=appActor=null;
     attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     stage='stock-main-editor-return';editorPhase='returning';
     // Actual browser Back, no forced App URL, history hash, zone click or focus.
     await p.goBack();await p.waitForURL(origin+'/'+slug);
     const returned=p.locator('ha-panel-app');await returned.waitFor();assert.equal(await returned.count(),1);
     await frame.locator('body.ps-workspace-ready').waitFor();
     await heading.waitFor({state:'visible'});
     const fresh=frame.locator('#ps-native-workspace section.panel.ps-stock-inventory ul > li').getByRole('button',
      {name:'Original in Home Assistant · '+name+' ('+id+')',exact:true});
     await fresh.waitFor({state:'visible'});assert.equal(await fresh.count(),1);
     assert(await frame.locator('body').evaluate((body,{anchor,key})=>body.ownerDocument.location.hash==='#ps-native-'+key&&
      body.ownerDocument.defaultView.history.state?.psNativeRules?.anchor===anchor&&body.ownerDocument.defaultView.history.state.psNativeRules.section===key,{anchor:data.anchor,key}));
     assert(appFrame&&appFrame!==firstEditorFrame&&await physical(appFrame)&&proofReady()&&sent.size===7&&acked.size===7&&returnedModule&&returnModuleFulfill);
     await bounded(returnModuleFulfill);const returnedResponse=await returnedModule.response();
     assert(returnedResponse?.request()===returnedModule&&returnedResponse.status()===200&&returnedModule.frame()===appFrame);
     assert(await owner.evaluate(v=>v.previousFrame&&!v.previousFrame.isConnected&&v.frame?.isConnected&&v.frame!==v.previousFrame&&
      v.panel.shadowRoot.querySelector('iframe')===v.frame&&v.host.hass.states[v.sample.entity_id]===v.sample&&v.requests.length===1&&v.requests[0]&&!history.state?.dialog&&!history.state?.dialogData));
     // Recreated exact item must have real returned focus. No force or fallback click.
     await fresh.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.isConnected&&el===el.ownerDocument.activeElement&&!el.disabled?resolve():Date.now()>end?reject(Error('Editor return focus not restored')):setTimeout(poll,20);poll();}));
     assert(await owner.evaluate(v=>v.panel.shadowRoot.activeElement===v.frame));
     assert(await currentOwner()&&c.pages().length===1&&!writes.length&&!custom.length);editorPhase='returned';
    }finally{await oldElement.dispose();}
   };
   if(afterrunMode){
    const fixture=afterrunFixture,k=fixture.identity;
    if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
    const link=sidebar.locator('#ps-main-navigation > a[href="#ps-native-rules"]');
    await link.waitFor({state:'visible'});assert.equal(await link.innerText(),'Automationen');
    stage='stock-main-rules';await operate(link);
    const loaded=await bounded(moduleDone);assert(loaded===moduleRequest&&moduleFulfill);await bounded(moduleFulfill);
    const heading=section.getByRole('heading',{name:'Automationen · Direct Fixture Zone',exact:true});await heading.waitFor();
    await check();assert(await owner.evaluate((v,k)=>{
     v.afterrunSamples=[k.anchor,k.helper,k.timer,k.motion,k.entity,k.foreign].map(id=>v.host.hass.states[id]);v.url=location.href;
     return v.afterrunSamples.every(Boolean)&&!v.requests.length&&!history.state?.dialog&&!history.state?.dialogData;
    },k));
    const row=section.locator('ul > li').filter({has:frame.locator('strong',{hasText:new RegExp('^'+k.name+'$')})});
    assert.equal(await row.count(),1);
    const details=row.getByRole('button',{name:'Konfiguration prüfen · '+k.name+' ('+k.entity+')',exact:true});await details.waitFor();
    const box=row.locator('[data-ps-stock-afterrun-comparison="true"]');
    const read=box.getByRole('button',{name:'Präsenz-Rückkehrabstände vergleichen (2 Std.)',exact:true});
    const choose=box.getByRole('combobox',{name:'Nachlauf-Vergleichswert in Minuten',exact:true});
    const release=async()=>{if(gesture){try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}}};
    const deliberate=async(target,step)=>{
     assert(!gesture&&proofReady()&&await physical(appFrame)&&!denied.length);
     gesture=await target.evaluateHandle(fixture.gesture,{identity:k,step});
     stage=step===1?fixture.configuredPhase:fixture.comparePhase;
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     if(step===2&&failureTelemetry){
      // Same held real control, sampled before the unchanged click/tap. A
      // finite observation never excuses failure or changes the action.
      brainSubstep='afterrun-preclick-unavailable';
      try{const before=await bounded(gesture.evaluate(g=>g.beforeCompare()),750);
       if(require('./direct_fixture_failure_receipt.cjs').AFTERRUN_PRECLICK_SUBSTEPS.has(before))brainSubstep=before;}catch{}
     }
     await operate(target);
     if(step===2&&failureTelemetry)brainSubstep='afterrun-click-returned';
     assert(await clicked());
    };
    await fixture.withPreservedFailure(async()=>{
     assert(await details.isEnabled()&&!afterrunReader.done&&!afterrunReader.wires.size&&!afterrunAssets.size&&proofNumber===1);
     // No trusted gesture: it must neither gain a new owner nor fetch data.
     await details.evaluate(el=>el.click());assert(!afterrunReader.wires.size&&proofNumber===1&&!afterrunAssets.size);
     await deliberate(details,1);
     await box.waitFor({state:'visible'});assert.equal(await box.count(),1);await read.waitFor({state:'visible'});
     await bounded(queue);assert(proofReady()&&afterrunReader.done===2&&afterrunReader.wires.size===2);
     assert.equal(afterrunAssets.size,fixture.assets.size);
     for(const asset of afterrunAssets.values()){
      assert(asset.delivery&&asset.req.frame()===appFrame);await bounded(asset.delivery);
      const response=await asset.req.response();assert(response?.request()===asset.req&&response.status()===200&&response.frame()===appFrame);
      const raw=await response.body();assert.equal(raw.length,asset.pin.bytes);assert.equal(fixture.hash(raw),asset.pin.sha256);
     }
     assert.deepEqual(await choose.locator('option').allTextContents(),['5','10','15','20','25','30']);assert.equal(await choose.inputValue(),'10');
     assert(await box.getByText('Gespeicherte Regel beim Lesen und heutiger gemeldeter Basiswert 10 Min. Keine vollständige Simulation. Geladene Regel, damalige Identität und lückenlose Erfassung nicht bestätigt. Keine Schaltung, keine Änderung.',{exact:true}).isVisible());
     assert.equal(await box.getByRole('region',{name:'Aufgezeichnete Präsenz-Rückkehrabstände',exact:true}).count(),0);
     await release();await choose.selectOption('20');assert.equal(await choose.inputValue(),'20');
     await read.evaluate(el=>el.click());assert.equal(afterrunReader.wires.size,2);assert.equal(proofNumber,2);
     await deliberate(read,2);
     const report=box.getByRole('region',{name:'Aufgezeichnete Präsenz-Rückkehrabstände',exact:true});
     if(failureTelemetry)brainSubstep='afterrun-report-await';
     await report.waitFor({state:'visible'});assert.equal(await report.count(),1);
     if(failureTelemetry)brainSubstep='afterrun-report-visible';
     await bounded(queue);
     assert(proofReady()&&afterrunReader.done===3&&afterrunReader.wires.size===3&&await afterrunClick());
     for(const line of ['Geschlossene aufgezeichnete Intervalle: 1.',
      'Nur zeitliche Aus→Ein-Abstände am heutigen Originalregler. Kein Nachweis der damaligen Einstellung, eines Timerendes, von Lichtwirkung oder Energieersparnis. Keine Qualitätsbewertung.',
      'Erkannte Lücken oder fehlende Startprobe; keine Aussage über vollständige Erfassung.',
      'Aktueller Basiswert · 10 Min. · 1 von 1 innerhalb der Schwelle',
      'Gewählter Vergleichswert · 20 Min. · 1 von 1 innerhalb der Schwelle · Gleich viele wie beim Basiswert'])
      assert(await report.getByText(line,{exact:true}).isVisible(),line);
     assert(await box.getByText('Beobachtete Abstände gelesen. Kein Nachweis einer geladenen Regel oder Auswirkung.',{exact:true}).isVisible());
     await release();
     // A changed comparison selection must clear the old result without I/O.
     await choose.selectOption('15');assert.equal(await report.count(),0);assert(afterrunReader.done===3&&afterrunReader.wires.size===3&&proofReady());
     assert(await box.getByText('Noch kein Vergleich für diese Auswahl gelesen.',{exact:true}).isVisible());
     assert(await owner.evaluate(v=>!v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&
      v.afterrunSamples.every(sample=>v.host.hass.states[sample.entity_id]===sample)));
     afterrunTerminal=Object.freeze({width,oneExistingOwner:true,configurationRead:1,traceListRead:1,anchorRecorderRead:1,
      observedShortIntervals:1,baselineMinutes:10,comparisonMinutes:20,baselineCovered:1,comparisonCovered:1,
      thresholdDiscrimination:false,fullCoverage:false,loadedRuleProven:false,effectClaimed:false,selectionCleared:true});
    },async()=>{try{await release();}finally{await owner.evaluate(v=>v.stop());}},error=>{
     try{if(failureTelemetry&&stage===fixture.comparePhase)brainSubstep=require('./direct_fixture_failure_receipt.cjs').afterrunFailureSubstep(brainSubstep,
      {denied:denied.length>0,owner:!!proofReady(),wires:afterrunReader.wires.size,replies:afterrunReader.done});}
     finally{emitFailure(stage,error,'body');}
    },error=>emitFailure(stage,error,'cleanup'));
   }
   if(rulesScenes){
    try{
     for(const [id,name] of [[rule,'Route manual existing fixture'],[scene,'Route manual arrival fixture']]){
      const item=selected.locator('li > details').filter({hasText:id});
      assert.equal(await item.count(),1);assert.equal(await item.locator(':scope > code').textContent(),id);
      const label=item.locator(':scope > summary');assert(await label.isVisible());assert.equal(await label.innerText(),name);
     }
     for(const [key,title,id,name,status] of [
      ['rules','Automationen',rule,'Route manual existing fixture','Aktiviert · nicht gleichbedeutend mit laufender Ausführung'],
      ['scenes','Szenen',scene,'Route manual arrival fixture','Zugeordnet · Ausführung der Szene nicht aus dem Status ablesbar']
     ]){
      if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
      const hash='#ps-native-'+key,link=sidebar.locator('#ps-main-navigation > a[href="'+hash+'"]');
      await link.waitFor();assert.equal(await link.innerText(),title);
      stage='stock-main-'+key;await operate(link);
      if(key==='rules'){
       const finished=await bounded(moduleDone);
       assert(finished===moduleRequest&&finished.frame()===appFrame&&moduleFulfill);
       await bounded(moduleFulfill);const response=await finished.response();
       assert(response&&response.request()===finished&&response.status()===200&&response.frame()===appFrame);
      }
      const heading=section.getByRole('heading',{name:title+' · Direct Fixture Zone',exact:true});
      await heading.waitFor();await check();
      assert.equal(await link.getAttribute('aria-current'),'page');
      assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeRules]),
       [hash,{anchor:data.anchor,section:key}]);
      assert(await owner.evaluate((v,{rule,scene})=>{
       const s=v.host.hass.states;
       return s[rule]?.state==='on'&&s[rule].attributes.id==='fixture_manual_route_existing'&&
        s[scene]?.state==='unknown'&&!v.requests.length&&!history.state?.dialog&&!history.state?.dialogData;
      },{rule,scene}));
      const item=section.locator('ul > li');assert.equal(await item.count(),1);
      assert.equal(await item.locator(':scope > strong').innerText(),name);
      for(const text of [status,'Dieser Zone zugeordnet'])assert(await item.getByText(text,{exact:true}).isVisible());
      assert(await section.getByText(key==='rules'?'1 Automation direkt zugeordnet.':'1 Szene direkt zugeordnet.',{exact:true}).isVisible());
      const original=item.getByRole('button',{name:'Original in Home Assistant · '+name+' ('+id+')',exact:true});
      assert(await original.isVisible());
      if(!editorCase&&!rulesCurrent)assert.equal(await item.locator('button').count(),1);
      else if(rulesCurrent){
       // Current pinned stock module provides a distinct, read-free
       // eligibility-gated Details invitation. Neither action is invoked.
       const details=item.getByRole('button',{name:'Konfiguration prüfen · '+name+' ('+id+')',exact:true});
       await details.waitFor({state:'visible'});
       assert.equal(await item.locator('button').count(),2);assert.equal(await original.count(),1);assert.equal(await details.count(),1);
       assert(await original.isEnabled()&&await details.isEnabled());
       assert(await owner.evaluate(v=>v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData));
       if(hueScene&&key==='scenes'){
        assert(hueCoreRows&&proofReady()&&proofNumber===1&&!hueServiceId&&!hueConfigRequest);
        const start=item.getByRole('button',{name:'HA-Szene starten: '+hueSceneName,exact:true});
        assert.equal(await start.count(),0);
        const prior=await owner.evaluate((v,{target,peer,scene})=>{
         const h=v.host.hass,s=h.states;v.hueTarget=s[target];v.huePeer=s[peer];v.hueScene=s[scene];v.url=location.href;
         return s[target].state==='off'&&s[peer].state==='off'&&s[scene].state==='unknown'&&
          JSON.stringify(s[scene].attributes.entity_id)===JSON.stringify([target])&&
          h.entities[target].device_id!==h.entities[peer].device_id;
        },{target:hueTarget,peer:huePeer,scene});
        assert(prior);
        const clickHue=async(target,phase,startButton)=>{
         assert(!gesture&&await physical(appFrame)&&await currentOwner());
         gesture=await target.evaluateHandle((el,{anchor,scene,startButton})=>{
          const doc=el.ownerDocument,win=doc.defaultView,row=el.closest('li'),parent=el.parentElement;
          const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentElement===parent&&el.closest('li')===row&&
           row?.isConnected&&row.querySelector(':scope > strong')?.textContent==='Route manual arrival fixture'&&
           [...row.querySelectorAll('button')].filter(x=>x.getAttribute('aria-label')==='Original in Home Assistant · Route manual arrival fixture ('+scene+')').length===1&&el.getClientRects().length>0&&
           doc.location.hash==='#ps-native-scenes'&&JSON.stringify(win.history.state?.psNativeRules)===JSON.stringify({anchor,section:'scenes'})&&
           (startButton==='aftercheck'?el.textContent==='Ergebnis prüfen (Ein/Aus)':startButton?
            el.getAttribute('aria-label')==='HA-Szene starten: Route manual arrival fixture':
            el.getAttribute('aria-label')==='Konfiguration prüfen · Route manual arrival fixture ('+scene+')');
          const g={hits:0,valid:false,current,stop:()=>win.removeEventListener('click',observe,true)};
          function observe(e){if(!e.composedPath().includes(el))return;g.hits++;g.valid=e.isTrusted&&e.button===0&&!e.defaultPrevented&&
           !e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&!el.disabled&&current();}
          win.addEventListener('click',observe,true);return g;
         },{anchor:data.anchor,scene,startButton});
         stage=phase;proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
         await operate(target);
        };
        const releaseHue=async()=>{
         if(!gesture)return;
         try{assert(await gesture.evaluate(g=>{g.stop();return g.hits===1&&g.valid;}));}
         finally{await gesture.dispose();gesture=null;}
        };
        try{
         await clickHue(details,'scene-hue-config',false);
         await start.waitFor({state:'visible'});assert.equal(await start.count(),1);assert(await start.isEnabled());
         assert(hueConfigRequest&&proofNumber===2&&proofReady()&&await hueCurrent());
         const configResponse=await hueConfigRequest.response();
         assert(configResponse&&configResponse.status()===200&&configResponse.frame()===p.mainFrame()&&configResponse.request()===hueConfigRequest);
         assert.deepEqual(await configResponse.json(),hueConfig());hueConfigAccepted=true;
         await releaseHue();assert.deepEqual([denied,writes,custom],[[],[],[]]);
         await start.evaluate(el=>el.click()); // explicitly untrusted, cannot spend the offer
         assert(await start.isEnabled()&&!hueServiceId&&proofNumber===2&&hueConfigAccepted);
         await clickHue(start,'scene-hue-start',true);
         const readback=await p.waitForFunction(({target,peer,scene,actor})=>{
          const h=document.querySelector('home-assistant')?.hass,s=h?.states;
          return !!s&&s[target]?.state==='on'&&s[peer]?.state==='off'&&s[scene]?.state!=='unknown'&&
           s[scene]?.context?.user_id===actor&&s[scene]?.context?.parent_id===null;
         },{target:hueTarget,peer:huePeer,scene,actor:data.owner},{timeout:10000});await readback.dispose();
         await item.getByText('Auftrag an Home Assistant gesendet. Wirkung nicht bestätigt.',{exact:true}).waitFor();
         assert(hueServiceId&&hueContext&&proofReady()&&proofNumber===3);
         assert(await owner.evaluate((v,{target,peer,scene,ctx})=>{
          const s=v.host.hass.states;
          v.hueTargetAfter=s[target];v.hueSceneAfter=s[scene];
          return s[target].state==='on'&&s[target]!==v.hueTarget&&s[peer]===v.huePeer&&s[peer].state==='off'&&
           s[scene]!==v.hueScene&&s[scene].context.id===ctx&&JSON.stringify(s[scene].attributes.entity_id)===JSON.stringify([target]);
         },{target:hueTarget,peer:huePeer,scene,ctx:hueContext}));
         await releaseHue();
         assert.deepEqual([denied,writes,custom],[[],['call_service'],[]]);await check();
         if(hueCheckMode){
          const resultButton=item.getByRole('button',{name:'Ergebnis prüfen (Ein/Aus)',exact:true});
          await resultButton.waitFor({state:'visible'});assert.equal(await resultButton.count(),1);
          await appFrame.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Ergebnis prüfen (Ein/Aus)'&&!b.disabled));
          const old=await resultButton.elementHandle();assert(old);
          const reportText='1 von 1 Ein/Aus-Zielen entsprechen den zuvor gelesenen gespeicherten Werten · 0 abweichend · 0 nicht bestätigt. Einzelne HA-Meldungen beim Lesen, Helligkeit und Farbe nicht geprüft. Kein Nachweis einer physischen Wirkung oder Ursache.';
          const match=item.getByText(reportText,{exact:true}),anyMatch=frame.getByText(reportText,{exact:true});
          assert(!hueStateRequest&&hueFinalId===null&&await match.count()===0);
          try{
           await old.evaluate(el=>el.click());assert(!hueStateRequest&&proofNumber===3);
           await clickHue(resultButton,hueCheckFixture.phase,'aftercheck');
           const receipt=await bounded(hueStateReady);
           assert(receipt===hueStateReceipt&&receipt.req===hueStateRequest&&proofNumber===4&&proofReady()&&await hueCurrent());
           assert.equal(receipt.forwardedSHA!==receipt.upstreamSHA,hueCheckMode===hueCheckFixture.malformed);
           if(hueCheckMode===hueCheckFixture.stale){
            stage=hueCheckFixture.phase+'-stale-return';await appFrame.evaluate(()=>history.back());
            await section.getByRole('heading',{name:'Automationen · Direct Fixture Zone',exact:true}).waitFor();await check();
            assert(await old.evaluate(el=>!el.isConnected||el.disabled&&el.hidden));assert.equal(await match.count(),0);
            releaseHueState();
           }else if(hueCheckMode===hueCheckFixture.revoked){
            core.send({operation:'hue-aftercheck-revoke'});hueRoleCore=await core.receive(5000);
            assert.deepEqual(hueRoleCore,{actor:data.owner,is_admin:false,is_owner:false,group:'system-read-only',state_sha256:receipt.upstreamSHA});
            assert(await hueCurrent(),'cached browser still belongs to the exact original actor before stock final role refusal');
            releaseHueState();
           }else releaseHueState();
           const response=await receipt.req.response();assert(response?.request()===receipt.req&&response.status()===200&&response.frame()===p.mainFrame());
           assert.equal(hueCheckFixture.hash(await response.body()),receipt.forwardedSHA);
           assert(receipt.delivery);await bounded(receipt.delivery);
           if(hueCheckMode===hueCheckFixture.positive){
            await match.waitFor({state:'visible'});await bounded(queue);assert(hueFinalAnswer==='admin'&&Number.isSafeInteger(hueFinalId)&&proofReady()&&await hueCurrent());
            assert(await item.getByText('Auftrag an Home Assistant gesendet. Wirkung nicht bestätigt.',{exact:true}).isVisible());
           }else if(hueCheckMode===hueCheckFixture.malformed){
            await item.getByText('Ein/Aus-Vergleich nicht bestätigt. Kein Befehl wiederholt.',{exact:true}).waitFor({state:'visible'});
            assert.equal(await match.count(),0);assert(hueFinalId===null&&hueFinalAnswer===null&&receipt.forwardedSHA!==receipt.upstreamSHA);
           }else if(hueCheckMode===hueCheckFixture.revoked){
            const neutral=frame.getByText('Die bestehende Home-Assistant-Sitzung oder der aktuelle Zonenbestand konnte nicht bestätigt werden. Es wird keine zweite Anmeldung geöffnet.',{exact:true});
            await neutral.waitFor({state:'visible'});await bounded(hueOffDone,6000);await bounded(queue);
            assert(hueFinalAnswer==='revoked'&&hueRoleRefused&&!actorConfirmed&&hueOffs.size===4&&hueOffAcks.size===4&&offs.size===4);
            assert.equal(await match.count(),0);assert.equal(await resultButton.count(),0);assert(await hueCleanupCurrent());
           }else{
            await appFrame.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
            assert(hueFinalId===null&&hueFinalAnswer===null&&await match.count()===0);
           }
           await releaseHue();
           if(hueCheckMode===hueCheckFixture.positive||hueCheckMode===hueCheckFixture.malformed){
            stage='scene-hue-return-rules';await appFrame.evaluate(()=>history.back());
            await section.getByRole('heading',{name:'Automationen · Direct Fixture Zone',exact:true}).waitFor();await check();
           }
           assert(await old.evaluate(el=>!el.isConnected||el.hidden&&el.disabled));assert.equal(await anyMatch.count(),0);
           await old.evaluate(el=>el.click());await bounded(queue);
           assert.equal(posted,4);assert.equal(actorRequests.size,0);assert.deepEqual([denied,writes,custom],[[],['call_service'],[]]);
           if(hueCheckMode!==hueCheckFixture.revoked){
            assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeRules]),['#ps-native-rules',{anchor:data.anchor,section:'rules'}]);
            assert(await currentOwner()&&await physical(appFrame)&&proofReady());
           }
           hueTerminal=Object.freeze({width,mode:hueCheckMode,oneExistingOwner:true,configurationRead:1,explicitSceneCommand:1,
            exactTargetStateReads:1,untrustedDenied:true,atReadBinaryMatch:hueCheckMode===hueCheckFixture.positive?1:null,
            finalActor:hueFinalAnswer??'not-sent',lateOrMalformedOrRevokedResultDenied:hueCheckMode!==hueCheckFixture.positive,
            retiredControlDenied:true,peerUnchanged:true,sameZoneBack:hueCheckMode!==hueCheckFixture.revoked,physicalEffectClaimed:false,brightnessColorClaimed:false});
          }finally{releaseHueState?.();await old.dispose();}
          continue;
         }
         // Same selected zone, same App owner and browser history, no new
         // native route or automatic replay after the actual acknowledgement.
         stage='scene-hue-return-rules';await appFrame.evaluate(()=>history.back());
         await section.getByRole('heading',{name:'Automationen · Direct Fixture Zone',exact:true}).waitFor();await check();
         assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeRules]),
          ['#ps-native-rules',{anchor:data.anchor,section:'rules'}]);
         assert.equal(await start.count(),0);
         assert(await section.getByText('Route manual existing fixture',{exact:true}).isVisible());
         assert(await currentOwner()&&await physical(appFrame)&&proofReady()&&proofNumber===3);
         hueTerminal=Object.freeze({width,oneExistingOwner:true,configurationRead:1,explicitSceneCommand:1,
          untrustedDenied:true,acknowledgementOnlyInProduct:true,inertTargetReadback:'on',peerUnchanged:true,
          sameZoneBack:true,physicalEffectClaimed:false});
        }finally{await releaseHue();}
       }
      }
      else{
       assert.equal(await original.count(),1);
       assert(await item.locator('button').evaluateAll(nodes=>nodes.every(el=>/^Original in Home Assistant · |^Konfiguration prüfen · /.test(el.getAttribute('aria-label')??''))));
       if(editorCase.section===key){await exerciseEditorOriginal(original,item,name,id,key,heading);break;}
      }
     }
    }finally{
     if(editorCase&&gesture){try{await gesture.evaluate(g=>g.stop());}catch{}await gesture.dispose().catch(()=>{});gesture=null;}
     if(editorMenu){try{await editorMenu.evaluate(g=>g.stop());}finally{await editorMenu.dispose();}}
     await owner.evaluate(v=>v.stop());
    }
   }
   if(zoneLabelMode){
    const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),settings=modal.locator('ha-more-info-settings entity-registry-settings'),
     form=settings.locator('entity-registry-settings-editor'),picker=form.locator('ha-labels-picker');
    const capture=async (target,makeCurrent,args)=>target.evaluateHandle((el,{kind,args})=>{
     const doc=el.ownerDocument,h=doc.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog');
     const ancestry=(node,host)=>{for(let n=node;n;n=n.parentElement||n.getRootNode()?.host)if(n===host)return true;return false;};
     const current=()=>m===h.shadowRoot.querySelector('ha-more-info-dialog')&&m._entityId===args.entity&&m._entry?.id===args.registry&&
      h.hass.user.id===args.actor&&h.hass.user.is_admin===true&&h.hass.connection.connected===true&&
      (kind==='settings'?m._open===true:el.isConnected&&el.ownerDocument===doc&&ancestry(el,m)&&
       m._currView==='settings'&&m.shadowRoot.querySelector('ha-adaptive-dialog[open]')&&
       !!(args.labels&&ancestry(el,el.getRootNode().host))&&
       [...(m.shadowRoot.querySelector('ha-more-info-settings')?.shadowRoot.querySelector('entity-registry-settings')?.shadowRoot
        .querySelector('entity-registry-settings-editor')?.shadowRoot.querySelector('ha-labels-picker')?.value??[])].join('|')===args.labels.join('|'));
     const g={hits:0,valid:false,current,stop:()=>el.removeEventListener('click',listen,true)};
     function listen(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&el.isConnected&&
      ancestry(el,m)&&!el.disabled&&el.getClientRects().length>0&&current();}
     el.addEventListener('click',listen,true);return g;
    },{kind:makeCurrent,args});
    async function release(g){if(g){try{await g.evaluate(x=>x.stop()).catch(()=>{});}finally{await g.dispose();}}}
    const args={entity:labelProof.entity,registry:labelProof.registry,actor:data.owner};
    try{
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     const editorBranch=sidebar.locator('#ps-main-navigation > details.ps-sidebar-zone-editor');
     const editorSummary=editorBranch.locator(':scope > summary'),editorLink=editorBranch.locator(':scope > a[href="#ps-native-editor"]');
     const editorFrame=appFrame;
     const route=()=>editorFrame.evaluate(()=>({hash:location.hash,length:history.length,state:history.state}));
     const beforeRoute=await route();
     assert.deepEqual([beforeRoute.hash,beforeRoute.state],['#ps-native-zones',{psNativeZone:{anchor:data.anchor,room:null}}]);
     assert(Number.isSafeInteger(beforeRoute.length)&&beforeRoute.length>0);
     // Transport ping and the already admitted keepalive are not additional reads.
     const readLedger=()=>Object.fromEntries(Object.entries(traffic.frame).filter(([key])=>key!=='ping'&&key!=='supervisor/ingress/validate_session'));
     const beforeLedger=readLedger();
     await openCurrentZoneLabelEditorBranch({branch:editorBranch,summary:editorSummary,link:editorLink,operate,current:async()=>{
      await bounded(queue);await check();
      assert(appFrame===editorFrame&&await currentOwner()&&await physical(editorFrame)&&proofReady()&&proofNumber===1);
      assert.deepEqual(await route(),beforeRoute);assert.deepEqual(readLedger(),beforeLedger);
      assert(labelPhase==='app'&&!labelOps.size&&!labelResults.size&&labelWrite===null&&!serviceID&&!contextID&&!readID);
      assert.deepEqual([denied,writes,custom],[[],[],[]]);
      assert(await owner.evaluate(v=>v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData));
     }});
     stage='stock-main-zone-label-editor';await operate(editorLink);
     await section.getByRole('heading',{name:'Direct Fixture Zone · HA-Labelzuordnung',exact:true}).waitFor();
     assert.equal(await editorLink.getAttribute('aria-current'),'page');
     assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeEditor]),['#ps-native-editor',{anchor:data.anchor}]);
     assert(await section.getByText('Zonenlabel in Home Assistant: '+zoneLabelTag,{exact:true}).isVisible());
     const search=section.getByRole('searchbox',{name:'Entität suchen',exact:true});
     await search.fill(zoneLabelEntity);
     const item=section.locator('ul[aria-label="Aktuell lesbare HA-Entitäten"] > li');
     assert.equal(await item.count(),1);assert.equal(await item.locator(':scope > code').textContent(),zoneLabelEntity);
     assert(await item.getByText('Keiner aktuell bestätigten Habitus-Zone direkt zugeordnet',{exact:true}).isVisible());
     const original=item.getByRole('button',{name:'HA-Original · Labels verwalten: '+zoneLabelName+' ('+zoneLabelEntity+')',exact:true});
     assert.equal(await original.count(),1);assert(await original.isEnabled());
     assert(await owner.evaluate((v,entity)=>{
      v.sample=v.host.hass.states[entity];v.url=location.href;
      return v.sample?.state==='off'&&v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData;
     },zoneLabelEntity));
     gesture=await original.evaluateHandle((el,{anchor,entity})=>{
      const row=el.parentElement,list=row.parentElement,section=row.closest('section.panel.ps-stock-inventory'),doc=el.ownerDocument;
      const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentElement===row&&row.parentElement===list&&
       row.closest('section.panel.ps-stock-inventory')===section&&row.querySelector('code')?.textContent===entity&&
       doc.location.hash==='#ps-native-editor'&&doc.defaultView.history.state?.psNativeEditor?.anchor===anchor;
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',listen,true)};
      function listen(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&el.getClientRects().length>0&&current();}
      el.addEventListener('click',listen,true);return g;
     },{anchor:data.anchor,entity:zoneLabelEntity});
     labelPhase='original';stage='stock-main-zone-label-original';proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(original);assert(await clicked());await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     await p.waitForFunction(({entity,registry,actor})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog');
      return h.hass.user.id===actor&&h.hass.user.is_admin===true&&m?._entityId===entity&&m._entry?.id===registry&&m._entry?.entity_id===entity;
     },args);
     assert(helper&&labelResults.has(labelOriginal)&&proofReady()&&await labelContext('info'));
     const settingsLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.more_info_control.settings'));
     const cog=modal.getByRole('button',{name:settingsLabel,exact:true}).filter({visible:true});await cog.waitFor();assert.equal(await cog.count(),1);
     labelSettingsGesture=await capture(cog,'settings',args);labelPhase='settings';stage='stock-main-zone-label-settings';
     await operate(cog);await settings.waitFor();await picker.waitFor();assert(await labelSettingsCurrent());
     assert.equal(await form.count(),1);assert.equal(await picker.count(),1);
     const saveLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.entity_registry.editor.update'));
     const save=settings.getByRole('button',{name:saveLabel,exact:true}).filter({visible:true});await save.waitFor();assert.equal(await save.count(),1);
     const chip=picker.locator('ha-input-chip#label-'+zoneLabelKeep);
     try{await chip.waitFor();}catch(error){
       if(failureTelemetry&&error?.name==='TimeoutError'&&labelChipDiagnostic()){
        try{
         const helper=require('./direct_fixture_failure_receipt.cjs'),first=denied[0]??null,proof=!!proofReady(),
          list=labelContextStatus('list'),watch=labelContextStatus('watch');
         let snapshot=null;
         // Only one bounded post-failure local observation. No new queries,
         // focus, mutation, extra acceptance wait, or success on later settle.
         if(first===null&&proof&&list==='delivered'&&watch==='delivered')snapshot=await bounded(owner.evaluate((v,{actor,slug,entity,registry,anchor})=>{
          const h=v.host,d=h?.hass?.panels?.[slug],el=v.frame,host=el?.getRootNode()?.host;
          const sameOwner=v.doc===document&&h?.isConnected===true&&h===document.querySelector('home-assistant')&&
           h.hass?.user?.id===actor&&h.hass.user.is_admin===true&&h.hass.connection===v.conn&&v.conn.connected===true&&
           v.conn.socket===v.socket&&v.socket?.readyState===1&&d?.component_name==='app'&&d.url_path===slug&&d.config?.addon===slug&&d.require_admin===true&&
           el?.isConnected===true&&el.ownerDocument===v.doc&&host===v.panel&&host?.localName==='ha-panel-app'&&
           host.panel?.url_path===slug&&host.shadowRoot?.querySelector('iframe')===el&&location.pathname==='/'+slug&&el.contentWindow?.location.hash==='#ps-native-editor'&&
           el.contentWindow.history.state?.psNativeEditor?.anchor===anchor&&
           (!v.previousFrame||(!v.previousFrame.isConnected&&el!==v.previousFrame));
          const retired=(owner,modal)=>({owner,modal,picker:false,'value-keep':false,'context-labels':false,'chip-attached':false,'chip-identity':false,'chip-visible':false});
          if(!sameOwner)return retired(false,false);
          const unique=(root,selector)=>{const nodes=root?.querySelectorAll(selector);return nodes?.length===1?nodes[0]:null;};
          const m=unique(h?.shadowRoot,'ha-more-info-dialog'),sameModal=!!m&&m._currView==='settings'&&
           m._entityId===entity&&m._entry?.entity_id===entity&&m._entry?.id===registry&&
           !!unique(m.shadowRoot,'ha-adaptive-dialog[open]')&&h.hass.states[entity]?.state==='off'&&v.requests.length===1&&v.requests[0]===true;
          if(!sameModal)return retired(true,false);
          const settings=unique(m?.shadowRoot,'ha-more-info-settings'),root=unique(settings?.shadowRoot,'entity-registry-settings'),
           form=unique(root?.shadowRoot,'entity-registry-settings-editor'),picker=unique(form?.shadowRoot,'ha-labels-picker');
          const samePicker=!!picker&&picker.isConnected===true&&picker.ownerDocument===document;
          const valueKeep=Array.isArray(picker?.value)&&picker.value.length===1&&picker.value[0]==='direct_fixture_keep';
          const rows=picker?._labels,contextLabels=Array.isArray(rows)&&rows.length===3&&
           ['direct_fixture_keep','direct_fixture_zone','habitus_zone'].every(k=>rows.filter(r=>r?.label_id===k).length===1)&&
           rows.find(r=>r.label_id==='direct_fixture_keep')?.name==='Direct Fixture Keep';
          const labelPicker=unique(picker?.shadowRoot,'ha-label-picker'),chips=unique(labelPicker,'ha-chip-set'),
           chip=unique(chips,'ha-input-chip#label-direct_fixture_keep');
          const attached=!!chip&&chip.isConnected===true&&chip.ownerDocument===document&&chip.parentElement===chips&&chips.parentElement===labelPicker;
          const identity=attached&&chip.item?.label_id==='direct_fixture_keep'&&chip.item?.name==='Direct Fixture Keep'&&
           chip.label==='Direct Fixture Keep'&&chip.selected===true;
          const box=attached&&chip.getBoundingClientRect(),style=attached&&document.defaultView.getComputedStyle(chip),
           visible=!!box&&box.width>0&&box.height>0&&style?.visibility==='visible'&&style.display!=='none';
          return {owner:!!sameOwner,modal:!!sameModal,picker:samePicker,'value-keep':valueKeep,'context-labels':contextLabels,
           'chip-attached':attached,'chip-identity':identity,'chip-visible':visible};
         },{actor:data.owner,slug,entity:labelProof.entity,registry:labelProof.registry,anchor:data.anchor}),1000).catch(()=>null);
         brainSubstep=helper.labelSettingsSubstep({first,contextDenial:labelContextDenial,frameWitness:labelFirstDeniedFrame,proof,list,watch,snapshot});
        }catch{brainSubstep='label-settings-probe-unavailable';}
       }
       throw error;
     }
     assert.equal(await chip.count(),1);assert.equal(await picker.locator('ha-input-chip#label-'+zoneLabelTag).count(),0);
     assert(await picker.evaluate(el=>Array.isArray(el.value)&&el.value.length===1&&el.value[0]==='direct_fixture_keep'));
     assert(!await save.isEnabled());
     const add=picker.locator('ha-button#picker');await add.waitFor();assert.equal(await add.count(),1);await operate(add);
     const option=picker.locator('ha-picker-combo-box ha-list-item-option:visible').filter({hasText:'Direct Fixture Zone'});
     await option.waitFor();assert.equal(await option.count(),1);assert(await option.evaluate(el=>el.value==='direct_fixture_zone'&&!el.disabled));
     assert(labelResults.size>=3&&[...labelOps.values()].filter(x=>x==='context-list'||x==='context-watch').length===2);
     if(!zoneLabelSave){
      await p.keyboard.press('Escape');
      await option.waitFor({state:'hidden'});assert(!await save.isEnabled());
      labelPhase='close';stage='stock-main-zone-label-close';
      const backLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.more_info_control.back_to_info'));
      const back=modal.getByRole('button',{name:backLabel,exact:true}).filter({visible:true});await back.waitFor();assert.equal(await back.count(),1);await operate(back);
      await modal.locator('ha-more-info-info').waitFor();
      const close=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});await close.waitFor();await operate(close);await dialog.waitFor({state:'detached'});
      await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled,gesture);
      assert(await clicked()&&await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&
       !history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
      await check();
     }else{
      await operate(option);await option.waitFor({state:'hidden'});await picker.locator('ha-input-chip#label-'+zoneLabelTag).waitFor();
      assert(await picker.evaluate(el=>Array.isArray(el.value)&&el.value.join('|')==='direct_fixture_keep|direct_fixture_zone'));
      const submitHandle=await save.elementHandle();assert(submitHandle);
      try{await p.waitForFunction(el=>el.isConnected&&el.getClientRects().length>0&&!el.disabled&&el.getAttribute('aria-disabled')!=='true',submitHandle);}finally{await submitHandle.dispose();}
      assert(await save.isEnabled()&&await chip.isVisible());
      labelSaveGesture=await capture(save,'save',{...args,labels:[zoneLabelKeep,zoneLabelTag]});
      labelPhase='save';stage='stock-main-zone-label-save';await operate(save);
      await dialog.waitFor({state:'detached'});
      const retry=frame.getByRole('button',{name:'Bestehende HA-Sitzung erneut prüfen',exact:true});
      await retry.waitFor();assert.equal(await retry.count(),1);await bounded(labelRetired);await bounded(queue);
      await p.waitForFunction(({entity,keep,tag})=>{
       const h=document.querySelector('home-assistant'),row=h.hass.entities[entity];
       return row?.labels?.length===2&&row.labels.includes(keep)&&row.labels.includes(tag)&&h.hass.states[entity]?.state==='off';
      },{entity:zoneLabelEntity,keep:zoneLabelKeep,tag:zoneLabelTag});
      assert(labelWriteAck&&labelAppEvent&&labelHostEvent&&labelRefresh&&labelOffAck.size===4);
      assert(await labelSaveGesture.evaluate(x=>x.hits===1&&x.valid===true));
      assert(await gesture.evaluate(g=>!g.el.isConnected&&!g.current()));
      assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeEditor]),['#ps-native-editor',{anchor:data.anchor}]);
      assert(await owner.evaluate(v=>v.url===location.href&&!history.state?.dialog&&!history.state?.dialogData&&v.requests.length===1));
      labelRetryGesture=await retry.evaluateHandle((el,anchor)=>{
       const doc=el.ownerDocument,current=()=>doc===document&&doc.location.hash==='#ps-native-editor'&&doc.defaultView.history.state?.psNativeEditor?.anchor===anchor;
       const g={hits:0,valid:false,current,stop:()=>el.removeEventListener('click',listen,true)};
       function listen(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&el.isConnected&&!el.disabled&&current();}
       el.addEventListener('click',listen,true);return g;
      },data.anchor);
      sent.clear();acked.clear();proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
      labelPhase='retry';stage='stock-main-zone-label-return';await operate(retry);
      await section.getByRole('heading',{name:'Direct Fixture Zone · HA-Labelzuordnung',exact:true}).waitFor();await check();
      assert(await labelClicked(labelRetryGesture)&&proofReady()&&labelOffAck.size===4);
      assert.deepEqual(await appFrame.evaluate(()=>[location.hash,history.state?.psNativeEditor]),['#ps-native-editor',{anchor:data.anchor}]);
      const freshSearch=section.getByRole('searchbox',{name:'Entität suchen',exact:true});await freshSearch.fill(zoneLabelEntity);
      const freshItem=section.locator('ul[aria-label="Aktuell lesbare HA-Entitäten"] > li');
      assert.equal(await freshItem.count(),1);assert(await freshItem.getByText('Dieser Zone direkt zugeordnet',{exact:true}).isVisible());
      const fresh=freshItem.getByRole('button',{name:'HA-Original · Labels verwalten: '+zoneLabelName+' ('+zoneLabelEntity+')',exact:true});
      assert(await fresh.isVisible()&&await fresh.isEnabled());
      assert(await fresh.evaluate((el,g)=>el!==g.el&&!g.el.isConnected,gesture));
      assert(await owner.evaluate(v=>v.url===location.href&&v.requests.length===1&&!history.state?.dialog&&!history.state?.dialogData));
      labelPhase='returned';
     }
    }finally{
     if(gesture){await release(gesture);gesture=null;}
     await release(labelSettingsGesture);await release(labelSaveGesture);await release(labelRetryGesture);
     await owner.evaluate(v=>v.stop());
    }
   }

   if(dailyMedia){
    const m=mediaProof,brain=mediaBrain,anchor=data.anchor,panel=frame.locator('.ps-stock-brain-renderer > .brain-panel[data-brain-layout="primary"]');
    const verifyOwner=async()=>{
     assert(await currentOwner()&&await physical(appFrame)&&proofReady()&&!denied.length);
     await check();
     if(brain)assert.equal(await currentFullLevel(appFrame),'zone');else await checkSummary();
    };
    if(brain){
     stage='stock-media-zone';
     if(await menu.getAttribute('aria-expanded')==='false')await operate(menu);
     await operate(sidebar.locator('#ps-main-navigation > a[href="#ps-native-brain"]'));
     await panel.getByRole('heading',{name:'Zonenkarte: Direct Fixture Zone',exact:true}).waitFor();
     const canvas=panel.locator('.brain-figure > canvas.brain-anatomy-underlay');await canvas.waitFor();
     const verified=await miniBrain.actualCurrentFrame(canvas,currentMiniView);
     miniBrain.exactSelectedBounds(currentMiniView,verified);assert.equal(verified.draws.length,1);
     assert.notEqual(verified.id,singletonMiniCanvasId);await verifyCurrentMiniAssets('full-overview');await verifyCurrentMiniAssets('full-zone');
    }
    const openPlayer=async(id,name)=>{
     const row=brain?frame.getByRole('region',{name:'Direkt zugeordnete Entität',exact:true}):selected.locator('li > details').filter({hasText:id});
     const opener=brain?panel.locator('[data-brain-inventory-entity="'+id+'"] > button'):row.locator(':scope > summary');
     await opener.waitFor();assert.equal(await opener.innerText(),name);
     const same=await opener.elementHandle();
     if(brain&&width===1280){await opener.focus();await opener.press('Enter');}else await operate(opener);
     if(brain)await row.getByRole('heading',{name,exact:true}).waitFor();
     assert.equal(await row.locator(brain?':scope > div > p:first-of-type':':scope > code').textContent(),id);
     const status=async state=>{
      const text=(brain?'':'Aktuell gemeldet: ')+(state==='playing'?'Wiedergabe':'Pausiert');
      const value=row.locator(brain?':scope > div > p:nth-of-type(2)':':scope > p:not([role])');
      await value.filter({hasText:text}).waitFor();assert.equal(await value.innerText(),text);
     };
     const original=row.getByRole('button',{name:'Original in Home Assistant öffnen'+(brain?'':': '+name),exact:true});
     const control=caption=>row.getByRole('group',{name:'Mediensteuerung: '+name,exact:true}).getByRole('button',{name:caption+': '+name,exact:true});
     await status(m.state);await original.waitFor();assert(await original.isEnabled());await verifyOwner();
     const close=async()=>{
      if(brain){
       await operate(row.getByRole('button',{name:'Details schließen',exact:true}));
       await appFrame.waitForFunction(el=>el.isConnected&&document.activeElement===el,same);
      }else await operate(opener);
      assert(await opener.evaluate((el,old)=>el===old&&el.isConnected,same));await same.dispose();
     };
     return {status,original,control,close};
    };
    const peer=await openPlayer(m.peer,'Direct Quiet Player');
    for(const name of ['Pause','Wiedergabe'])assert.equal(await frame.getByRole('button',{name:name+': Direct Quiet Player',exact:true}).count(),0);
    await peer.close();
    const player=await openPlayer(m.entity,m.name),original=player.original;
    const first=m.state==='playing'?'Pause':'Wiedergabe',after=first==='Pause'?'Wiedergabe':'Pause',action=player.control(first);
    await action.waitFor();assert(await action.isEnabled());assert.equal(await player.control(after).count(),0);
    await action.evaluate(el=>el.click()); // untrusted, no owner refresh or service
    await bounded(queue);await verifyOwner();assert.equal(posted,1);
    assert.deepEqual([writes,custom,denied],[[],[],[]]);assert(!serviceID&&!contextID&&!readID&&!helper);
    const release=async()=>{if(!gesture)return;try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}};
    const press=async(target,opening)=>{
     await verifyOwner();assert(await target.isEnabled());
     assert(await owner.evaluate((v,{m,opening,ctx,user})=>{
      const s=v.host.hass.states[m.entity],peer=v.host.hass.states[m.peer];
      const matches=(x,id,features)=>x.entity_id===id&&x.attributes.supported_features===features&&
       (m.platform==='sonos'?x.attributes.group_members?.length===1&&x.attributes.group_members[0]===id:
        x.attributes.device_class==='tv'&&x.attributes.group_members===undefined);
      if(!opening){v.peer=peer;v.url=location.href;}
      else if(s===v.sample||s.context.id!==ctx||s.context.user_id!==user||s.context.parent_id!==null)return false;
      v.sample=s;
      return !v.requests.length&&location.href===v.url&&!history.state?.dialog&&!history.state?.dialogData&&
       !new URL(v.url).searchParams.has('more-info-entity-id')&&matches(s,m.entity,m.features)&&s.state===(opening?m.after:m.state)&&
       peer===v.peer&&matches(peer,m.peer,m.peer_features)&&peer.state===m.state;
     },{m,opening,ctx:contextID,user:data.owner}));
     gesture=await target.evaluateHandle((el,{id,anchor,brain})=>{
      const parent=el.parentNode,row=el.closest(brain?'section.ps-stock-brain-info':'details'),zone=row.parentElement.closest('details');
      const current=()=>el.isConnected&&el.ownerDocument===document&&el.parentNode===parent&&row.contains(el)&&!row.hidden&&
       (brain?row.querySelector(':scope > div > p:first-of-type')?.textContent===id&&
         !!row.parentElement.querySelector('.ps-stock-brain-renderer>.brain-panel[data-brain-level="zone"]')&&
         location.hash==='#ps-native-brain'&&history.state?.psNativeSensor?.anchor===anchor:
        row.open&&zone?.open&&zone.contains(row)&&row.querySelector(':scope > code')?.textContent===id&&
         location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor&&history.state.psNativeZone.room===null);
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
      function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();}
      el.addEventListener('click',capture,true);return g;
     },{id:m.entity,anchor,brain});
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(target);assert(await gesture.evaluate(g=>g.hits===1&&g.valid===true));
    };
    try{
     stage='stock-main-media-action';await press(action,false);await bounded(serviceAck);
     await p.waitForFunction(({m,ctx})=>{const s=document.querySelector('home-assistant').hass.states[m.entity];return s?.state===m.after&&s.context.id===ctx;},{m,ctx:contextID});
     await player.status(m.after);await original.focus();await player.control(after).waitFor();
     assert(await player.control(after).isEnabled());assert.equal(await action.count(),0);assert(serviceID&&contextID&&proofReady());await release();
     stage='stock-main-media-original';await press(original,true);
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
     await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     await p.waitForFunction(({id,registry,uid,actor,ctx,expected})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog'),s=h.hass.states[id];
      return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id&&m._entry?.id===registry&&m._entry?.unique_id===uid&&
       s?.state===expected&&s.context.id===ctx&&s.context.user_id===actor;
     },{id:m.entity,registry:m.registry,uid:m.uid,actor:data.owner,ctx:contextID,expected:m.after});
     assert(helper&&readID&&entry&&proofReady());
     stage='stock-main-media-return';await operate(modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}));
     await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled,gesture);
     assert(await owner.evaluate((v,m)=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&!history.state?.dialog&&!history.state?.dialogData&&
      v.panel.shadowRoot.activeElement===v.frame&&v.host.hass.states[m.entity]===v.sample&&v.host.hass.states[m.peer]===v.peer,m));
     assert(await clicked());await player.status(m.after);await verifyOwner();assert.deepEqual(writes,['call_service']);await release();await player.close();
    }finally{try{await release();}finally{await owner.evaluate(v=>v.stop());}}
   }

   if(dailyVacuum){
    const row=selected.locator('li > details').filter({hasText:vacuumProof.entity}),summary=row.locator(':scope > summary');
    assert.equal(await row.count(),1);assert.equal(await summary.innerText(),vacuumProof.name);
    assert.equal(await selected.locator('code').filter({hasText:vacuumProof.peer}).count(),0,'unassigned peer is not a selected card');
    if(!await row.evaluate(el=>el.open))await operate(summary);
    const button=name=>row.getByRole('button',{name:name+': '+vacuumProof.name,exact:true});
    const start=button('Gerätereinigung starten · ohne Raumauswahl'),original=button('Original in Home Assistant öffnen');
    await start.waitFor();assert.equal(await start.count(),1);assert(await start.isEnabled());assert.equal(await original.count(),1);
    const readStatus=async(state)=>{
     await row.locator(':scope > p').filter({hasText:'Aktuell gemeldet: '+state}).waitFor();
     assert.deepEqual(await row.locator(':scope > dl > *').allTextContents(),['Akku','73 %']);
    };
    await readStatus('An der Station');await check();assert(await currentOwner()&&await physical(appFrame)&&proofReady());
    assert.equal(await button('Pausieren').count(),0);assert.equal(await button('Zur Ladestation').count(),0);
    assert.deepEqual([writes,custom,denied],[[],[],[]]);assert(!serviceID&&!contextID&&!readID&&!helper);
    const release=async()=>{if(!gesture)return;try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}};
    const press=async(target,state)=>{
     await target.waitFor();assert.equal(await target.count(),1);assert(await target.isEnabled()&&await physical(appFrame)&&proofReady());
     assert(await owner.evaluate((v,{id,peer,state,features})=>{
      v.sample=v.host.hass.states[id];v.url=location.href;
      const other=v.host.hass.states[peer];
      v.peer??=JSON.stringify([other.entity_id,other.state,other.context,other.last_updated,other.attributes.battery_level]);
      return !v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&!new URL(v.url).searchParams.has('more-info-entity-id')&&
       v.sample.state===state&&v.sample.attributes.supported_features===features&&v.sample.attributes.battery_level===73&&
       JSON.stringify([other.entity_id,other.state,other.context,other.last_updated,other.attributes.battery_level])===v.peer&&other.state==='docked'&&other.attributes.battery_level===61;
     },{id:vacuumProof.entity,peer:vacuumProof.peer,state,features:vacuumProof.features}));
     gesture=await target.evaluateHandle((el,{id,anchor})=>{
      const row=el.closest('details'),zone=row.parentElement.closest('details'),parent=el.parentNode,doc=el.ownerDocument;
      const current=()=>el.isConnected&&el.ownerDocument===doc&&el.parentNode===parent&&el.closest('details')===row&&row.open&&
       zone?.open&&zone.contains(row)&&row.querySelector(':scope > code')?.textContent===id&&
       location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor&&history.state.psNativeZone.room===null;
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
      function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();}
      el.addEventListener('click',capture,true);return g;
     },{id:vacuumProof.entity,anchor:data.anchor});
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     // Service readback may retire the old Start control before Playwright returns.
     // Exact current custody is checked in the wire gate, then retain only the observed trusted event.
     await operate(target);assert(await gesture.evaluate(g=>g.hits===1&&g.valid===true));
    };
    const readback=()=>owner.evaluate((v,{id,peer,ctx,user,features,opened})=>{
     const s=v.host.hass.states[id],other=v.host.hass.states[peer];
     return (opened?s===v.sample:s!==v.sample&&v.sample.context.id!==ctx)&&s.state==='cleaning'&&s.attributes.supported_features===features&&s.attributes.battery_level===73&&
      s.context.id===ctx&&s.context.user_id===user&&s.context.parent_id===null&&JSON.stringify([other.entity_id,other.state,other.context,other.last_updated,other.attributes.battery_level])===v.peer&&other.state==='docked';
    },{id:vacuumProof.entity,peer:vacuumProof.peer,ctx:contextID,user:data.owner,features:vacuumProof.features,opened:proofNumber===3});
    try{
     stage='stock-main-vacuum-start';await press(start,'docked');await bounded(serviceAck);
     await p.waitForFunction(({id,ctx})=>{const state=document.querySelector('home-assistant')?.hass?.states[id];return state?.state==='cleaning'&&state.context.id===ctx;},{id:vacuumProof.entity,ctx:contextID});
     await readStatus('Reinigt');
     // The ordinary control deliberately defers redraw while its old button
     // remains focused. Moving focus is not a second cleaning command.
     await original.focus();await button('Pausieren').waitFor();await button('Zur Ladestation').waitFor();
     assert.equal(await start.count(),0);assert(serviceID&&contextID&&proofReady()&&await readback());await release();await check();
     stage='stock-main-vacuum-original';await press(original,'cleaning');
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
     await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     await p.waitForFunction(({id,registry,uid,actor,ctx})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog'),s=h.hass.states[id];
      return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id&&m._entry?.id===registry&&m._entry?.unique_id===uid&&
       s?.state==='cleaning'&&s.context.id===ctx&&s.context.user_id===actor;
     },{id:vacuumProof.entity,registry:vacuumProof.registry,uid:vacuumProof.uid,actor:data.owner,ctx:contextID});
     assert(helper&&readID&&entry&&proofReady()&&await readback());
     stage='stock-main-vacuum-return';const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
     await dismiss.waitFor();await operate(dismiss);await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled&&g.el.getAttribute('aria-busy')==='false',gesture);
     assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&!history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
     assert(await clicked()&&await readback());await check();await readStatus('Reinigt');
     assert.deepEqual(writes,['call_service']);
    }finally{try{await release();}finally{await owner.evaluate(v=>v.stop());}}
   }

   if(dailyFan){
    const row=selected.locator('li > details').filter({hasText:fanProof.entity}),summary=row.locator(':scope > summary');
    assert.equal(await row.count(),1);assert.equal(await summary.innerText(),fanProof.name);
    if(!await row.evaluate(el=>el.open))await operate(summary);
    const slider=row.getByRole('slider',{name:'Lüftergeschwindigkeit: '+fanProof.name,exact:true});
    const notice=row.locator('.ps-direct-media-controls > p[role="status"]');
    const original=row.getByRole('button',{name:'Original in Home Assistant öffnen: '+fanProof.name,exact:true});
    await slider.waitFor();assert.equal(await slider.count(),1);assert.equal(await slider.inputValue(),'40');
    assert.equal(await original.count(),1);await check();await checkSummary();
    const anchored=await slider.elementHandle();assert(anchored);
    const release=async()=>{
     if(!gesture)return;
     try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}
    };
    const reported=async(a,expected,percentage)=>{
     assert(typeof a.context==='string'&&a.context);
     const visible=await p.waitForFunction(({id,context,state,percentage})=>{
      const s=document.querySelector('home-assistant')?.hass?.states?.[id];
      return s?.context?.id===context&&s.state===state&&s.attributes.supported_features===1&&
       (percentage===null?!Object.hasOwn(s.attributes,'percentage')&&!Object.hasOwn(s.attributes,'percentage_step'):
        s.attributes.percentage===percentage&&s.attributes.percentage_step===20);
     },{id:fanProof.entity,context:a.context,state:expected,percentage});
     await visible.dispose();
     assert(await currentOwner()&&await physical(appFrame));
    };
    const awaitOldNeutral=async()=>{
     const state=await appFrame.waitForFunction(el=>{
      const host=el.closest('.ps-direct-media-controls'),p=host?.querySelector(':scope > p[role="status"]');
      return el.isConnected&&el.ownerDocument===document&&el===document.activeElement&&!el.disabled&&
       el.getAttribute('aria-disabled')==='true'&&p?.hidden===false&&p.textContent==='Bedienung derzeit nicht verfügbar.';
     },anchored,{timeout:5000});
     await state.dispose();assert.equal(await slider.count(),1);assert(await slider.evaluate((el,old)=>el===old,anchored));
     assert(await notice.isVisible());
    };
    let staleReceipt;
    try{
     stage='stock-main-fan-availability';
     await anchored.focus();assert(await anchored.evaluate(el=>el===document.activeElement&&!el.disabled&&el.value==='40'));
     assert(!serviceID&&!contextID&&proofNumber===1&&proofReady()&&!writes.length&&!custom.length);
     core.send({operation:'fan-unavailable'});const lost=await core.receive(5000);
     assert(editorExact(lost,['phase','context','state'])&&lost.phase==='unavailable'&&lost.state==='unavailable');
     await reported(lost,'unavailable',null);await awaitOldNeutral();
     core.send({operation:'fan-restore'});const restored=await core.receive(5000);
     assert(editorExact(restored,['phase','context','state','percentage'])&&restored.phase==='restored'&&restored.state==='on'&&restored.percentage===40&&restored.context!==lost.context);
     await reported(restored,'on',40);await awaitOldNeutral();
     // A real, trusted native range keyboard event on the retained old
     // focus must be observed but produce no owner attestation or service.
     staleReceipt=await anchored.evaluateHandle((el,{id,anchor})=>{
      const row=el.closest('details'),parent=el.parentNode,doc=el.ownerDocument;
      const g={hits:0,valid:false,stop:()=>el.removeEventListener('change',capture,true)};
      function capture(e){
       g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&el.parentNode===parent&&
        el.ownerDocument===doc&&el===doc.activeElement&&row.open&&row.querySelector(':scope > code')?.textContent===id&&
        doc.location.hash==='#ps-native-zones'&&doc.defaultView.history.state?.psNativeZone?.anchor===anchor&&
        el.getAttribute('aria-disabled')==='true'&&!el.disabled&&el.valueAsNumber===100;
      }
      el.addEventListener('change',capture,true);return g;
     },{id:fanProof.entity,anchor:data.anchor});
     await anchored.press('End');
     assert(await staleReceipt.evaluate(g=>g.hits===1&&g.valid===true));await bounded(queue);
     assert(proofNumber===1&&posted===1&&!serviceID&&!contextID&&!writes.length&&!denied.length&&proofReady());
     core.send({operation:'fan-stale-check'});const stale=await core.receive(5000);
     assert.deepEqual(stale,{phase:'stale-denied',context:restored.context,state:'on',percentage:40});
     await reported(stale,'on',40);await awaitOldNeutral();
     // No DOM injection or stale event simulation. Real keyboard traversal
     // ends the focus deferral and permits the existing fresh control.
     await anchored.press('Tab');
     const detached=await appFrame.waitForFunction(el=>!el.isConnected&&document.activeElement!==el,anchored,{timeout:5000});
     await detached.dispose();await slider.waitFor();assert.equal(await slider.count(),1);
     assert(await slider.evaluate((el,old)=>el!==old&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&el.valueAsNumber===40,anchored));
     assert(!(await notice.isVisible()));
     stage='stock-main-fan-speed';
     assert(await owner.evaluate((v,{id,context})=>{
      v.sample=v.host.hass.states[id];v.url=location.href;
      return v.sample.state==='on'&&v.sample.attributes.percentage===40&&v.sample.context.id===context&&
       v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData;
     },{id:fanProof.entity,context:restored.context}));
     gesture=await slider.evaluateHandle((el,{id,anchor})=>{
      const row=el.closest('details'),zone=row.parentElement.closest('details'),parent=el.parentNode;
      const current=()=>el.isConnected&&el.ownerDocument===document&&el.parentNode===parent&&el.closest('details')===row&&
       row.open&&zone.open&&zone.contains(row)&&row.querySelector(':scope > code').textContent===id&&
       zone.querySelector(':scope > summary > [data-ps-stock-zone-title="true"]')?.innerText==='Direct Fixture Zone · Anwesend'&&
       location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor&&el.valueAsNumber===100;
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('change',capture,true)};
      function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&
       !el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();}
      el.addEventListener('change',capture,true);return g;
     },{id:fanProof.entity,anchor:data.anchor});
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await slider.press('End');
     assert(await gesture.evaluate(g=>g.hits===1&&g.valid===true));await bounded(serviceAck);
     await reported({context:contextID},'on',100);
     const actedRange=await gesture.evaluateHandle(g=>g.el);
     try{
      const newRange=await appFrame.waitForFunction(({id,old})=>{
       const row=[...document.querySelectorAll('li > details[open]')].find(x=>x.querySelector(':scope > code')?.textContent===id);
       const input=row?.querySelector('input[type="range"]');
       return input&&input!==old&&input.isConnected&&!input.disabled&&input.valueAsNumber===100;
      },{id:fanProof.entity,old:actedRange},{timeout:5000});
      await newRange.dispose();
     }finally{await actedRange.dispose();}
     assert(serviceID&&contextID&&proofReady()&&await gesture.evaluate(g=>g.hits===1&&g.valid===true));
     const readback=()=>owner.evaluate((v,{id,ctx,user,opened})=>{
      const sample=v.host.hass.states[id];
      return (opened?sample===v.sample:sample!==v.sample&&v.sample.context.id!==ctx)&&sample.state==='on'&&
       sample.attributes.percentage===100&&sample.attributes.percentage_step===20&&sample.attributes.supported_features===1&&
       sample.context.id===ctx&&sample.context.user_id===user&&sample.context.parent_id===null;
     },{id:fanProof.entity,ctx:contextID,user:data.owner,opened:proofNumber===3});
     assert(await readback());await check();await checkSummary();await release();
     stage='stock-main-fan-original';
     assert(await owner.evaluate((v,{id,context})=>{
      v.sample=v.host.hass.states[id];v.url=location.href;
      return v.sample.context.id===context&&v.sample.attributes.percentage===100&&v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData;
     },{id:fanProof.entity,context:contextID}));
     gesture=await original.evaluateHandle((el,{id,anchor})=>{
      const row=el.closest('details'),zone=row.parentElement.closest('details'),parent=el.parentNode;
      const current=()=>el.isConnected&&el.ownerDocument===document&&el.parentNode===parent&&el.closest('details')===row&&
       row.open&&zone.open&&zone.contains(row)&&row.querySelector(':scope > code').textContent===id&&
       location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor;
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
      function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&
       !el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();}
      el.addEventListener('click',capture,true);return g;
     },{id:fanProof.entity,anchor:data.anchor});
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(original);assert(await clicked());
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]'),nativeFan=modal.locator('more-info-fan');
     await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     await nativeFan.waitFor();assert.equal(await nativeFan.count(),1);await nativeFan.locator('ha-state-control-fan-speed').waitFor();
     assert(await nativeFan.evaluate((el,id)=>el.isConnected&&el.stateObj?.entity_id===id&&el.stateObj.state==='on'&&
      el.stateObj.attributes.percentage===100&&el.stateObj.attributes.supported_features===1,fanProof.entity));
     await p.waitForFunction(({id,key,registry,actor})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog');
      return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id&&m._entry?.id===registry&&m._entry?.unique_id===key&&
       h.hass.user.id===actor&&h.hass.user.is_admin===true;
     },{id:fanProof.entity,key:fanProof.uid,registry:fanProof.registry,actor:data.owner});
     assert(helper&&readID&&entry&&proofReady()&&await clicked()&&await readback());
     const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
     await dismiss.waitFor();await operate(dismiss);await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled&&g.el.getAttribute('aria-busy')==='false',gesture);
     assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&
      !history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
     assert(await clicked()&&await readback());await check();await checkSummary();
     assert.equal(fanAssets.size,fanPins.size);
     for(const a of fanAssets.values()){
      assert(a.delivery&&a.req.frame()===appFrame);await bounded(a.delivery);
      const response=await a.req.response();assert(response?.request()===a.req&&response.status()===200&&response.frame()===appFrame);
      const body=await response.body();assert.equal(body.length,a.pin.bytes);assert.equal(require('node:crypto').createHash('sha256').update(body).digest('hex'),a.pin.sha256);
     }
    }finally{
     if(staleReceipt){try{await staleReceipt.evaluate(g=>g.stop());}finally{await staleReceipt.dispose();}}
     try{await release();}finally{await anchored.dispose();await owner.evaluate(v=>v.stop());}
    }
   }
   if(dailyClimate){
    const row=selected.locator('li > details').filter({hasText:climateProof.entity}),summary=row.locator(':scope > summary');
    assert.equal(await row.count(),1);assert.equal(await summary.innerText(),climateProof.name);
    if(!await row.evaluate(el=>el.open))await operate(summary);
    const plus=row.getByRole('button',{name:'Solltemperatur erhöhen: '+climateProof.name,exact:true});
    const minus=row.getByRole('button',{name:'Solltemperatur senken: '+climateProof.name,exact:true});
    const original=row.getByRole('button',{name:'Original in Home Assistant öffnen: '+climateProof.name,exact:true});
    const target=expected=>row.locator('.ps-direct-media-controls').getByText('Soll '+String(expected).replace('.',',')+' °C',{exact:true});
    const labels=async expected=>{
     const heldCard=await row.elementHandle();assert(heldCard);
     try{
      await target(expected).waitFor();assert.equal(await target(expected).count(),1);
      assert.equal(await plus.count(),1);assert.equal(await minus.count(),1);assert.equal(await original.count(),1);
      const readings=row.locator(':scope > dl');assert(await readings.getByText('Isttemperatur',{exact:true}).isVisible());
      assert(await readings.getByText('19.5 °C',{exact:true}).isVisible());
      assert(await readings.getByText('Solltemperatur',{exact:true}).isVisible());
      await waitCurrentClimateReportedTarget(readings,expected);
      assert(await row.evaluate((el,{prior,id,anchor})=>el===prior&&el.isConnected&&el.ownerDocument===document&&el.open===true&&
       el.querySelector(':scope > code')?.textContent===id&&location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor,
       {prior:heldCard,id:climateProof.entity,anchor:data.anchor}));
      assert(await physical(appFrame)&&proofReady()&&await target(expected).isVisible());
      assert(await row.getByText('Aktuell gemeldet: Modus: Heizen',{exact:true}).isVisible());
     }finally{await heldCard.dispose();}
    };
    await plus.waitFor();await labels(21);assert(await plus.isEnabled()&&await minus.isEnabled());await check();await checkSummary();
    const release=async()=>{
     if(!gesture)return;
     try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}
    };
    const bind=async(button,opening)=>{
     assert(await owner.evaluate((v,{id,expected,ctx})=>{
      v.sample=v.host.hass.states[id];v.url=location.href;
      return v.sample.state==='heat'&&v.sample.attributes.temperature===expected&&v.sample.attributes.current_temperature===19.5&&
       v.sample.attributes.target_temp_step===.5&&v.sample.attributes.temperature_unit==='°C'&&v.sample.attributes.supported_features===1&&
       v.sample.context.id===ctx&&v.requests.length===0&&!history.state?.dialog&&!history.state?.dialogData;
     },{id:climateProof.entity,expected:opening?21.5:21,ctx:opening?contextID:climateProof.initial_context}));
     gesture=await button.evaluateHandle((el,{id,anchor})=>{
      const row=el.closest('details'),zone=row.parentElement.closest('details'),parent=el.parentNode;
      const current=()=>el.isConnected&&el.ownerDocument===document&&el.parentNode===parent&&el.closest('details')===row&&
       row.open&&zone.open&&zone.contains(row)&&row.querySelector(':scope > code')?.textContent===id&&
       location.hash==='#ps-native-zones'&&history.state?.psNativeZone?.anchor===anchor;
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
      function capture(e){g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&
       !el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();}
      el.addEventListener('click',capture,true);return g;
     },{id:climateProof.entity,anchor:data.anchor});
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(button);assert(await clicked());
    };
    const readback=()=>owner.evaluate((v,{id,ctx,user,opened})=>{
     const sample=v.host.hass.states[id];
     return (opened?sample===v.sample:sample!==v.sample&&v.sample.context.id!==ctx)&&sample.state==='heat'&&
      sample.attributes.temperature===21.5&&sample.attributes.current_temperature===19.5&&sample.attributes.target_temp_step===.5&&
      sample.attributes.temperature_unit==='°C'&&sample.attributes.hvac_action==='heating'&&sample.attributes.supported_features===1&&
      sample.context.id===ctx&&sample.context.user_id===user&&sample.context.parent_id===null;
    },{id:climateProof.entity,ctx:contextID,user:data.owner,opened:proofNumber===3});
    try{
     stage='stock-main-climate-plus';await bind(plus,false);await bounded(serviceAck);
     await p.waitForFunction(({id,ctx})=>{
      const sample=document.querySelector('home-assistant')?.hass?.states?.[id];return sample?.state==='heat'&&
       sample.context.id===ctx&&sample.attributes.temperature===21.5&&sample.attributes.current_temperature===19.5;
     },{id:climateProof.entity,ctx:contextID});
     await labels(21.5);await check();await checkSummary();assert(serviceID&&contextID&&proofReady()&&await clicked()&&await readback());await release();
     stage='stock-main-climate-original';await bind(original,true);
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
     await dialog.waitFor({state:'attached'});await modal.locator('ha-more-info-info').waitFor();
     await p.waitForFunction(({id,key,registry,actor})=>{
      const h=document.querySelector('home-assistant'),m=h.shadowRoot.querySelector('ha-more-info-dialog');
      return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id&&m._entry?.id===registry&&m._entry?.unique_id===key&&
       h.hass.user.id===actor&&h.hass.user.is_admin===true;
     },{id:climateProof.entity,key:climateProof.uid,registry:climateProof.registry,actor:data.owner});
     assert(helper&&readID&&entry&&proofReady()&&await clicked()&&await readback());
     const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
     await dismiss.waitFor();await operate(dismiss);await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled&&g.el.getAttribute('aria-busy')==='false',gesture);
     assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&
      !history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
     assert(await clicked()&&await readback());await labels(21.5);await check();await checkSummary();
    }finally{try{await release();}finally{await owner.evaluate(v=>v.stop());}}
   }
   if(oneLight){
    const light=selected.locator('li > details[open]').filter({hasText:data.light});
    const button=name=>light.getByRole('button',{name:name+': Direct Fixture Light',exact:true});
    const release=async()=>{
     if(!gesture)return;
     try{await gesture.evaluate(g=>g.stop());}finally{await gesture.dispose();gesture=null;}
    };
    const press=async(name,state)=>{
     const target=button(name);await target.waitFor();assert.equal(await target.count(),1);await checkSummary(state);
     assert(await physical(appFrame)&&proofReady()&&denied.length===0);
     assert(await owner.evaluate((v,{id,state})=>{
      v.sample=v.host.hass.states[id];v.url=location.href;
      return !v.requests.length&&!history.state?.dialog&&!history.state?.dialogData&&
       !new URL(v.url).searchParams.has('more-info-entity-id')&&v.sample.state===state;
     },{id:data.light,state}));
     gesture=await target.evaluateHandle((el,id)=>{
      const row=el.closest('details'),zone=row.parentElement.closest('details');
      const current=()=>el.isConnected&&el.ownerDocument===document&&el.closest('details')===row&&row.open&&
       zone.open&&zone.contains(row)&&row.querySelector(':scope > code').textContent===id&&
       zone.querySelector(':scope > summary > [data-ps-stock-zone-title="true"]')?.innerText==='Direct Fixture Zone · Anwesend';
      const g={el,current,hits:0,valid:false,stop:()=>el.removeEventListener('click',capture,true)};
      function capture(e){
       g.hits++;g.valid=e.isTrusted&&e.currentTarget===el&&e.composedPath().includes(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&current();
      }
      el.addEventListener('click',capture,true);return g;
     },data.light);
     proofNumber++;postRequest=appActor=null;attested=actorConfirmed=postFulfilled=postResponse=postDone=false;
     await operate(target);assert(await clicked());
    };
    try{
     stage='stock-main-light';
     await press('Licht einschalten','off');await bounded(serviceAck);
     await p.waitForFunction(id=>document.querySelector('home-assistant').hass.states[id]?.state==='on',data.light);
     await button('Licht ausschalten').waitFor();
     await light.locator(':scope > p:not([role])').filter({hasText:/^Aktuell gemeldet: Ein$/}).waitFor();
     await check('on');await checkSummary('on');assert(serviceID&&contextID&&proofReady()&&await clicked());
     const readback=()=>owner.evaluate((v,{id,ctx,user,opened})=>{
      const s=v.host.hass.states[id];
      return (opened?s===v.sample:s!==v.sample&&v.sample.context.id!==ctx)&&s.state==='on'&&
       s.context.id===ctx&&s.context.user_id===user&&s.context.parent_id===null;
     },{id:data.light,ctx:contextID,user:data.owner,opened:proofNumber===3});
     assert(await readback());await release();
     stage='stock-main-original';
     await press('Original in Home Assistant öffnen','on');
     const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
     await dialog.waitFor({state:'attached'});
     await modal.locator('ha-more-info-info').waitFor();
     const toggle=modal.locator('ha-state-control-toggle ha-control-switch').getByRole('switch');
     await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'true');
     await p.waitForFunction(id=>{
      const m=document.querySelector('home-assistant').shadowRoot.querySelector('ha-more-info-dialog');
      return (m?._entityId??m?.entityId)===id&&m._entry?.entity_id===id;
     },data.light);
     assert(helper&&readID&&entry&&proofReady()&&await readback());await check('on');
     stage='stock-main-return';
     const dismiss=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true});
     await dismiss.waitFor();await operate(dismiss);await dialog.waitFor({state:'detached'});
     await appFrame.waitForFunction(g=>g.current()&&g.el===document.activeElement&&!g.el.disabled&&
      g.el.getAttribute('aria-busy')==='false',gesture);
     assert(await owner.evaluate(v=>v.requests.length===1&&v.requests[0]&&v.url===location.href&&
      !history.state?.dialog&&!history.state?.dialogData&&v.panel.shadowRoot.activeElement===v.frame));
     assert(await clicked()&&await readback());await check('on');await checkSummary('on');
    }finally{
     try{await release();}finally{await owner.evaluate(v=>v.stop());}
    }
   }
   }
   await held.dispose();
   stage='stock-main-audit';assert.equal(c.pages().length,1);await bounded(queue);
   const counts=hueDevice?{proofs:3,watches:8,lists:2,offs:4}:editorCase?editorCounts(editorCase):zoneLabelMode?{proofs:zoneLabelSave?3:2,watches:zoneLabelSave?8:4,lists:zoneLabelSave?2:1,offs:zoneLabelSave?8:4}:null;
   const proofs=counts?counts.proofs:hueCheckMode?4:hueScene?3:afterrunMode?3:roleRevocation?2:zoneBConditionOriginal?4:zoneBJourney?journeyProofs:actionService||m5?3:brainOriginal||observationMode?2:1;
   if(m5){
    assert(!helper&&!readID&&!serviceID&&!contextID&&!gesture&&m5.done===3&&m5.wires.size===3);
    assert.equal(effectAssets.size,m5.modules.size);
    await bounded(Promise.all([...effectAssets.values()].map(async entry=>{
     assert(entry.delivery&&await entry.finished);await entry.delivery;
     const response=await entry.req.response();
     assert(entry.req.frame()===appFrame&&response?.request()===entry.req&&response.status()===200&&
      response.frame()===appFrame&&m5.hash(await response.body())===entry.sha);
    })));
    assert(await physical(appFrame));assert(await owner.evaluate(v=>{v.stop();return v.requests.length===0;}));
    assert.deepEqual(consoleEvidence,{typeError:0,referenceError:0,otherError:0,failedHostCheck:0});
   }
   if(currentMiniStock){
    await verifyCurrentMiniAssets('mini');
    if(m5||mediaBrain){await verifyCurrentMiniAssets('full-overview');await verifyCurrentMiniAssets('full-zone');}
    const observationReturned=!!observationMode&&observationMode!=='--zone-observation-no-profile';
    if(observationReturned){
     assert(observationReturnBasis()&&Number.isSafeInteger(observationReturnMiniCanvasId)&&observationReturnMiniCanvasId>0&&observationReturnMiniCanvasId!==singletonMiniCanvasId);
     await verifyCurrentMiniAssets('observation-return-mini');
    }else assert(!observationReturnArmed&&observationReturnMiniCanvasId===null);
    if(hueDevice){assert(deviceTerminal&&Number.isSafeInteger(deviceReturnCanvasId)&&deviceReturnCanvasId>0);await verifyCurrentMiniAssets(deviceReturnMini);}
    assert(Number.isSafeInteger(singletonMiniCanvasId)&&singletonMiniCanvasId>0);
    assert.deepEqual([...new Set([...currentMiniCounts.keys()].map(key=>key.split('|')[0]))].sort(),
     hueDevice?[deviceReturnMini,'mini']:m5||mediaBrain?['full-overview','full-zone','mini']:observationReturned?['mini','observation-return-mini']:['mini']);
    console.log('STOCK_CURRENT_SINGLETON_MINI '+JSON.stringify({anchor:data.anchor,root:currentMiniRootReceipt.id,mask:8191,selectedDraw:[4,5123,204930,0],miniCanvas:singletonMiniCanvasId,
     ...(observationMode?{observationMode,observationReturnMiniCanvasId}:{}),phases:[...currentMiniCounts]}));
   }
   assert.equal(proofNumber,proofs);
   if(roleRevocation)assert(roleTerminal&&roleRefusal&&roleCore&&!actorConfirmed&&roleOffAcks.size===4&&roleOffIds.size===4&&attested&&posted===2&&!actorRequests.size);
   else if(hueCheckMode===hueCheckFixture.revoked){
    assert(hueRoleRefused&&hueRoleCore&&hueFinalAnswer==='revoked'&&!actorConfirmed&&hueOffs.size===4&&hueOffAcks.size===4&&attested&&posted===4&&!actorRequests.size);
   }else assert(proofReady());
   assert(postRequest&&postFulfilled&&postResponse&&postDone&&postRequest.frame()===appFrame);
   assert(hostOps.size===3&&hostAck.size===3&&winter&&!checking);
   closing=true;
   await bounded(c.close());await owner.dispose();
   assert.deepEqual([sockets,authFrames,tokens,loginSteps,authRequests,popups,inventoryReads,historyReads],[1,1,1,2,0,0,0,0]);
   assert.equal(actorRequests.size,0);assert(mocks.includes('supervisor/ingress/info'));
   assert.deepEqual([denied,writes,custom,customResults],[[],zoneLabelSave?['config/entity_registry/update']:actionService||hueScene?['call_service']:[],[],[]]);assert.equal(consoleEvidence.failedHostCheck,0);
   const {ping=0,'supervisor/ingress/validate_session':keepalive=0,unsubscribe_events:off=0,...reads}=traffic.frame;
   assert.deepEqual(reads,{'auth/current_user':proofs+Number(hueCheckMode===hueCheckFixture.positive||hueCheckMode===hueCheckFixture.revoked),subscribe_events:counts?counts.watches:4,...Object.fromEntries(lists.map(k=>[k,counts?counts.lists:1])),...(m5?Object.fromEntries(m5.reads.map(k=>[k,1])):{}),...(zoneBConditionOriginal?Object.fromEntries(conditionReader.types.map(k=>[k,1])):{}),...(afterrunMode?Object.fromEntries(afterrunReader.types.map(k=>[k,1])):{}),...(observationMode&&observationMode!=='--zone-observation-no-profile'?{'history/history_during_period':1}:{})});
   assert.equal(off,offs.size);if(roleRevocation||hueCheckMode===hueCheckFixture.revoked)assert.equal(off,4);
   if(hueDevice)assert(deviceTerminal&&deviceLedger.complete()&&off<=4);
   if(zoneLabelMode){
    assert.equal(off,counts.offs);assert.equal(labelHostEvents.size,1);assert.equal(labelHostAck.size,1);assert(labelOriginal&&labelPreviousEntry&&helper&&labelResults.size===labelOps.size);
    assert.deepEqual([...labelOps.values()].filter(x=>x==='context-list'||x==='context-watch').sort(),['context-list','context-watch']);
    assert.equal([...labelOps.values()].filter(x=>x==='entry').length,1);
    if(zoneLabelSave)assert(labelPhase==='returned'&&labelWriteAck&&labelAppEvent&&labelHostEvent&&labelRefresh&&labelOffAck.size===4);
    else assert(labelPhase==='close'&&labelWrite===null&&!labelRegistryEvent&&!labelOffs.size&&!labelRefresh);
    console.log('STOCK_LABEL_PROOF '+JSON.stringify({mode:zoneLabelMode,entry:1,contextList:1,contextWatch:1,contextOff:[...labelOps.values()].filter(x=>x==='context-off').length,save:Number(labelWrite!==null),saveAck:Number(labelWriteAck),parentEvent:Number(labelHostEvent),appEvent:Number(labelAppEvent),displayRefresh:Number(labelRefresh),oldWatchOffs:labelOffAck.size,selectedReturn:zoneLabelSave,proofs:proofNumber}));
   }
   if(editorCase){
    assert.equal(off,counts.offs);assert.equal([...editorWire.values()].filter(v=>v.phase==='original').length,1);
    assert.equal(editorResults.size,editorWire.size);assert.equal(Number(!!moduleRequest)+Number(!!returnedModule),counts.moduleReads);
    assert(editorCase.edit?editorPhase==='returned'&&editorOffAck.size===4&&!!editorConfig&&!!editorChunk:editorPhase==='app'&&!editorConfig&&!editorChunk&&!editorOffs.size);
   }
   console.log('Stock WS counts '+JSON.stringify({hostBeforeFrame:traffic.host,afterFrame:reads,ping,keepalive,off}));
   assert.deepEqual(httpEvidence,Array.from({length:proofs},()=>({kind:'attestation',status:200,receipt:'available'})));
   if(observationMode)stage='observation-app-audit';
   app.send({operation:'audit'});const appAudit=await app.receive(5000);
   if(observationMode){
    const count=observationMode==='--zone-observation'?2:1;
    const background=appAudit.audit?.background_history;
    assert(Number.isSafeInteger(background)&&background>=0);
    assert.deepEqual(appAudit,{audit:{attest:proofs,inventory:0,history:0,owner_checks:proofs+count*2,observation_inspect:count,service_history:0,background_history:background},observation_local_unchanged:true});
    assert.equal(observationLocalRequests.length,count);assert.equal(observationLocalReplies.length,count);
    assert.equal(observationHistoryReceipt,observationMode!=='--zone-observation-no-profile');assert(!observationRelease&&observationAsset);
    console.log('STOCK_ZONE_OBSERVATION_BACKGROUND '+JSON.stringify({reads:background}));
    console.log('STOCK_ZONE_OBSERVATION '+JSON.stringify({mode:observationMode,history:Number(observationHistoryReceipt),local_inspects:count,local_unchanged:true,stale_denied:observationMode==='--zone-observation-stale'}));
   }else assert.deepEqual(appAudit.audit,{attest:proofs,inventory:0,history:0,owner_checks:proofs});
   if(observationMode)stage='observation-core-audit';
   core.send({operation:'audit'});const actual=await core.receive(5000);
   assert.deepEqual(actual,{audit:{services:m5||hueScene?2:actionService?1:0,registry:zoneLabelSave?1:0},registry_unchanged:true,native_absent:true,
    light_unchanged:!oneLight,temperature_unchanged:true,...((rulesScenes||zoneBJourney)&&!hueScene?{rules_scenes_unchanged:true}:{}),...(zoneBJourney?{zone_b_journey_unchanged:true}:{}),...(zoneBConditionOriginal?{zone_b_condition_unchanged:{trace_count:0,automation_events:0,rule_current:0,last_triggered:null}}:{}),...(houseShared?{house_shared_unchanged:true}:{}),...(rulesCurrent&&!hueScene?{rules_current_unchanged:true}:{}),...(editorCase?{editor_yaml_unchanged:true}:{}),...(oneLight?{light_context:contextID,light_actor:data.owner,light_state:'on'}:{}),
    ...(dailyFan?{fan_context:contextID,fan_actor:data.owner,fan_state:'on',fan_percentage:100,fan_availability_transitions:2,fan_registry_unchanged:true}:{}),
    ...(dailyClimate?{climate_context:contextID,climate_actor:data.owner,climate_state:'heat',climate_target:21.5,climate_actual:19.5,climate_registry_unchanged:true}:{}),
    ...(dailyMedia?{media_context:contextID,media_actor:data.owner,media_state:mediaProof.after,media_registry_unchanged:true,media_peer_unchanged:true}:{}),
    ...(dailyVacuum?{vacuum_context:contextID,vacuum_actor:data.owner,vacuum_state:'cleaning',vacuum_battery:73,vacuum_registry_unchanged:true,vacuum_peer_unchanged:true}:{}),
    ...(m5?{effect:m5.seed,withdrawn:m5.domain==='light'?'context':'timer.finished'}:{}),
    ...(hueDevice?{device_hue:{target:hueTarget,peer:huePeer,devices_distinct:true,registry_states_unchanged:true,
     device_registry_unchanged:true,transport_requests:0,stock_service_calls:0}}:{}),
    ...(hueScene?{scene_hue:{context:hueContext,actor:data.owner,scene,target:hueTarget,target_state:'on',peer_unchanged:true,
     registry_unchanged:true,inert_transport_puts:1,stock_service_calls:2,physical_effect_claimed:false}}:{}),
    ...(hueCheckMode?{hue_aftercheck:{state_sha256:hueStateReceipt.upstreamSHA,peer_unchanged:true,
     role_events:Number(hueCheckMode===hueCheckFixture.revoked),first_owner_unchanged:true}}:{}),
    ...(roleRevocation?{role_revoked:{actor:data.owner,is_admin:false,is_owner:false,group:'system-read-only',
     role_events:1,first_owner_unchanged:true,registry_states_unchanged:true}}:{}),
    ...(m3?{brain_roster_unchanged:true,brain_states_unchanged:true}:{}),...(houseOverview?{house_order_unchanged:true}:{}),...(observationMode?{zone_observation_unchanged:true}:{}),...(directStyxMenu?{styx_fixture_unchanged:true}:{}),...(afterrunMode?{afterrun_unchanged:true,trace_count:0,automation_events:0,timer_events:0}:{}),
    ...(zoneLabelMode?{zone_label:{entity:zoneLabelEntity,registry:labelProof.registry,state:'off',labels:zoneLabelSave?[zoneLabelKeep,zoneLabelTag]:[zoneLabelKeep],
     one_registry_event:zoneLabelSave,all_other_entries_unchanged:true}}:{})});
   if(hueCheckMode){
    assert(hueTerminal&&hueStateReceipt&&hueStateDelivered&&actual.hue_aftercheck.state_sha256===hueStateReceipt.upstreamSHA&&actual.audit.services===2&&actual.audit.registry===0);
    assert.equal(hueFinalAnswer,hueCheckMode===hueCheckFixture.positive?'admin':hueCheckMode===hueCheckFixture.revoked?'revoked':null);
   }
   if(zoneBConditionOriginal)assert(conditionTerminal&&conditionReader.done===3&&conditionReader.wires.size===3&&actual.audit.services===0&&actual.audit.registry===0);
   if(afterrunMode)assert(afterrunTerminal&&afterrunReader.done===3&&afterrunReader.wires.size===3&&actual.afterrun_unchanged&&actual.audit.services===0&&actual.audit.registry===0);
   if(directStyxMenu){assert(styxReceipt&&styxModuleRequest&&styxRegistryAccepted&&actual.styx_fixture_unchanged===true&&actual.audit.services===0&&actual.audit.registry===0);console.log('DIRECT_STYX_MENU '+JSON.stringify(styxReceipt));}
   if(directAuthContract){assert(authContractReceipt&&authFaultAttempts===1&&proofNumber===1&&actual.audit.services===0&&actual.audit.registry===0);
    console.log('DIRECT_AUTH_CONTRACT '+JSON.stringify(authContractReceipt));}
   if(houseShared)assert(houseTerminal&&actual.house_shared_unchanged&&actual.audit.services===0&&actual.audit.registry===0);
   if(houseOverview)assert(houseTerminal&&houseSeed&&houseOrderTerminal&&houseOrderRegistryAccepted&&actual.house_order_unchanged===true&&actual.audit.services===0&&actual.audit.registry===0&&actual.brain_roster_unchanged&&actual.brain_states_unchanged);
   if(m3){assert.equal(!!readID,brainOriginal);assert.equal(!!entry,brainOriginal);assert.equal(!!helper,brainOriginal);assert(!serviceID&&!contextID);
    brainTerminal=m3Receipt;}
   stage='stock-main-cleanup';return;
  }
  stage='direct-app-cockpit';
  const branch=frame.locator('.ps-habitus-branch[data-anchor-id="'+data.anchor+'"]');
  async function cockpitEvidence(){return frame.locator('body').evaluate((body,{anchor,ingress})=>{
    const d=body.ownerDocument,w=d.defaultView,branch=d.querySelector('.ps-habitus-branch[data-anchor-id="'+anchor+'"]'),secondary=d.querySelector('[data-ps-inventory-secondary]'),
      cockpit=d.querySelector('#ps-cockpit'),native=d.querySelector('#ps-native-workspace'),inventory=d.querySelector('#ps-habitus-inventory'),status=inventory?.querySelector('[role=status]')?.textContent??'';
    const visible=el=>!!el&&el.getClientRects().length>0,notice=d.querySelector('#ps-notice'),
      noticeText=notice?.textContent??'',retry=[...native?.querySelectorAll('button')??[]].find(b=>b.textContent==='Zur App-Zonenübersicht');
    return {notice:!visible(notice)?'hidden':noticeText==='Offene Änderungen zuerst speichern oder abbrechen.'?'dirty_block':noticeText?'other':'empty',
      retryVisible:visible(retry),fallbackPreparing:native?.textContent.includes('Die vorhandenen App-Daten werden vorbereitet.')===true,pathMatches:w.location.pathname===ingress,hash:['#ps-cockpit','#ps-native-zones'].includes(w.location.hash)?w.location.hash:'other',
      cockpitVisible:visible(cockpit),nativeVisible:visible(native),branchAttached:!!branch,branchVisible:visible(branch),secondaryPresent:!!secondary,secondaryOpen:secondary?.open??null,
      inventoryVisible:visible(inventory),inventoryStatus:/^\d+ Habituszonen$/.test(status)?'zone_count':status.startsWith('Habitus-Bestand wird gelesen')?'pending':status.startsWith('HA-Bestand nicht lesbar')?'unreadable':status.startsWith('Habitus-Quelllabel fehlt')?'label_missing':status?'other':'empty',
      nativeStatus:native?.textContent.includes('Home-Assistant-Verbindung wird geprüft')?'pending':native?.textContent.includes('nicht verbunden')?'disconnected':native?.textContent.includes('nicht bestätigt')?'unconfirmed':'other'};
   },{anchor:data.anchor,ingress}).catch(()=>({unavailable:true}));}
  const receipt=async()=>{const dom=await cockpitEvidence();console.log('DIRECT_STOCK_DIAGNOSTIC '+JSON.stringify({dom,httpEvidence,custom,customResults,consoleEvidence,popups,authRequests}));return dom;};
  try{await branch.waitFor({state:'attached',timeout:60000});await receipt();}catch(error){await receipt();throw error;}
  // Primary room tile is the actual user-facing navigation. Do not open the
  // separate existing secondary diagnostic disclosure just to find a row.
  const secondary=frame.locator('[data-ps-inventory-secondary]');
  assert.equal(await secondary.count(),1);assert.equal(await secondary.evaluate(el=>el.open),false);
  const rooms=frame.locator('.ps-rooms'),tile=rooms.locator('.ps-room-tile[data-room="'+data.anchor+'"]');
  await tile.waitFor({state:'visible'});assert.equal(await tile.count(),1);
  const readsBeforeSelection=inventoryReads;assert.equal(readsBeforeSelection,1);
  await tile.click();assert.equal(await tile.getAttribute('aria-current'),'true');
  assert.equal(await rooms.getAttribute('data-chosen'),data.anchor);
  const primaryInventory=rooms.locator('.ps-room-inventory');
  await primaryInventory.waitFor({state:'visible'});assert.equal(await primaryInventory.evaluate(el=>el.open),true);
  assert.equal(inventoryReads,readsBeforeSelection);assert.equal(await secondary.evaluate(el=>el.open),false);

  // Direct automatic fallback, not a fixture-injected hash or forced UI.
  assert.equal(await branch.evaluate(el=>el.ownerDocument.location.hash),'#ps-cockpit');
  assert.equal(inventoryReads,1);assert.equal(inventory?.source_status,'current');assert.equal(inventory.native_readings,true);
  const rows=inventory.items.filter(row=>row.anchor_id===data.anchor);assert.equal(rows.length,1);
  const [zone]=rows;assert.equal(zone.native_anchor_valid,true);
  const projected=zone.physical_inventory.entities;
  for(const [entity,value] of [[data.light,'off'],[data.temperature,'18.75']]){
   const exact=projected.filter(row=>row.id===entity);assert.equal(exact.length,1);assert.equal(exact[0].reading.state,value);
   assert(exact[0].relations.some(r=>r.kind==='native_membership'));
  }
  assert.equal(await frame.getByRole('button',{name:'Mit Home Assistant verbinden',exact:true}).count(),0);
  const prior=await rooms.evaluate(el=>{
   const w=el.ownerDocument.defaultView,host=w.parent.document.querySelector('home-assistant');
   w.directFixtureWitness={document:w.document,parentDocument:w.parent.document,frame:w.frameElement,host,connection:host.hass.connection,socket:host.hass.connection.socket,actor:host.hass.user.id};
   return {path:w.parent.location.pathname,url:w.parent.location.href};
  });
  stage='original-stock-entity-primary';
  const member=primaryInventory.locator('.ps-room-item[data-member="'+data.light+'"]');
  const original=member.getByRole('button',{name:'Home-Assistant-Original: Direct Fixture Light',exact:true});
  await original.waitFor({state:'visible'});assert.equal(await original.count(),1);assert.equal(await rooms.getByRole('button',{name:'Home-Assistant-Original: Direct Fixture Light',exact:true}).filter({visible:true}).count(),1);
  const geometry=await original.evaluate(el=>{
   const row=el.closest('.ps-room-item'),a=el.getBoundingClientRect(),r=row.getBoundingClientRect(),doc=el.ownerDocument;
   return {positive:a.width>0&&a.height>0,inside:a.left>=r.left-1&&a.right<=r.right+1&&a.top>=r.top-1&&a.bottom<=r.bottom+1,
    noHorizontalOverflow:doc.documentElement.scrollWidth<=doc.documentElement.clientWidth+1};
  });
  assert.deepEqual(geometry,{positive:true,inside:true,noHorizontalOverflow:true});
  assert.equal(await secondary.evaluate(el=>el.open),false);await original.click();
  const modal=p.locator('ha-more-info-dialog'),dialog=modal.locator('ha-adaptive-dialog[open]');
  await dialog.waitFor({state:'attached'});assert.equal(await modal.evaluate(el=>el._entityId??el.entityId),data.light);
  const settingsLabel=await p.evaluate(()=>document.querySelector('home-assistant').hass.localize('ui.dialogs.more_info_control.settings'));assert(settingsLabel);
  const settings=modal.getByRole('button',{name:settingsLabel,exact:true}).filter({visible:true});await settings.waitFor();assert.equal(await settings.count(),1);
  assert.equal(await frame.getByRole('dialog',{name:'Entitätsdetails in PilotSuite',exact:true}).count(),0);
  await settings.click();
  const editor=modal.locator('ha-more-info-settings entity-registry-settings entity-registry-settings-editor');
  await editor.waitFor({state:'visible'});assert.equal(await editor.evaluate(el=>el.entry?.entity_id),data.light);
  const nameInput=editor.locator('ha-input.name'),field=nameInput.locator('wa-input input');await field.waitFor({state:'visible'});
  assert.equal(await field.count(),1);assert(await field.isEditable());
  const originalEntry=await editor.evaluate(el=>({entity:el.entry?.entity_id,name:el.entry?.name}));
  const priorName=await field.inputValue(),temporaryName=priorName+' fixture unsaved';
  await field.fill(temporaryName);assert.equal(await field.inputValue(),temporaryName);
  await nameInput.evaluate((el,value)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===value?resolve():Date.now()>end?reject(Error('stock editor did not reflect unsaved input')):setTimeout(poll,20);poll();}),temporaryName);
  await field.fill(priorName);assert.equal(await field.inputValue(),priorName);
  await nameInput.evaluate((el,value)=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.value===value?resolve():Date.now()>end?reject(Error('stock editor did not restore original input')):setTimeout(poll,20);poll();}),priorName);
  assert.deepEqual(await editor.evaluate(el=>({entity:el.entry?.entity_id,name:el.entry?.name})),originalEntry);
  await modal.locator('ha-icon-button-prev[slot=headerNavigationIcon]').click();await modal.locator('ha-more-info-info').waitFor({state:'visible'});await editor.waitFor({state:'detached'});
  const nativeClose=modal.getByRole('button',{name:'Close',exact:true}).filter({visible:true}).first();
  await nativeClose.waitFor({state:'visible'});await nativeClose.click();await dialog.waitFor({state:'detached'});
  await p.waitForURL(prior.url);
  await original.evaluate(el=>new Promise((resolve,reject)=>{const end=Date.now()+1500;const poll=()=>el.getRootNode().activeElement===el?resolve():Date.now()>end?reject(Error('Original opener focus not restored')):setTimeout(poll,20);poll();}));
  assert.equal(await rooms.evaluate(el=>{
   const w=el.ownerDocument.defaultView,v=w.directFixtureWitness,host=w.parent.document.querySelector('home-assistant');
   return v.document===w.document&&v.parentDocument===w.parent.document&&v.frame===w.frameElement&&v.host===host&&v.connection===host.hass.connection&&v.socket===host.hass.connection.socket&&v.socket?.readyState===1&&v.actor===host.hass.user.id&&host.hass.connection.connected===true;
  }),true);
  stage='existing-recorder-route';
  // Deliberate direct API read via this actual App (not a UI-chart claim).
  const history=await rooms.evaluate(async(el,{zid,revision,start,end})=>{
   const w=el.ownerDocument.defaultView,r=await w.fetch('api/v1/zones/'+encodeURIComponent(zid)+'/history',{
    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({start,end,mode:'states',revision})});
   return {status:r.status,body:await r.json()};
  },{zid:ap.zone_id,revision:ap.revision,start:data.start,end:data.end});
  assert.equal(history.status,200);assert.equal(history.body.zone_id,ap.zone_id);assert.equal(history.body.revision,ap.revision);
  assert.equal(history.body.activity,null);assert.equal(history.body.raw_activation_count,null);
  assert.equal(history.body.trends.basis,'sampled_recorded_states');
  const [source]=history.body.trends.sources;assert.equal(history.body.trends.sources.length,1);
  assert.equal(source.entity_id,data.temperature);assert.equal(source.unit,'°C');assert(source.record_count>=3);
  assert.equal(historyReads,1);
  stage='audit';
  assert.equal(authRequests,0);assert.equal(popups,0);assert.equal(c.pages().length,1);assert.equal(new URL(p.url()).pathname,prior.path);
  assert.deepEqual(writes,[]);
  // Stock without the component can receive at most the initial existing
  // capability diagnostics and must never issue a native write/selected read.
  const probes=['pilotsuite_single_action/workspace','pilotsuite_single_action/workspace_diagnostics'];
  assert.deepEqual(custom.map(row=>row.type).sort(),probes);assert(custom.every(row=>!row.selected));
  assert.deepEqual(customResults.map(row=>row.type).sort(),probes);assert(customResults.every(row=>row.success===false&&row.code==='unknown_command'));
  app.send({operation:'audit'});const aa=await app.receive(5000);
  assert.equal(aa.audit.history,1);assert.equal(aa.audit.inventory,inventoryReads);assert.equal(aa.audit.owner_checks,2*(aa.audit.inventory+1)+aa.audit.attest);assert.equal(aa.audit.attest,2);
  core.send({operation:'audit'});const actual=await core.receive(5000);
  assert.deepEqual(actual,{audit:{services:0,registry:0},registry_unchanged:true,native_absent:true,light_unchanged:true,temperature_unchanged:true});
  console.log('PASS direct stock App '+width+' marked; genuine one owner login; selected visible primary zone and exact original stock modal/editable settings/return; actual stock Registry and Recorder selected read; no native integration, no second login/popup/write; Supervisor boundary simulated; custom capability attempts '+custom.length);
  await c.close();
 }catch(error){
  // An Afterrun cleanup-only failure already has its own phase. A previous
  // body failure was emitted before cleanup and must not be overwritten.
  if(!afterrunMode||!emittedAfterrunPhases.has('cleanup')||emittedAfterrunPhases.has('body'))emitFailure(stage,error,'body');
  try{if(diagnose)await diagnose(error);}catch{console.error('M1 diagnostic unavailable');}
  console.error('Direct stock fixture failed at '+stage+': '+error.name);throw error;
 }
 finally{
  if(mainApp){
   try{try{if(b)await bounded(b.close());}finally{
    const results=await Promise.allSettled([stopMain(core),stopMain(app)]);
    for(const result of results)if(result.status==='rejected')throw result.reason;
   }}catch(error){emitFailure(stage,error,'cleanup');throw error;}
   if(stage==='stock-main-cleanup'){
    if(houseOverview){assert(houseTerminal&&houseOrderTerminal);console.log('M6_HOUSE_OVERVIEW_PROOF '+JSON.stringify(houseTerminal));console.log('STOCK_DIRECT_ZONE_ORDER_PROOF '+JSON.stringify(houseOrderTerminal));}
    if(houseShared){assert(houseTerminal);console.log('M6_HOUSE_SHARED_PROOF '+JSON.stringify(houseTerminal));}
    if(m5)console.log('PASS M5 '+width+' '+m5.domain+', 5 selected current SVG links, '+(m5.domain==='light'?'context change':'timer.finished')+
     ' withdrew current links, history retained, 2 inert rule calls, 0 browser writes, simulated Supervisor');
    else if(miniMode){assert(brainTerminal?.mini);console.log('M3_MINI_PROOF '+JSON.stringify(brainTerminal));console.log('PASS stock Main App selected Mini '+width+', one existing owner, selected Mini/Full/Back/fresh B, stock Original, zero writes, simulated Supervisor');}
    else if(brainMode){assert(brainTerminal);console.log('M3_BRAIN_PROOF '+JSON.stringify(brainTerminal));console.log('PASS stock Main App Brain '+width+' '+brainMode+', one owner, 4 registry ACKs, 3 reads, 0 writes, '+(brainOriginal?'one Original + exact entity read + focus, real R48':'partial symbolic only')+', simulated Supervisor');}
    else if(zoneBConditionOriginal){assert(crosslinkTerminal&&conditionTerminal);console.log('CROSSLINK_PROOF '+JSON.stringify(crosslinkTerminal));console.log('B_CONDITION_ORIGINAL_PROOF '+JSON.stringify(conditionTerminal));console.log('PASS stock Main App '+width+', selected B configured rule + explicit native Original + Back, no execution inferred, no writes, one stock owner, native absent, simulated Supervisor');}
    else if(zoneBCrosslinks){assert(crosslinkTerminal);console.log('CROSSLINK_PROOF '+JSON.stringify(crosslinkTerminal));console.log('PASS stock Main App '+width+', direct Zone B journey and trusted Zone ↔ Scenes and Zone ↔ Automationen crosslinks with exact History and Back, no capture or rule detail read or writes, one stock owner, native absent, simulated Supervisor');}
    else if(afterrunMode){assert(afterrunTerminal);console.log('STOCK_DIRECT_AFTERRUN_PROOF '+JSON.stringify(afterrunTerminal));console.log('PASS stock Main App '+width+', selected configured Afterrun, one real short anchor Recorder interval, 10/20 min both covered, selection retired, zero writes; threshold discrimination, loaded-rule comparison and physical effect unproven');}
    else if(observationMode)console.log('PASS stock Main App '+width+', '+observationMode+', genuine selected Recorder scope, no learning or writes, simulated Supervisor');
    else if(directStyxMenu)console.log('PASS stock Main App '+width+', one existing direct owner and two distinct Styx menu entries, selected local temperature, relative humidity and presence, free prompt denied, retired result cleared, no provider, extra auth, custom call or write; Chat not opened in this mode');
    else if(roleRevocation){assert(roleTerminal);console.log('STOCK_DIRECT_ROLE_REVOCATION_PROOF '+JSON.stringify(roleTerminal));
     console.log('PASS isolated direct stock Main App '+width+', genuine non-owner admin role refusal on same Core socket, four owned unsubscribe ACKs, neutral/no stale Original, zero device commands or registry writes');}
    else if(directAuthContract)console.log('PASS stock Main App '+width+', bare frame and top-level invalid callback denied, one existing stock owner, selected module 503 with no relogin and same-document overview return, zero writes/custom calls, simulated Supervisor');
    else if(houseShared)console.log('PASS stock Main App '+width+', M6 House shared/unknown/hidden switch at-read, zero writes, no registered grouping or Atlas claim, simulated Supervisor');
    else if(zoneBOriginalRepeat)console.log('PASS stock Main App '+width+', direct Zone B foreign A absent + untrusted Original denial, exact real HA Original opened and closed twice + same focus/owner, two exact registry reads, Brain → Automationen → Szenen → Back twice, 0 writes, no second login, native absent, simulated Supervisor');
    else if(zoneBJourney)console.log('PASS stock Main App '+width+', direct Zone B → Original + exact focus → Brain → Automationen → Szenen → Back twice, 0 writes, one stock owner, native absent, simulated Supervisor');
    else if(hueCheckMode){assert(hueTerminal);console.log('STOCK_HUE_SCENE_AFTERCHECK_PROOF '+JSON.stringify(hueTerminal));
     console.log('PASS stock Main App '+width+', '+hueCheckMode+', one actual selected scene action and one exact selected Hue State GET; same original actor evidence, no replay, no physical effect or brightness/color claim');}
    else if(hueDevice){assert(deviceTerminal);console.log('STOCK_HUE_ORIGINAL_DEVICE_PROOF '+JSON.stringify(deviceTerminal));
     console.log('PASS isolated stock HA entity Original → actual Device page → browser Back same selected zone, one owner, zero config writes or device commands');}
    else if(hueScene){assert(hueTerminal);console.log('STOCK_HUE_SCENE_ACTIVATION_PROOF '+JSON.stringify(hueTerminal));
     console.log('PASS stock Main App '+width+', selected persisted scene, one actual stock scene.turn_on and real HueLight reproduction over one isolated inert PUT, peer unchanged, same owner/zone Back; no physical effect or native integration claim');}
    else if(rulesCurrent)console.log('PASS stock Main App '+width+', current selected rule/scene Original and Details invitations only, 0 writes, no native, simulated Supervisor');
    else if(zoneLabelMode)console.log('PASS stock Main App '+width+', '+zoneLabelMode+', genuine stock label Settings, '+(zoneLabelSave?'one unchanged-identity label Save and fresh same-zone return':'no writes, original focus return')+', zero services, native absent, simulated Supervisor');
    else if(editorCase)console.log('PASS stock Main App '+width+', '+editorMode+', exact stock Original '+(editorCase.edit?'editor GET, browser Back and fresh focus':'same-frame close and focus')+', zero writes, no native, simulated Supervisor');
    else if(dailyMedia)console.log('PASS stock Main App '+width+' '+mediaMode[0]+', one inert Core media_player command, owner/State context, peer denied, stock Original and focus return, simulated Supervisor, no physical player');
    else if(dailyVacuum)console.log('PASS stock Main App '+width+', one existing direct owner, inert stock vacuum.start only, exact cleaning/context readback, peer unchanged, Original and focus return, simulated Supervisor; no physical cleaning');
    else if(dailyFan)console.log('PASS stock Main App '+width+', one genuine stock FanEntity availability loss/restore, stale focused change denied zero wire, one fan.set_percentage with matching context, Original + exact entity read + focus, simulated Supervisor');
    else if(dailyClimate)console.log('PASS stock Main App '+width+', one genuine stock ClimateEntity 21→21.5°C arrow, unchanged actual 19.5°C and mode with matching stock service/State context, Original + exact entity read + focus, simulated Supervisor');
    else console.log('PASS stock Main App '+width+', one owner, 4 registry ACKs, 3 reads, '+
      (oneLight?'one inert light.turn_on with matching context, Original + one entity read + focus':'0 writes')+', simulated Supervisor');
   }
  }else{await b?.close();await Promise.all([stop(core),stop(app)]);}
 }
})().catch(error=>{if(!emittedFailure)emitFailure('outer',error,'outer');console.error(error.name);process.exitCode=1;});
