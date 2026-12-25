const {readFileSync}=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {test}=require('node:test');
class FakeElement {
 constructor(tag,doc){Object.assign(this,{tag,ownerDocument:doc,children:[],dataset:{},style:{},attrs:{},parent:null,hidden:false,textContent:''});}
 get isConnected(){return this.tag==='host'||!!this.parent?.isConnected;}
 append(...nodes){for(const node of nodes){if(typeof node==='object'){node.parent=this;this.children.push(node);}}}
 replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
 setAttribute(k,v){this.attrs[k]=String(v)} remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}} focus(){}
}
const doc={createElement(tag){return new FakeElement(tag,this)},createElementNS(ns,tag){return this.createElement(tag)}};
const files=['custom_components/pilotsuite_single_action/brain_motion_routes_view.js','pilotsuite/pilotsuite/web/app-panel/brain-motion-routes-v1.js'];
const zones=['a','b','c'].map(key=>({key,label:key.toUpperCase()}));const good=[{anchor:'a',assigned:1,recorded:1,usable:1},{anchor:'b',assigned:1,recorded:1,usable:1},{anchor:'c',assigned:1,recorded:0,usable:0}];
const report={schema:'pilotsuite-motion-routes/1',assigned_inputs:3,recorded_inputs:2,zone_coverage:good,zones:[{a:'a',b:'b',confirmed:false,a_to_b:3,b_to_a:0}]};
const cases=[['valid partial unrelated',report,true],['source zero usable',{...report,zone_coverage:good.map(r=>r.anchor==='a'?{...r,usable:0}:r)},false],['destination zero usable',{...report,zone_coverage:good.map(r=>r.anchor==='b'?{...r,usable:0}:r)},false],['malformed foreign',{...report,zone_coverage:good.map(r=>r.anchor==='a'?{...r,anchor:'foreign'}:r)},false],['malformed sums',{...report,recorded_inputs:3},false],['null field',{...report,zone_coverage:null},false],['legacy no field',Object.fromEntries(Object.entries(report).filter(([k])=>k!=='zone_coverage')),true]];
function walk(n){return [n,...n.children.flatMap(walk)];}
for(const file of files)for(const [name,input,wanted] of cases)test(file+' '+name,async()=>{
 const code=readFileSync(path.resolve(__dirname,'../..',file),'utf8');const {mountBrainMotionRoutes}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));const host=new FakeElement('host',doc);const nav=[];const view=mountBrainMotionRoutes(host,{zones,zone:'a',report:input,isReviewCurrent:()=>true,onOpenZone:(...args)=>nav.push(args)});const els=walk(host),cta=els.filter(x=>x.tag==='button'&&x.attrs['aria-label']==='Übergabe A nach B prüfen');const generic=els.find(x=>x.tag==='button'&&x.attrs['aria-label']==='Automationen der Zone A öffnen');const text=els.map(x=>x.textContent);assert(generic);generic.onclick();assert.deepEqual(nav,[['a',null,'a']]);assert(text.some(t=>t.includes('Hinaus → B: 3')));assert.equal(cta.length,wanted?1:0);view.destroy();
});
