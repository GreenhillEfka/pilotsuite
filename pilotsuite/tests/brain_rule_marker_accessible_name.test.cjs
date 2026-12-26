'use strict';
// Exact extracted marker/caption/badge producers; no browser, network or HA.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
function makeElement(tag,cls='',label=''){
 const attrs=new Map(),children=[];
 const el={nodeType:1,nodeName:tag.toUpperCase(),className:cls,dataset:{},style:{},hidden:false,isConnected:true,
  children,labels:[],append(...items){for(const item of items){item.parentElement=this;children.push(item)}},
  prepend(item){item.parentElement=this;children.unshift(item)},
  setAttribute(k,v){attrs.set(k,String(v));},getAttribute:k=>attrs.get(k)??null,hasAttribute:k=>attrs.has(k),
  querySelector(q){for(const c of children){if(c.nodeType!==1)continue;if(q.startsWith('.')&&c.className===q.slice(1))return c;const hit=c.querySelector(q);if(hit)return hit;}return null;},
  get firstChild(){return children[0]??null;},get nextSibling(){return this.parentElement?.children[this.parentElement.children.indexOf(this)+1]??null;},
  get textContent(){return children.map(c=>c.textContent).join('');},set textContent(v){children.length=0;if(v!=='')this.append(text(v));},
  get title(){return attrs.get('title')??'';},set title(v){this.setAttribute('title',v);}
 };
 function text(t){return {nodeType:3,textContent:String(t),get nextSibling(){return this.parentElement?.children[this.parentElement.children.indexOf(this)+1]??null;}};}
 if(label!==''&&label!=null)el.append(text(label));
 return el;
}
function makeMarker(source,node,{whole=true,selected=null,embedded=false}={}){
 const region=makeElement('div'),view={isConnected:true},calls=[];
 const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert(i>=0&&j>i);return source.slice(i,j);};
 const btn=slice('  const button=(container,label,action)=>{','  const zoneColors=');
 const marker=slice('  const marker=(node,index)=>{','  // A local chooser for actual overlapping HTML click targets');
 const env={elem:makeElement,regions:region,view,selected,selectedDevice:null,embedded,rules:[{entity:node.key}],
  chosenHitMarker:null,focusDeepArrival:rule=>calls.push(['focus',rule.entity]),inlineEntityDetailsMode:'stock',scopedCameras:[],fans:[]};
 const create=new Function(...Object.keys(env),btn+marker+';return marker;')(...Object.values(env));
 const pin=create(node,0);
 const caption=slice("        if(node.coverageGroup){\n          pin.dataset.brainCoverageGroup=", '        if(node.coveragePage){');
 new Function('pin','node','whole','denseBuilt','selected','embedded','elem',caption)(pin,node,whole,false,selected,embedded,makeElement);
 function addBadge(n){const badge=slice("      const badge=elem('span','brain-live-path-number',text);", '    }\n    const signature=JSON.stringify(rows);');
  new Function('node','text','elem',badge)(pin,n,makeElement);}
 if(node.kind==='rule')assert.match(source,/data-node-glyph="rule"\]:after\{content:"↳"/);
 return {pin,calls,view,addBadge};
}
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],['App mirror','../pilotsuite/web/app-panel/brain-v7.js']]){
 const s=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 test(surface+' actionable rule marker owns one stable accessible name, independent of decorative caption and current badge',()=>{
  let opens=0;const name='Sichtbare Laufregel',node={kind:'rule',key:'automation.fixture',label:name,open:()=>opens++,original:false};
  for(const whole of [true,false]){
   const {pin,view,calls,addBadge}=makeMarker(s,node,{whole});
   assert.equal(pin.getAttribute('aria-label'),name);assert.equal(pin.title,name);assert.equal(pin.getAttribute('aria-hidden'),null);
   const caption=pin.querySelector('.brain-rule-node-caption');assert.equal(!!caption,whole);
   if(caption){assert.equal(caption.getAttribute('aria-hidden'),'true');assert.equal(caption.textContent,name);}
   addBadge('2');const badge=pin.querySelector('.brain-live-path-number');assert.equal(badge.getAttribute('aria-hidden'),'true');
   assert.equal(pin.getAttribute('aria-label'),name);assert.equal(pin.title,name);
   const n=opens;pin.onclick({isTrusted:true});assert.equal(opens,n+1);assert.deepEqual(calls,[['focus',node.key]]);
   view.isConnected=false;pin.onclick({isTrusted:true});assert.equal(opens,n+1);assert.equal(calls.length,1);
  }
 });
 test(surface+' preserves existing configured-condition name and hidden nonactionable or nonrule marker contract',()=>{
  const base={kind:'rule',key:'automation.fixture',label:'Regel · Konfigurierte Bedingungen anzeigen',original:false,configuredGuard:true,open:()=>{}};
  const guarded=makeMarker(s,base,{selected:{entity:base.key}}).pin;
  assert.equal(guarded.getAttribute('aria-label'),base.label);assert.equal(guarded.querySelector('.brain-condition-marker').getAttribute('aria-hidden'),'true');
  for(const node of [{...base,open:null},{...base,kind:'branch',open:null},{...base,kind:'input',open:()=>{}}]){
   const {pin}=makeMarker(s,node);assert.equal(pin.getAttribute('aria-label'),null);assert.equal(pin.title,node.label);
   if(!node.open){assert.equal(pin.getAttribute('aria-hidden'),'true');assert.equal(pin.tabIndex,-1);assert.equal(pin.style.pointerEvents,'none');}
  }
 });
}
module.exports={makeMarker};
