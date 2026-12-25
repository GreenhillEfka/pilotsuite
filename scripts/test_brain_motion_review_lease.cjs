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
(async()=>{
 for(const file of ['custom_components/pilotsuite_single_action/brain_motion_routes_view.js','pilotsuite/pilotsuite/web/app-panel/brain-motion-routes-v1.js']){
  const source=fs.readFileSync(path.join(__dirname,'..',file));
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
