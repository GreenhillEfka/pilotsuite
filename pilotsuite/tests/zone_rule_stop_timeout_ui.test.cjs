'use strict';
// Actual current control through a local in-memory DOM/clock; no browser, HA or transport.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const anchor='binary_sensor.demo',rule='automation.demo',condition='binary_sensor.guard',revision='a'.repeat(64),
  base={anchor,rule,revision,coverage:'retained_qualified_only'},unknown={...base,status:'unknown'},
  old={...base,status:'observed',condition,qualified:2,blocked:1,passed:1,oldest:'2026-01-01T10:00:00+00:00'},
  key='observed_wait_timeout_stops',positive={count:2,latest_finished_at:'2026-01-01T11:00:00.123456+00:00'};
for(const [mode,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['packaged mirror','../pilotsuite/web/app-panel/zone-v27.js']]){
  let panel;const timers=new Map(),ctx={HTMLElement:class{},customElements:{get(){},define(_,p){panel=p.prototype;}},
    MutationObserver:class{observe(){}disconnect(){}},setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);}};
  vm.runInNewContext(read(file),ctx);
  function fixture(app=false){
    const createElement=tag=>({tag,hidden:false,textContent:'',disabled:false,children:[],setAttribute(){},append(...nodes){this.children.push(...nodes);}});
    const doc=Object.assign(new EventTarget(),{hidden:false,createElement}),node=Object.assign(createElement('section'),{isConnected:true});
    const host={ha:{user:{id:'actor',is_admin:true},connection:Object.assign(new EventTarget(),{connected:true}),
      states:{[rule]:{state:'on'},[condition]:{state:'on',attributes:{friendly_name:'Türkontakt'}}},entities:{}},
      ownerDocument:doc,dataset:{pilotAppShell:String(app)},seq:1,rulesAnchor:anchor,offline:false};
    const calls=[];host.call=(operation,args)=>new Promise(resolve=>calls.push({operation,args,resolve}));
    panel.mountRuleStopReview.call(host,anchor,{entity:rule,stop_review:{condition,revision}},node,1);
    const [button,status]=node.children;
    async function show(result,change){const pending=button.onclick();assert.equal(calls.length,1);change?.(host,node,doc);
      calls[0].resolve(result);await pending;assert.equal(calls[0].operation,'rule_stop_review');
      assert.deepEqual({...calls[0].args},{anchor,rule,revision});return status.textContent;}
    return {host,node,doc,button,status,calls,show,clear(){host.ruleStopReviewActive?.clear();}};
  }
  test(mode+' reports timeout-only evidence separately with one deliberate read',async()=>{
    const f=fixture();assert.equal(f.calls.length,0);const text=await f.show({...unknown,[key]:positive});f.clear();
    assert.match(text,/Zeitlimit: 2 eindeutig belegte Abbrüche/);assert.match(text,/gespeicherten HA-Laufspuren/);
    assert.match(text,/keine vollständige Laufstatistik/);assert.doesNotMatch(text,/Keine eindeutigen|Bedingung erfüllt/);
    assert.match(text,/Höchstens fünf gespeicherte Laufspuren/);
    const single=fixture(),one=await single.show({...unknown,[key]:{...positive,count:1}});single.clear();assert.match(one,/Zeitlimit: 1 eindeutig belegter Abbruch/);
  });
  test(mode+' old exact condition summary stays distinct and timeout count is not its denominator',async()=>{
    const a=fixture(),before=await a.show(old);a.clear();assert.match(before,/1 blockiert · 1 Bedingung erfüllt \(von 2/);
    const b=fixture(),combined=await b.show({...old,[key]:positive});b.clear();assert(combined.startsWith(before));
    assert.match(combined,/Zeitlimit: 2 eindeutig belegte Abbrüche/);
  });
  test(mode+' unknown malformed or foreign timeout evidence does not invent a stop',async()=>{
    const invalid=[null,[],{},{...positive,count:0},{...positive,count:6},{...positive,count:'2'},{...positive,count:1.5},
      {...positive,latest_finished_at:'2026'}, {...positive,latest_finished_at:'2026-02-31T10:00:00+00:00'},
      {...positive,latest_finished_at:'2999-01-01T10:00:00+00:00'},{...positive,extra:true},Object.create(positive),
      Object.defineProperty({...positive},'count',{enumerable:true,get:assert.fail})];
    for(const bad of invalid){const f=fixture();assert.equal(await f.show({...unknown,[key]:bad}),'Keine eindeutigen Stoppgründe aus gespeicherten HA-Laufspuren verfügbar.');f.clear();}
    for(const result of [{...old,[key]:{...positive,count:4}}, {...unknown,anchor:'wrong',[key]:positive}, {...unknown,status:'other',[key]:positive},{...unknown,extra:'private',[key]:positive},Object.assign(Object.create({anchor}),{...unknown,anchor:undefined,[key]:positive})]){
      const f=fixture(),text=await f.show(result);assert.doesNotMatch(text,/Zeitlimit:/);f.clear();}
  });
  test(mode+' old timeout result disappears on existing scope withdrawal, no App grant',async()=>{
    for(const change of [h=>{h.ha.user.is_admin=false;},h=>{h.ha.states[rule]={state:'on'};},h=>{h.ha.entities={};},(_h,node)=>{node.hidden=true;},(_h,_n,d)=>{d.hidden=true;}]){
      const f=fixture(),text=await f.show({...unknown,[key]:positive},(h,n,d)=>{change(h,n,d);h.ruleStopReviewActive.sync();});
      assert.equal(text,'');assert.equal(f.status.hidden,true);assert.equal(f.host.ruleStopReviewActive,null);
    }
    const app=fixture(true);assert.equal(app.node.children.length,0);assert.equal(app.calls.length,0);assert.equal(timers.size,0);
  });
}
