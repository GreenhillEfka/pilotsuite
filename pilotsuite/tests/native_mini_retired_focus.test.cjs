'use strict';
// Execute the actual Mini retirement callback, not a second focus handler.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged App','../pilotsuite/web/app-panel/zone-v27.js']]){
 const source=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const mini=source.indexOf('  mountNativeMiniBrain(anchor,data,seq,');
 const start=source.indexOf('    const invalidateOriginal=()=>{',mini),end=source.indexOf('    const appBrain=',start);
 assert(mini>=0&&start>mini&&end>start);
 const retire=vm.runInNewContext(`(function(fixture){const {details,summary,body,graph,trace,status,samePanel,unmount}=fixture;let needsRead=false,renderAuthority={},load=0,initialController=null,assigned={};${source.slice(start,end)}invalidateOriginal();return {needsRead,load,renderAuthority,assigned};})`);
 const run=({focus='body',open=true,visible=true,current=true,transfer=false,outerTransfer=false}={})=>{
  const active={isConnected:true},other={isConnected:true},focusCalls=[],shadowRoot={activeElement:null};let disposed=0,cleared=0;
  const doc={hidden:!visible,visibilityState:visible?'visible':'hidden',defaultView:{getComputedStyle:()=>({boxSizing:'border-box'})}};
  const make=(key)=>({isConnected:true,hidden:false,textContent:'',focus:opts=>{focusCalls.push([key,opts.preventScroll]);shadowRoot.activeElement=key==='graph'?graph:summary;}});
  const graph=make('graph'),summary=make('summary'),trace=make('trace'),details={open,style:{minBlockSize:''},ownerDocument:doc,getBoundingClientRect:()=>({height:100,bottom:400})};
  shadowRoot.activeElement=focus==='body'?active:focus==='trace'?trace:focus==='outside'?other:null;
  const body={childNodes:[active],contains:node=>node===active,replaceChildren(){cleared++;active.isConnected=false;if(shadowRoot.activeElement===active)shadowRoot.activeElement=null;}};
  const fixture={details,summary,body,graph,trace,status:{},samePanel:()=>current,unmount(){disposed++;trace.hidden=true;if(shadowRoot.activeElement===trace)shadowRoot.activeElement=null;if(transfer)shadowRoot.activeElement=other;if(outerTransfer)doc.activeElement=other;}};
  const out=retire.call({shadowRoot},fixture);assert.equal(out.needsRead,true);assert.equal(out.load,1);assert.equal(out.renderAuthority,null);assert.equal(out.assigned,null);assert.equal(disposed,1);assert.equal(cleared,1);assert.equal(graph.hidden,!open);return {focusCalls,focus:shadowRoot.activeElement,other};
 };
 test(surface+' Mini scope retirement moves only lost owned focus to existing neutral recovery',()=>{
  for(const focus of ['body','trace'])assert.deepEqual(run({focus}).focusCalls,[['graph',true]]);
  assert.deepEqual(run({open:false}).focusCalls,[['summary',true]]);
 });
 test(surface+' Mini scope retirement never moves outside/hidden/foreign or already transferred focus',()=>{
  for(const options of [{focus:'outside'},{focus:'none'},{visible:false},{current:false},{transfer:true},{outerTransfer:true}]){const result=run(options);assert.deepEqual(result.focusCalls,[]);if(options.focus==='outside'||options.transfer)assert.equal(result.focus,result.other);}
 });
}
