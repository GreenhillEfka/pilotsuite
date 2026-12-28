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
  // Execute the actual callback installed on the existing renderer. Later
  // geometry consumers may coexist, but cannot skip or reorder cue retirement.
  const start='renderer.onHitGeometryChanged=';assert.equal(raw.split(start).length,2);
  const assignment=block(raw,start,'        renderer.closeInlineDetail=');
  const verify=source=>{
   const bind=new Function('checkHitChoice','presenceArrival','refreshLegend','nativeQuickPeek','quickPinned','quickOwner','syncQuickPeek',
    'const renderer={};'+source+'return renderer.onHitGeometryChanged;');
   for(const [nativePeek,pinned,owner] of [[false,false,{}],[true,true,{}],[true,false,null],[true,false,{}]]){
    const f=fixture(raw),a=f.makePin(),b=f.makePin(),events=[];
    f.cue.update(a,'off','on');f.cue.update(b,'off','on');f.tick(100);a.hidden=true;
    const callback=bind(()=>events.push('hit'),{prune(){events.push('prune');f.cue.prune();}},()=>{
     assert.equal(f.has(a),false,'legend must observe retired hidden cue');assert.equal(f.has(b),true,'other active cue stays');events.push('legend');
    },nativePeek,pinned,owner,()=>events.push('peek'));
    assert.equal(typeof callback,'function');callback();
    assert.deepEqual(events,['hit','prune','legend',...(nativePeek&&!pinned&&owner?['peek']:[])],'exact renderer callback order and optional quick peek');
    assert.equal(f.callbacks.size,1);a.hidden=false;events.length=0;callback();
    assert.equal(f.has(a),false,'reveal does not replay a retired cue');assert.equal(f.has(b),true);assert.equal(f.callbacks.size,1);
    f.cue.dispose();assert.equal(f.callbacks.size,0);
   }
  };
  verify(assignment);
  // Deliberately broken callbacks must fail the same behavioral oracle.
  assert.throws(()=>verify('renderer.onHitGeometryChanged=()=>{checkHitChoice();refreshLegend();};'),/legend must observe retired hidden cue/);
  assert.throws(()=>verify('renderer.onHitGeometryChanged=()=>{checkHitChoice();refreshLegend();presenceArrival.prune();};'),/legend must observe retired hidden cue/);
  assert.throws(()=>verify('renderer.onHitGeometryChanged=()=>{checkHitChoice();presenceArrival.prune();refreshLegend();syncQuickPeek();};'),/exact renderer callback order and optional quick peek/);
  const helper=block(raw,'function brainPresenceArrivalPulse(','function brainCoverageLinkSummary(');
  assert.match(helper,/prune\(\)\{for\(const pin of pulses\.keys\(\)\)if\(!visible\(pin\)\)retire\(pin\);for\(const \[pin,cue\] of observations\)if\(!observedVisible\(pin,cue\)\)retireObserved\(pin\);\}/);
  // Existing real arrival expiry and one observed-State CSS-event fallback;
  // no periodic timer, new query, or observer.
  assert.equal((helper.match(/setTimeout\(/g)||[]).length,2);
  assert.match(helper,/cue\.timer=win\.setTimeout\(\(\)=>\{if\(observations\.get\(pin\)===cue\)retireObserved\(pin\);\},1000\)/);
  assert(!helper.includes('querySelector'));assert(!helper.includes('MutationObserver'));
 });
}
