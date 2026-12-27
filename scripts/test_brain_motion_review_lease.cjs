'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
class Node{
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.style={};this.attrs={};this.parent=null;this.root=false;this.text='';this.value='';this.hidden=false;this.disabled=false;}
 get isConnected(){return this.root||!!this.parent?.isConnected;}
 set textContent(t){this.text=String(t);this.replaceChildren();}
 get textContent(){return this.text+this.children.map(n=>typeof n==='string'?n:n.textContent).join('');}
 append(...nodes){for(const node of nodes){if(typeof node!=='string'){node.remove();node.parent=this;}this.children.push(node);}}
 replaceChildren(...nodes){for(const n of this.children)if(typeof n!=='string')n.parent=null;this.children=[];this.append(...nodes);}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}
 setAttribute(k,v){this.attrs[k]=String(v);}
 focus(){}
}
const doc={createElement:tag=>new Node(tag),createElementNS:(_,tag)=>new Node(tag)};
const walk=node=>[node,...node.children.filter(n=>typeof n!=='string').flatMap(walk)];
const find=(node,tag,text)=>walk(node).find(n=>n.tag===tag&&n.textContent.includes(text));
// An owning App facade has no stock entities map. Its existing physical
// rule-registry watch is the current topology witness, not a local State
// update or a fabricated registry generation. Exercise the exact editor
// closure and the exact existing comparison retirement callback in memory.
function assertHandoverRegistryLease(zoneSource,routeSource,file){
 const cut=(s,l,r)=>{const i=s.indexOf(l),j=s.indexOf(r,i+l.length);assert(i>=0&&j>i,[l,r]);return s.slice(i,j);};
 const watch=cut(zoneSource,'    const appRuleScope=','    if(feedbackBefore.size||appRuleScope){');
 const callback=cut(zoneSource,'            const handle=this.ha.watchNativeRuleScope(()=>{',';ticket.handle=handle;')+';ticket.handle=handle;';
 const handover=cut(zoneSource,'      const validAnchor=','      const departureContext=');
 const open=cut(zoneSource,'            const generation=++handoverGeneration,previous=selectedScene;',"            const module=await import('./brain-motion-routes-v1.js')");
 const receive=cut(zoneSource,'              if(!current()||!live())return;','              if(!draft){');
 const drySync=cut(zoneSource,'      diff.syncDryComparison=()=>{','      const describe=');
 const draft=cut(routeSource,'export function manualHandoverSceneDraft','\n}').replace('export function','function')+'\n}';
 const failures=[];let checked=0;
 const from='binary_sensor.own',anchor='binary_sensor.target',scene='scene.arrival',light='light.arrival',rev='a'.repeat(64),actor='actor';
 for(const setup of ['app-acked','app-no-ack','app-not-current','app-uncommitted','native']){
  const app=setup!=='native';let ready=setup==='app-acked'||setup==='app-uncommitted',callbackFn=null,stops=0,clearCommitted=0,clears=0;
  let notice=null,choice={hidden:false,nextElementSibling:{hidden:false}},choices=[],mounted=false,gate=null;
  const conn={connected:true,addEventListener(){},removeEventListener(){}},panel={dataset:app?{pilotAppShell:'true'}:{},
   ha:{connection:conn,user:{id:actor,is_admin:true},panelContract:{mode:'native',legacy:false},
    states:{[from]:{entity_id:from,state:'off',attributes:{device_class:'presence'}},[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}},
     [scene]:{entity_id:scene,state:'2026-12-26T00:00:00Z'},[light]:{entity_id:light,state:'off'}},
    watchNativeRuleScope:cb=>{callbackFn=cb;return {current:()=>ready,stop:()=>{stops++;ready=false}};}},
   ownerDocument:{hidden:false,visibilityState:'visible',addEventListener(){},removeEventListener(){}},
   nativeView:'rules',nativeSection:null,rulesAnchor:anchor,seq:7,historyScopeGeneration:3,nativeZoneMenuRegistry:0,offline:false,
   shadowRoot:{querySelectorAll:s=>s==='[data-ps-handover-choice]'?choices:[]}};
  const hand={from,to:anchor,actor,connection:conn,fromVisual:'registry:'+'1'.repeat(32),toVisual:'registry:'+'2'.repeat(32),scope:3,registry:0};
  const row={entity:scene,revision:rev,targets:1},data={visual_id:hand.toVisual,scenes:[row]},topology={kind:'available',rules:[]};
  const comparison={entity:scene,revision:rev,rows:[{entity:light,status:'changed',current:{state:'off'},target:{state:'on'}}]};
  const mountHeading=(tag,text,parent)=>{
   const node={tag,textContent:text,hidden:false,dataset:{},replaceChildren(){this.textContent='';this.cleared=true;}};
   if(tag==='section'&&!parent)notice=node;
   return node;
  };
  const diff={};let setDryScope;
  const clearComparison=()=>{clears++;mounted=false;setDryScope(null);};
  setDryScope=new Function('diff','clearComparison','let comparisonCurrent=null,dryGate=null,departureReview=null;'+drySync+';return gate=>{comparisonCurrent=gate;dryGate=gate;};')(diff,clearComparison);
  // Bind the existing comparison gate, and count only its real sync-driven
  // retirement. No browser, product reads, or fake HA registry mutation.
  const card={isConnected:true,querySelector:s=>s==='[data-ps-scope-dry]'?diff:null};
  const sceneTitle={before(){}};
  const create=new Function('anchor','actor','connection','handover','data','topology','row','card','mountHeading','sceneTitle','setup','onClear',
   'const seq=this.seq,section=this.nativeSection,departureAuthority=()=>true,blueprintBefore=new Map(),feedbackBefore=new Map();'+watch+
   "if(setup!=='native'){const ticket={handle:null,timeout:null,settle:()=>{}};ruleRegistryTicket=ticket;"+callback+
   "ruleRegistryReady=setup!=='app-no-ack';withdrawCommitted=()=>onClear();if(setup==='app-no-ack')withdrawRuleRegistry();}"+
   handover+draft+
   'return {eligible:()=>handoverScene(row),start:()=>{'+open+'return current;},receive:(current,values,live)=>{const module={manualHandoverSceneDraft};'+receive+'return draft;},stop:()=>stopRuleRegistry()};');
  const actual=create.call(panel,anchor,actor,conn,hand,data,topology,row,card,mountHeading,sceneTitle,setup,()=>clearCommitted++);
  const check=(name,fn)=>{checked++;try{fn();}catch(e){failures.push(setup+' '+name+': '+e.message);}};
  if(setup==='app-not-current'){
   check('ACK without current watch denies topology',()=>assert.equal(actual.eligible(),false));
   check('ACK without current watch never mounts',()=>assert.equal(panel.disposeHandoverDraft,undefined));
   continue;
  }
  if(setup==='app-no-ack'){
   check('no ACK denies old topology',()=>assert.equal(actual.eligible(),false));
   check('no mounted handover retirement/watch',()=>{assert.equal(panel.disposeHandoverDraft,undefined);assert.equal(stops,1);});
   continue;
  }
  check('fresh eligibility',()=>assert.equal(actual.eligible(),true));
  choices=actual.eligible()?[choice]:[];gate=actual.start();setDryScope(gate);mounted=true;
  check('fresh manual preview',()=>assert.equal(actual.receive(gate,comparison,()=>true)?.status,'manual_preview'));
  topology.rules=[{entity:'automation.matching',targets:[scene]}];
  check('fresh duplicate suppressed',()=>assert.deepEqual(actual.receive(gate,comparison,()=>true),{status:'review_existing',ruleIds:['automation.matching'],more:false}));
  topology.rules=[];
  if(app){
   if(setup==='app-uncommitted')actual.stop();else callbackFn();
   check('watch invalidation is sticky',()=>{assert.equal(stops,1);assert.equal(clearCommitted,setup==='app-uncommitted'?0:1);assert.equal(actual.eligible(),false);assert.equal(gate(),false);});
   check('visible draft and old CTA retired synchronously',()=>{assert.equal(notice.hidden,true);assert.equal(notice.cleared,true);assert.equal(choice.hidden,true);assert.equal(choice.nextElementSibling.hidden,true);assert.equal(mounted,false);assert.equal(clears,1);assert.equal(panel.disposeHandoverDraft,null);});
   check('held reply and restored local readiness cannot revive',()=>{ready=true;assert.equal(actual.receive(gate,comparison,()=>true),undefined);assert.equal(actual.eligible(),false);callbackFn();assert.equal(clears,1);});
  }else{
   actual.stop();check('ordinary Native does not rely on App watch',()=>assert.equal(actual.eligible(),true));
   panel.nativeZoneMenuRegistry++;
   notice.syncDryComparison();
   check('Native generation still retires exact comparison',()=>{assert.equal(actual.eligible(),false);assert.equal(gate(),false);assert.equal(notice.hidden,true);assert.equal(mounted,false);assert.equal(clears,1);});
  }
 }
 console.log(file+' handover registry '+checked+' focused checks '+JSON.stringify(failures));
 return failures.length;
}

(async()=>{
 for(const file of ['custom_components/pilotsuite_single_action/brain_motion_routes_view.js','pilotsuite/pilotsuite/web/app-panel/brain-motion-routes-v1.js']){
  const source=fs.readFileSync(path.join(__dirname,'..',file));
  const zoneFile=file.startsWith('custom_components/')?'custom_components/pilotsuite_single_action/zone.js':'pilotsuite/pilotsuite/web/app-panel/zone-v27.js';
  const zoneSource=fs.readFileSync(path.join(__dirname,'..',zoneFile),'utf8');
  if(assertHandoverRegistryLease(zoneSource,source.toString(),zoneFile))process.exitCode=1;
  const {mountBrainMotionRoutes}=await import('data:text/javascript;base64,'+source.toString('base64'));
  const root=new Node('main');root.root=true;root.ownerDocument=doc;
  const a='binary_sensor.demo_a',b='binary_sensor.demo_b',zones=[{key:a,label:'Arbeitszimmer'},{key:b,label:'Flur'}];
  const report={schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:2,finite_route_learning:true,zones:[{a,b,a_to_b:3,b_to_a:3}],places:[],
    proposal_review:{schema:'pilotsuite-motion-proposals/1',status:'reconciled_observation',observed_minutes:15,max_gap_seconds:45,
      proposals:[[a,b],[b,a]].map(([from,to])=>({from,to,observed_follows:3,counterexamples:2,censored:1,distinct_minute_bins:2,next_analysis:'review_existing_zone_rules'}))}};
  let authorized=true,mounts=0,staleDisposes=0,active=false,stops=0,opened=[],readCalls=0,reviewZone=null,held=null;
  const view=mountBrainMotionRoutes(root,{report,zones,zone:a,isReviewCurrent:()=>authorized,
    onOpenZone:(...args)=>opened.push(args),onObservePair:(anchor,peer,slot,navigate,current)=>{
      assert.deepEqual([anchor,peer],[a,b]);mounts++;
      const button=new Node('button');button.textContent='Fixture finite result CTA';slot.append(button);
      reviewZone=()=>navigate(b,{from:a,to:b});button.onclick=reviewZone;
      held=()=>{if(current?.()!==false)readCalls++;};
      return ()=>{staleDisposes++;if(active){active=false;stops++;}};
    }});
  const getPeer=()=>find(root,'label','Zweite Habituszone für den Lernabgleich')?.children.find(n=>n.tag==='select');
  const pick=()=>{const p=getPeer();assert(p);p.value=b;p.onchange();return p;};
  const oldPeer=pick(),oldCTA=find(root,'button','Fixture finite result CTA'),oldReport=find(root,'button','Vorhandene Regeln und Nachlauf-Helfer prüfen');
  assert(oldCTA?.isConnected&&oldReport?.isConnected);assert.equal(mounts,1);
  const oldHeld=held;authorized=false;view.invalidateReview();
  const failures=[];
  if(oldCTA.isConnected||staleDisposes!==1)failures.push('qualified finite result not disposed');
  if(oldReport.isConnected&&!oldReport.hidden)failures.push('qualified report CTA not withdrawn');
  if(oldPeer.isConnected&&!oldPeer.disabled&&!oldPeer.hidden)failures.push('peer selector remains available');
  oldCTA.onclick();oldReport.onclick();oldPeer.value=b;oldPeer.onchange();oldHeld();
  if(opened.length||mounts!==1||readCalls)failures.push('retired handlers still active');
  authorized=true;view.selectZone(b);view.selectZone(a);
  if(getPeer()||find(root,'button','Vorhandene Regeln und Nachlauf-Helfer prüfen'))failures.push('restoration alone revived authority');
  const generic=find(root,'button','Automationen der Zone öffnen');generic.onclick();assert.equal(opened.at(-1)[0],a);assert.equal(opened.at(-1)[1],null);
  const beforeFresh=mounts;view.update(report);assert.equal(mounts,beforeFresh);pick();assert.equal(mounts,beforeFresh+1);
  active=true;authorized=false;view.invalidateReview();view.invalidateReview();
  if(stops!==1)failures.push('active existing stop not exactly once');
  const stopped=staleDisposes;view.destroy();assert.equal(staleDisposes,stopped);
  console.log(file,JSON.stringify(failures));
  if(failures.length)process.exitCode=1;
 }
})().catch(err=>{console.error(err.message);process.exitCode=1});
