'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path');
const source=file=>fs.readFileSync(path.resolve(__dirname,file),'utf8');
const block=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i,a);return s.slice(i,j);};
function fixture(raw){
 const make=new Function(block(raw,'function brainPresenceArrivalPulse(','function brainCoverageLinkSummary(')+'return brainPresenceArrivalPulse;')();
 let now=0,id=0,callbacks=new Map(),listener=null,current=true;const motion={matches:true,addEventListener(type,fn){assert.equal(type,'change');listener=fn;},removeEventListener(type,fn){assert.equal(listener,fn);listener=null;}};
 const doc={hidden:false,visibilityState:'visible',defaultView:{matchMedia:()=>motion,setTimeout(fn,delay){callbacks.set(++id,{fn,at:now+delay});return id;},clearTimeout(i){callbacks.delete(i);}}};
 const makePin=()=>({isConnected:true,hidden:false,ancestorHidden:false,attrs:new Set(),dataset:{zonePresence:'on'},closest(selector){assert.equal(selector,'[hidden]');return this.hidden||this.ancestorHidden?this:null;},toggleAttribute(k,v){if(v)this.attrs.add(k);else this.attrs.delete(k);}});
 const has=p=>p.attrs.has('data-presence-arrival'),tick=n=>{now+=n;for(const [i,t] of [...callbacks])if(t.at<=now){callbacks.delete(i);t.fn();}};
 return {cue:make(doc,pin=>current&&pin.inCurrent!==false),makePin,has,tick,callbacks,doc,motion,setCurrent:v=>{current=v;},change:()=>listener?.()};
}
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=source(file);
 test(file+' real off→on cue retires on projection hide before deadline; showing same marker does not replay',()=>{
  const f=fixture(raw),a=f.makePin(),b=f.makePin();f.cue.update(a,'off','on');f.cue.update(b,'off','on');i();
  function i(){assert(f.has(a)&&f.has(b));assert.equal(f.callbacks.size,2);}
  f.tick(100);a.hidden=true;f.cue.prune?.();
  assert.equal(f.has(a),false,'projected hidden marker immediately loses stale cue');assert.equal(f.has(b),true,'other active visible marker unchanged');assert.equal(f.callbacks.size,1);
  a.hidden=false;f.cue.prune?.();assert.equal(f.has(a),false,'same-state marker reveal cannot re-arm');assert.equal(f.callbacks.size,1);
  f.tick(900);assert.equal(f.has(b),false);assert.equal(f.callbacks.size,0);
  f.cue.update(a,'on','off');f.cue.update(a,'off','on');assert(f.has(a),'new real visible transition still animates exactly once');assert.equal(f.callbacks.size,1);f.cue.dispose();assert.equal(f.callbacks.size,0);
 });
 test(file+' checked connected visible pin; hidden ancestor or failed map cannot re-arm after persistent status update',()=>{
  const f=fixture(raw),a=f.makePin();
  for(const mode of ['ancestor','dead','failed-map']){
   a.ancestorHidden=mode==='ancestor';a.isConnected=mode!=='dead';f.setCurrent(mode!=='failed-map');
   f.cue.update(a,'off','on');assert.equal(f.has(a),false,mode+' off→on cannot arm');assert.equal(f.callbacks.size,0);
   a.ancestorHidden=false;a.isConnected=true;f.setCurrent(true);f.cue.prune?.();assert.equal(f.has(a),false,'show without new state does not replay');
  }
  f.cue.update(a,'off','on');assert(f.has(a));a.ancestorHidden=true;f.cue.prune?.();assert(!f.has(a));assert.equal(f.callbacks.size,0);
  a.ancestorHidden=false;f.cue.update(a,'off','on');assert(f.has(a));a.isConnected=false;f.cue.prune?.();assert(!f.has(a));assert.equal(f.callbacks.size,0);
  a.isConnected=true;f.cue.update(a,'off','on');f.setCurrent(false);f.cue.prune?.();assert(!f.has(a));assert.equal(f.callbacks.size,0);
  f.setCurrent(true);a.inCurrent=false;f.cue.update(a,'off','on');assert(!f.has(a));assert.equal(f.callbacks.size,0);
  assert.equal(a.dataset.zonePresence,'on','steady state is never changed by visual retirement');
 });
 test(file+' existing renderer callback prunes only active cue lifecycle after actual visibility changes; view/map guard attached',()=>{
  assert.match(raw,/presenceArrival=brainPresenceArrivalPulse\(doc,pin=>!mapFailed&&view\.isConnected&&stage\.isConnected&&!view\.hidden&&!stage\.hidden&&regions\.contains\(pin\)\)/);
  assert.match(raw,/renderer\.onHitGeometryChanged=\(\)=>\{checkHitChoice\(\);presenceArrival\.prune\(\);refreshLegend\(\);\}/);
  const helper=block(raw,'function brainPresenceArrivalPulse(','function brainCoverageLinkSummary(');
  assert.match(helper,/prune\(\)\{for\(const pin of pulses\.keys\(\)\)if\(!visible\(pin\)\)retire\(pin\);\}/);
  assert.equal((helper.match(/setTimeout\(/g)||[]).length,1);assert(!helper.includes('querySelector'));assert(!helper.includes('MutationObserver'));
 });
}
