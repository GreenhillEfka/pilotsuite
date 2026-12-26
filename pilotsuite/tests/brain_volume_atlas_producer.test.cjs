'use strict';
// Exercise each packaged producer with its own renderer. Only module loading is
// intercepted to count requests and revoke the owner during an awaited import.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
for(const [surface,dir,panel,rendererFile] of [
 ['Native','../../custom_components/pilotsuite_single_action','zone.js','brain_anatomy_renderer.js'],
 ['App','../pilotsuite/web/app-panel','zone-v27.js','brain-anatomy-renderer-v1.js']
]){
 const src=readFileSync(path.resolve(__dirname,dir,panel),'utf8');
 const moduleUrl=pathToFileURL(path.resolve(__dirname,dir,rendererFile)).href;
 const getApi=loader=>{
  const start=src.indexOf('async function psAttachVolumeAtlasRoster(');
  const selected=src.indexOf('function psSelectedBrainAnatomy(');
  const end=src.indexOf('class PilotSuiteAction extends HTMLElement',selected);
  assert(start>=0&&selected>start&&end>selected,'missing verified volume roster producer');
  const body=src.slice(start,end),entry="import('./brain-anatomy-renderer-v1.js')";
  assert.equal(body.split(entry).length,2,'exact renderer import');
  return new Function('loadRenderer',body.replace(entry,'loadRenderer()')+
   ';return {psAttachVolumeAtlasRoster,psSelectedBrainAnatomy};')(loader);
 };
 const ids=Array.from({length:13},(_,i)=>'registry:'+i.toString(16).padStart(32,'0'));
 const anchors=ids.map((_,i)=>'binary_sensor.zone_'+i);
 const record={schema:1,meshRevision:'hra-exterior-v1.3-z13-quadric-v1',assignments:ids.map((id,i)=>[id,i])};
 const data={zones:ids.map((visual_id,i)=>({anchor:anchors[i],visual_id,name:'Fixture'}))},scope={visual_id:ids[4]};
 const p={record,visualIds:ids,presenceSlots:ids.map((_,i)=>[anchors[i],i]),
  palette:ids.map((_,i)=>[anchors[i],'#123456']),source:'browser-session',revision:null,volumeRosterComplete:true};
 test(surface+' complete atlas roster survives overview transition only while its owner and selection remain current',async()=>{
  let owner=true,active=true,selected=true,loads=0;
  const api=getApi(async()=>{loads++;return import(moduleUrl);});
  const prior=await api.psAttachVolumeAtlasRoster({...p,overviewCurrent:()=>owner},()=>owner,()=>active);
  assert.equal(loads,1);assert.equal(prior.volumeAtlasRequired,true);
  const renderer=await import(moduleUrl);
  assert.equal(renderer.volumeAtlasAdmission(prior).view,'overview');
  active=false;
  const mini=api.psSelectedBrainAnatomy(data,scope,anchors[4],prior,()=>selected);
  assert(mini);assert.equal(renderer.volumeAtlasAdmission(mini).view,'slot-4');
  assert.equal(renderer.volumeAtlasAdmission(mini).activeMask,0x1fff);
  selected=false;assert.throws(()=>renderer.volumeAtlasAdmission(mini),/atlas admission/);
  selected=true;assert.throws(()=>renderer.volumeAtlasAdmission(mini),/atlas admission/);
  owner=false;assert.equal(api.psSelectedBrainAnatomy(data,scope,anchors[4],prior,()=>true),null);
 });
 test(surface+' partial roster discards stale proof and a revoked import cannot restore atlas colors',async()=>{
  let loads=0,active=true;
  const api=getApi(async()=>{loads++;active=false;return import(moduleUrl);});
  const partial=await api.psAttachVolumeAtlasRoster({...p,volumeRosterComplete:false,
   visualIds:ids.slice(0,7),presenceSlots:[p.presenceSlots[4]]},()=>true,()=>true);
  assert.equal(loads,0);assert.equal(partial.volumeAtlasRequired,true);
  const renderer=await import(moduleUrl);
  assert.throws(()=>renderer.volumeAtlasAdmission(partial),/atlas admission/);
  const token=renderer.issueVerifiedVolumeAtlasRoster({...p,completeRoster:true,isCurrent:()=>true});
  assert(token);
  const old=await api.psAttachVolumeAtlasRoster({...p,volumeRosterComplete:false,volumeAtlasToken:token,
   volumeAtlasBind:renderer.bindVolumeAtlasSelection},()=>true,()=>true);
  assert.equal(old.volumeAtlasToken,undefined);assert.equal(old.volumeAtlasBind,undefined);
  assert.equal(loads,0);assert.throws(()=>renderer.volumeAtlasAdmission(old),/atlas admission/);
  assert.equal(await api.psAttachVolumeAtlasRoster(p,()=>true,()=>active),null);assert.equal(loads,1);
  const exact=getApi(()=>import(moduleUrl));
  const prior=await exact.psAttachVolumeAtlasRoster({...p,volumeRosterComplete:false,overviewCurrent:()=>true},()=>true,()=>true);
  const selected=exact.psSelectedBrainAnatomy(data,scope,anchors[4],prior,()=>true);
  assert.equal(selected.volumeAtlasRequired,true);
  assert.throws(()=>renderer.volumeAtlasAdmission(selected),/atlas admission/);
 });
}
