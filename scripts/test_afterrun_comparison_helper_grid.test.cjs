'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
function node(tag){return {tag,children:[],dataset:{},isConnected:true,textContent:'',disabled:false,append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},setAttribute(){},addEventListener(){},remove(){this.isConnected=false;},getRootNode(){return this;}};}
global.MutationObserver=class{observe(){}disconnect(){}};
const doc={hidden:false,createElement:tag=>Object.assign(node(tag),{ownerDocument:doc}),addEventListener(){},removeEventListener(){}};
(async()=>{
 for(const file of ['custom_components/pilotsuite_single_action/afterrun_review_view.js','pilotsuite/pilotsuite/web/app-panel/afterrun-review-v1.js']){
  const source=fs.readFileSync(path.join(__dirname,'..',file));
  const {mountAfterrunEditorComparison,mountExactAfterrunReview,mountAfterrunTrial}=await import('data:text/javascript;base64,'+source.toString('base64'));
  const anchor='binary_sensor.demo',rule='automation.demo',helper='input_number.demo',stepPath='action/0/choose/0/sequence/0';
  const base={helper,minutes:12,grid:[6,24,3],reported:'2026-12-24T11:00:00Z'};
  let basis=base,reads=[],pending=null,hold=false;
  const host=Object.assign(node('main'),{ownerDocument:doc});
  mountAfterrunEditorComparison(host,{anchor,rule,helper,path:stepPath,minutes:12,isCurrent:()=>true,
    scope:()=>[{kind:'afterrun_minutes',minutes:12,rule,entity:helper,step_paths:[stepPath]}],
    readBasis:()=>basis,readReview:req=>{reads.push(req);return hold?new Promise(r=>pending=r):{...req,baseline:12};}});
  const root=host.children[0],[label,button,status,out]=root.children,input=label.children[0];
  const click=async n=>{input.valueAsNumber=n;await button.onclick();};
  const failures=[];
  if(JSON.stringify([input.min,input.max,input.step])!==JSON.stringify(['6','24','3']))failures.push('field does not use exact current helper grid');
  await click(13);if(reads.length!==0)failures.push('off-grid candidate dispatched review');
  assert.match(status.textContent,/gültigen Helferraster/);assert.equal(out.children.length,0);
  const before=reads.length;
  for(const n of [5,7,23,25,30,12.5])await click(n);assert.equal(reads.length,before);
  await click(15);assert.equal(reads.length,before+1);assert.deepEqual(reads.at(-1),{anchor,rule,helper,path:stepPath,candidate:15});assert.equal(out.children.length,1);
  basis=null;root.syncAfterrun();const nullBefore=reads.length;
  if(!input.disabled||!button.disabled)failures.push('missing exact helper basis leaves input/compare enabled before click');
  if([input.min,input.max,input.step].some(Boolean))failures.push('missing exact helper basis retains old grid');
  if(status.textContent!=='Aktueller Nachlauf-Helfer nicht bestätigt. Öffne den Regler erneut.'||out.children.length)failures.push('missing exact helper basis does not immediately retire output and explain');
  await click(15);
  let statusWrites=0,lastText=status.textContent;Object.defineProperty(status,'textContent',{configurable:true,get:()=>lastText,set:v=>{statusWrites++;lastText=v;}});
  root.syncAfterrun();root.syncAfterrun();if(statusWrites!==0)failures.push('repeated invalid sync churns unavailable status');
  if(reads.length!==nullBefore)failures.push('missing exact helper basis dispatched review');
  assert.match(status.textContent,/nicht bestätigt/);assert.equal(out.children.length,0);
  for(const malformed of [{...base,helper:'input_number.other'},{...base,minutes:9},{...base,grid:[6,24,0]},{...base,grid:[6,24,2.5]},{...base,reported:'invalid'}]){basis=malformed;await click(15);assert.equal(reads.length,nullBefore);}
  basis=base;root.syncAfterrun();if(input.disabled||button.disabled)failures.push('fresh exact same bound row fails to restore deliberate controls');hold=true;input.valueAsNumber=18;const started=button.onclick();assert(pending);
  basis={...base,reported:'2026-12-24T11:00:01Z'};root.syncAfterrun();
  pending({anchor,rule,helper,path:stepPath,baseline:12,candidate:18});await started;
  assert.equal(out.children.length,0,'held comparison must retire on changed basis');
  basis=base;root.syncAfterrun();hold=true;pending=null;input.valueAsNumber=18;const heldInvalid=button.onclick();assert(pending);
  basis=null;root.syncAfterrun();if(!input.disabled||!button.disabled||out.children.length||status.textContent!=='Aktueller Nachlauf-Helfer nicht bestätigt. Öffne den Regler erneut.')failures.push('pending comparison not immediately retired on basis loss');
  pending({anchor,rule,helper,path:stepPath,baseline:12,candidate:18});await heldInvalid;
  if(out.children.length||!input.disabled||!button.disabled)failures.push('late invalidated comparison revived output or controls');

  hold=false;basis={...base,grid:[0,40,4]};root.syncAfterrun();
  assert.deepEqual([input.min,input.max,input.step],['8','28','4']);
  if(input.disabled||button.disabled)failures.push('new valid grid does not restore controls for deliberate read');
  const recovered=reads.length;await click(28);assert.equal(reads.length,recovered+1);
  assert.equal(out.children.length,1);
  const directHost=Object.assign(node('main'),{ownerDocument:doc});
  const direct=mountExactAfterrunReview(directHost,{anchor,rule,helper,path:stepPath,isCurrent:()=>true,
    scope:()=>[{kind:'afterrun_minutes',minutes:12,rule,entity:helper,step_paths:[stepPath]}],
    readBasis:()=>basis,readReview:req=>{reads.push(req);return {...req,baseline:12};}});
  const directStart=reads.length;assert.equal(await direct.request(15),false);basis=null;
  assert.equal(await direct.request(28),false);assert.equal(reads.length,directStart);
  basis=base;assert.equal(await direct.request(12),true);assert.equal(reads.length,directStart+1);
  const bare=Object.assign(node('main'),{ownerDocument:doc});let legacyReads=0;
  mountAfterrunEditorComparison(bare,{anchor,rule,helper,path:stepPath,minutes:12,isCurrent:()=>true,
    scope:()=>[{kind:'afterrun_minutes',minutes:12,rule,entity:helper,step_paths:[stepPath]}],readReview:req=>{legacyReads++;return {...req,baseline:12};}});
  const [bareLabel,bareButton]=bare.children[0].children,bareInput=bareLabel.children[0];assert.deepEqual([bareInput.min,bareInput.max,bareInput.step],['5','30','1']);assert.equal(bareInput.disabled,false);assert.equal(bareButton.disabled,false);bareInput.valueAsNumber=15;await bareButton.onclick();assert.equal(legacyReads,1);
  basis=null;const initial=Object.assign(node('main'),{ownerDocument:doc});let initialReads=0;
  mountAfterrunEditorComparison(initial,{anchor,rule,helper,path:stepPath,minutes:12,isCurrent:()=>true,
    scope:()=>[{kind:'afterrun_minutes',minutes:12,rule,entity:helper,step_paths:[stepPath]}],readBasis:()=>basis,readReview:req=>{initialReads++;return {...req,baseline:12};}});
  const initialRoot=initial.children[0],[initialLabel,initialButton,initialStatus]=initialRoot.children,initialInput=initialLabel.children[0];
  assert(initialInput.disabled&&initialButton.disabled);assert.equal(initialStatus.textContent,'Aktueller Nachlauf-Helfer nicht bestätigt. Öffne den Regler erneut.');assert.deepEqual([initialInput.min,initialInput.max,initialInput.step],['','','']);
  initialInput.valueAsNumber=15;await initialButton.onclick();assert.equal(initialReads,0);basis=base;initialRoot.syncAfterrun();assert(!initialInput.disabled&&!initialButton.disabled);assert.equal(initialStatus.textContent,'');assert.equal(initialReads,0);await initialButton.onclick();assert.equal(initialReads,1);
  for(const state of ['metadata_only','expired','empty','unknown','unbound','applied']){
   const panel=doc.createElement('main'),calls=[];
   const receipt={available:true,state:['unbound','applied'].includes(state)?'metadata_only':state,baseline:10,candidate:7,starts:'2026-01-01T10:00:00Z',
    expires:'2026-01-03T10:00:00Z',applied:state==='applied',observed_count:0};
   let current=true;
   mountAfterrunTrial(panel,{anchor,rule,helper,path:stepPath,isCurrent:()=>current,readBasis:()=>({...base,grid:[5,30,1]}),
    readTrial:req=>{calls.push(req.operation);return {...(state==='empty'?{available:false}:receipt),
     basis_protocol:1,basis:state==='unbound'?null:{minutes:base.minutes,grid:[5,30,1],reported:base.reported,digest:'a'.repeat(64)}};}});
   await Promise.resolve();
   const trial=panel.children[0],[,notice,minutes,days,start,result]=trial.children;
   const editable=state==='expired'||state==='empty',active=state==='metadata_only';
   for(const label of [minutes,days]){
    assert.equal(!!label.hidden,!editable);assert.equal(label.children[0].disabled,!editable);
   }
   assert.equal(start.disabled,!editable);
   const text=()=>notice.textContent+' '+result.textContent;
   assert.equal(text().includes('Nur vorgemerkt. Die Automatik bleibt unverändert.'),active);
   assert.equal(text().includes('Aktuelle Minutenbasis: 12 Min.'),active);
   if(active){
    assert.match(text(),/Testphase vorgemerkt: 7 Min\..+ bis /);
    current=false;trial.syncAfterrun();current=true;trial.syncAfterrun();
    assert.doesNotMatch(text(),/Aktuelle Minutenbasis: 12|Nur vorgemerkt|Testphase vorgemerkt/);assert(start.disabled);
   }
   assert.deepEqual(calls,['open']);
  }
  const emptyBasis={minutes:base.minutes,grid:base.grid,reported:base.reported,digest:'b'.repeat(64)};
  const empty={available:false,basis_protocol:1,basis:emptyBasis};
  for(const reply of [empty,{...empty,state:'metadata_only',applied:false},{...empty,state:'metadata_only',applied:true},
   {...empty,state:'expired'},{...empty,applied:false},{...empty,extra:1},{available:false,basis_protocol:1},
   {available:false,basis:emptyBasis},{...empty,basis_protocol:'1'},{...empty,basis:null},
   {...empty,basis:{...emptyBasis,minutes:9}},{...empty,basis:{...emptyBasis,digest:[emptyBasis.digest]}}]){
   const panel=doc.createElement('main'),calls=[];
   mountAfterrunTrial(panel,{anchor,rule,helper,path:stepPath,isCurrent:()=>true,readBasis:()=>base,
    readTrial:req=>{calls.push(req.operation);return reply;}});
   await Promise.resolve();
   const [,,minutes,days,start,result]=panel.children[0].children,valid=reply===empty;
   assert.equal(result.textContent.includes('Keine Testphase vorgemerkt.'),valid);
   assert.equal(start.disabled,!valid);
   for(const label of [minutes,days]){assert.equal(label.hidden,!valid);assert.equal(label.children[0].disabled,!valid);}
   if(!valid){assert.match(result.textContent,/nicht bestätigt|Keine aktuelle serverseitige Basisbestätigung/);start.onclick();}
   assert.deepEqual(calls,['open']);
  }
  console.log(file,JSON.stringify(failures),'exact bounds, malformed basis, held reply and explicit valid recovery checked');
  if(failures.length)process.exitCode=1;
 }
})().catch(err=>{console.error(err);process.exitCode=1});
