'use strict';
// A synthetic document, synthetic time and a closed in-memory HA reply queue.
const test=require('node:test');
const assert=require('node:assert/strict');
const marker='habitus_zone';

async function fixture(t,scoped=false,initialFailure=false,withLight=false,windowScope=false){
  const {startHaPresentation}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {makeStockPresentationDocument}=await import('./new_domain/independent-selected-stock-apprequests.test.mjs');
  const {default:{plan}}=await import('../pilotsuite/web/native-habitus-layout.js');
  const doc=makeStockPresentationDocument(),events=new EventTarget(),win=new EventTarget(),timers=new Map();
  const element=tag=>{
    const el=doc.createElement(tag),bus=new EventTarget();
    el.addEventListener=bus.addEventListener.bind(bus);el.dispatchEvent=bus.dispatchEvent.bind(bus);
    doc.body.append(el);return el;
  };
  const root=element('main'),status=element('p'),picker=element('select'),refresh=element('button'),live=element('p');
  let serial=0;
  win.setTimeout=(fn,ms)=>{
    if(windowScope&&ms>12000)f.delays.push(ms);
    else assert.equal(ms,withLight?0:12000);
    timers.set(++serial,fn);
    return serial;
  };
  win.clearTimeout=id=>timers.delete(id);
  Object.assign(doc,{defaultView:win,activeElement:doc.body,hidden:false,
    getElementById:id=>id==='ps-live'?live:null,
    querySelector:selector=>selector.includes('details[open]')?doc.openDetail:null,
    addEventListener:events.addEventListener.bind(events)});
  const f={root,doc,win,picker,live,status,timers,delays:[],owner:windowScope?'b'.repeat(64):undefined,reads:0,polls:0,resets:0,version:scoped?'a'.repeat(64):'v1',structure:scoped?'d'.repeat(64):undefined,
    fire:name=>events.dispatchEvent(new Event(name)),
    tick(){
      assert.equal(timers.size,1);
      const [[id,fn]]=timers;timers.delete(id);return fn();
    }};
  const summary=()=>({revision:f.version,...(withLight?{snapshot_revision:f.content??'9'.repeat(64)}:{}),structure:f.structure,...(withLight?{signal:f.token??"a".repeat(64)}:{}),connected:true,count:f.polls,gap:f.gap??false});
  t.mock.method(globalThis,'fetch',async(path,init)=>{
    assert.equal(path,'./events');assert.equal(init.method,'POST');f.lastBody=JSON.parse(init.body);if(!scoped)assert.equal(init.body,'{}');
    ++f.polls;f.pollSignal=init.signal;
    if(f.awaitPoll)await f.awaitPoll;
    if(f.cancelFetch)throw new TypeError("cancelled");
    return {ok:!f.error,json:async()=>f.error?{status:f.error}:
      {status:'events',events:{...summary(),connected:!f.offline},...(withLight?{waited_ms:15000,readings:f.readings,running:f.running??[]}:{})}};
  });
  const request=async(path,signal)=>{
    assert.equal(path,'./snapshot');++f.reads;
    if(initialFailure)throw Error('ha_unavailable');
    const label='Raum '+f.reads;
    f.readSignal=signal;
    if(f.awaitRead)await f.awaitRead;
    return {status:'supplied',draft_scope:f.owner,view_keys:f.viewKeys,layout_ref:scoped?'p'.repeat(24):undefined,marker,events:f.omit?undefined:{...summary(),connected:!f.offline},rows:{
      ...(f.programs?{programs:f.programs}:{}),
      labels:[{label_id:marker},{label_id:'a',name:label}],areas:[],devices:[],
      entities:[{entity_id:'binary_sensor.a',id:'1'.repeat(32),labels:[marker,'a'],hidden_by:null,disabled_by:null},
        {entity_id:f.light??'light.a',id:'2'.repeat(32),labels:['a'],hidden_by:null,disabled_by:null,
          ...(f.aliases?{aliases:f.aliases}:{})},
        ...(f.sensor?[{entity_id:f.sensor.entity_id,id:'3'.repeat(32),labels:['a'],hidden_by:null,disabled_by:null}]:[])],
      states:[{entity_id:'binary_sensor.a',state:'on',attributes:{device_class:'occupancy'}},
        {entity_id:f.light??'light.a',state:'off',attributes:{friendly_name:'Wand'},last_updated:'2026-12-20T10:00:00Z'},
        ...(f.sensor?[f.sensor]:[])]}};
  };
  f.app=startHaPresentation({root,status,picker,refresh,plan,request,
    actions:{releaseZone(){},reset(){f.resets++;},
      openQuick(row,current,origin,name,parameters,guide){
        (f.commands??=[]).push({entity:row.entity_id,current:current(),origin,name,parameters,guide});
      }}});
  t.after(()=>f.app.stop());
  await f.app.ready;
  if(!initialFailure)assert.match(root.textContent,/Raum 1/,status.textContent);
  return f;
}

test('live view uses a single visible POST and reloads only when the opaque revision changes',async t=>{
  const f=await fixture(t);
  await f.tick();
  assert.equal(f.polls,1);assert.equal(f.reads,1);
  f.version='v2';await f.tick();
  assert.equal(f.reads,2);assert.match(f.root.textContent,/Raum 2/);
  await f.tick();assert.equal(f.reads,2);
  f.app.stop();assert.equal(f.timers.size,0);
});

test('open details, active focus, scrolling, gestures and drafts keep the mounted view and offer manual refresh',async t=>{
  const f=await fixture(t);
  for(const busy of [()=>f.doc.openDetail={},()=>f.doc.activeElement=f.picker,()=>f.win.scrollY=120,
    ()=>f.fire('pointerdown'),()=>f.fire('input'),()=>f.fire('change'),()=>f.fire('keydown'),()=>f.fire('scroll')]){
    busy();const before=f.reads,old=f.root.children[0];f.version+='x';
    await f.tick();
    assert.equal(f.reads,before);assert.strictEqual(f.root.children[0],old);
    assert.match(f.live.textContent,/Zonen aktualisieren/);
    f.doc.openDetail=null;f.doc.activeElement=f.doc.body;f.win.scrollY=0;
    await f.app.refresh();assert.equal(f.reads,before+1);
  }
});

test('pending poll is single-flight, cancelled on hide, and cannot replace a newer snapshot',async t=>{
  const f=await fixture(t);
  const gate=Promise.withResolvers();f.awaitPoll=gate.promise;
  const job=f.tick();assert.equal(f.polls,1);assert.equal(f.timers.size,0);
  f.doc.hidden=true;f.fire('visibilitychange');assert.ok(f.pollSignal.aborted);
  assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
  f.doc.hidden=false;await f.app.refresh();f.version='v3';gate.resolve();await job;
  assert.equal(f.reads,2);assert.equal(f.timers.size,1);
});

test('interaction during poll or replacement read cannot tear down the displayed selection',async t=>{
  const f=await fixture(t),first=Promise.withResolvers(),second=Promise.withResolvers();
  f.version='v2';f.awaitPoll=first.promise;
  const pending=f.tick();f.fire('input');first.resolve();await pending;
  assert.equal(f.reads,1);await f.app.refresh();
  f.version='v3';f.awaitRead=second.promise;
  const job=f.tick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.reads,3);assert.match(f.root.textContent,/Raum 2/);
  f.fire('keydown');second.resolve();await job;
  assert.match(f.root.textContent,/Raum 2/);assert.match(f.live.textContent,/Zonen aktualisieren/);
});

test('lost actor or disconnected stream retires stale actions and does not retry on visibility',async t=>{
  const f=await fixture(t);
  for(const error of ['admin_required',null]){
    f.error=error;f.offline=!error;
    const resets=f.resets;
    await f.tick();
    assert.equal(f.root.textContent,'');assert.ok(f.root.hidden);assert.ok(f.resets>resets);
    assert.equal(f.timers.size,0);
    const reads=f.reads;
    f.doc.hidden=true;f.fire('visibilitychange');f.doc.hidden=false;f.fire('visibilitychange');
    assert.equal(f.reads,reads);
    f.error=null;f.offline=false;await f.app.refresh();
  }
});

test('one interrupted watch clears the shown zone without diagnosing a whole HA outage',async t=>{
  const f=await fixture(t,true);
  for(const error of [null,'ha_unavailable','unknown_event_error']){
    f.error=error;f.offline=!error;
    const reads=f.reads,resets=f.resets,polls=f.polls;
    await f.tick();
    assert.match(f.status.textContent,/Ereignisabgleich.*unterbrochen/);
    assert.doesNotMatch(f.status.textContent,/nicht erreichbar/);
    assert.match(f.live.textContent,/Zonen aktualisieren/);
    assert.equal(f.root.textContent,'');assert.equal(f.picker.disabled,true);
    assert.equal(f.reads,reads);assert.equal(f.polls,polls+1);
    assert.equal(f.resets,resets+1);assert.equal(f.timers.size,0);
    f.error=null;f.offline=false;await f.app.refresh();
    assert.match(f.status.textContent,/Raum/);
  }
});

test('watch describes a changed structure only with two confirmed versions',async t=>{
  const f=await fixture(t,true);
  f.structure='c'.repeat(64);await f.tick();
  assert.match(f.status.textContent,/Struktur.*geändert/);
  assert.match(f.live.textContent,/Zonen aktualisieren/);
  assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
  await f.app.refresh();
  f.structure=undefined;await f.tick();
  assert.match(f.status.textContent,/Ereignisabgleich.*unterbrochen/);
  assert.doesNotMatch(f.live.textContent,/Neue Daten verfügbar/);
  assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
});

test('watch preserves a specific failure supplied by HA',async t=>{
  const f=await fixture(t);
  f.error='read_unavailable';await f.tick();
  assert.match(f.status.textContent,/Bestandsdaten nicht bereitgestellt/);
  assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
});

test('the first failed snapshot retains its own HA-unavailable message',async t=>{
  const f=await fixture(t,false,true);
  assert.equal(f.status.textContent,'Home Assistant ist gerade nicht erreichbar. Es werden keine alten Werte angezeigt.');
  assert.equal(f.reads,1);assert.equal(f.polls,0);assert.equal(f.timers.size,0);
});

test('stream lost between poll and automatic snapshot retires the old context and suspends the timer',async t=>{
  const f=await fixture(t),hold=Promise.withResolvers();
  f.version='v2';f.awaitRead=hold.promise;
  const job=f.tick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.reads,2);f.offline=true;hold.resolve();await job;
  assert.equal(f.root.textContent,'');assert.ok(f.resets>0);assert.equal(f.timers.size,0);
  assert.match(f.live.textContent,/Zonen aktualisieren/);
});

test('a fresh one-off snapshot without a connected, revisioned stream starts no timer',async t=>{
  const f=await fixture(t);
  f.omit=true;await f.app.refresh();assert.equal(f.timers.size,0);
  f.omit=false;f.offline=true;await f.app.refresh();assert.equal(f.timers.size,0);
  assert.match(f.root.textContent,/Raum 3/);assert.match(f.live.textContent,/unterbrochen|pausiert|nicht verbunden/i);
});

// Existing Ingress-scoped /events validates the last display ref while all old DOM and commands are gone.
for(const mode of ['same','changed','structure','expired','denied','manual','late']){
  test('visible again: current layout revalidation '+mode,async t=>{
    const f=await fixture(t,true);
    const gate=Promise.withResolvers();
    f.awaitPoll=gate.promise;
    f.doc.hidden=true;f.fire('visibilitychange');
    assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
    if(mode==='changed')f.version='b'.repeat(64);
    if(mode==='structure')f.structure='c'.repeat(64);
    if(mode==='denied')f.error='admin_required';
    if(mode==='expired')f.error='selection_expired';
    f.doc.hidden=false;f.fire('visibilitychange');
    assert.equal(f.reads,1);assert.equal(f.polls,1);assert.equal(f.root.textContent,'');
    assert.deepEqual(f.lastBody,{ref:'p'.repeat(24)});
    if(mode==='manual')await f.app.refresh();
    if(mode==='late'){f.doc.hidden=true;f.fire('visibilitychange');}
    gate.resolve();await new Promise(r=>setImmediate(r));
    if(mode==='denied'||mode==='late'){
      assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);assert.equal(f.reads,1);
      return;
    }
    const reads=mode==='same'?1:2;
    assert.equal(f.reads,reads);assert.ok(f.root.textContent.includes('Raum '+reads));
    assert.equal(f.timers.size,1);
  });
}

// A return from another HA page still checks the exact reader. Only a
// complete report for the unchanged snapshot can avoid a second house read.
for(const mode of ['light','counts','other','structure','gap','foreign','duplicate','late','empty','prior']){
  test('short return reuses only complete streamed changes: '+mode,async t=>{
    const f=await fixture(t,true,false,true);
    await new Promise(resolve=>setImmediate(resolve));
    const previous=f.root.children[0];
    const sample={member_id:'registry:'+'2'.repeat(32),entity_id:'light.a',device_id:null,state:'on',
      attributes:{brightness:102},last_updated:'2026-12-20T10:00:01Z'};
    const update=()=>{
      f.version='b'.repeat(64);f.token='e'.repeat(64);
      f.readings=[sample];
    };
    if(mode==='prior'){update();await f.tick();}
    const gate=Promise.withResolvers();f.awaitPoll=gate.promise;
    f.doc.hidden=true;f.fire('visibilitychange');
    assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
    if(mode!=='prior')update();
    if(mode==='other')f.content='8'.repeat(64);
    if(mode==='structure')f.structure='7'.repeat(64);
    if(mode==='gap')f.gap=true;
    if(mode==='foreign')f.readings.push({...sample,member_id:'registry:'+'3'.repeat(32)});
    if(mode==='duplicate')f.readings.push({...sample});
    if(mode==='late')sample.last_updated='2026-12-20T09:00:00Z';
    if(mode==='empty')f.readings=[];
    if(mode==='counts')f.readings=undefined;
    f.doc.hidden=false;f.fire('visibilitychange');
    assert.equal(f.root.textContent,'');assert.equal(f.reads,1);
    assert.deepEqual(f.lastBody,{ref:'p'.repeat(24)});
    gate.resolve();await new Promise(resolve=>setImmediate(resolve));
    const fast=['light','prior','counts'].includes(mode);
    assert.equal(f.reads,fast?1:2);
    assert.notEqual(f.root.children[0],previous);
    assert.ok(f.root.textContent.includes('Raum '+f.reads),f.status.textContent);
    if(mode==='light'||mode==='prior')assert.match(f.root.textContent,/Ein · 40 %/);
    assert.equal(f.timers.size,1);assert.equal(f.commands,undefined);
  });
}

// Mount just the passive device heading and its disclosure in the synthetic
// zone host. A remount replaces every node, including the focus destination.
function deviceView(f){
  const before=f.doc.getElementById,member='registry:'+'2'.repeat(32);
  let title,info,rendered=false;
  const board={
    replaceChildren(){if(title)title.isConnected=false;rendered=false;f.win.scrollY=0;},
    querySelectorAll(selector){
      if(!rendered)mount();
      if(selector==='[data-direct-member]')return [title.closest(selector)];
      if(selector.includes('details.ps-zone-device'))return [info];
      return [];
    }
  };
  function mount(){
    const row={dataset:{directMember:member},getAttribute:k=>k==='data-direct-member'?member:null,
      querySelector:s=>s==='.ps-z-name'?title:null};
    const closest=s=>s==='[data-direct-member]'?row:null;
    info={open:false,closest};
    title={closest,isConnected:true,focus(options){
      assert.equal(options.preventScroll,true);f.doc.activeElement=this;
    }};
    rendered=true;
  }
  f.doc.getElementById=k=>k==='ps-zones'?board:before(k);
  f.win.scrollTo=({top})=>{f.win.scrollY=top;};
  mount();info.open=true;f.doc.activeElement=title;f.win.scrollY=460;
  const old=title;
  f.doc.hidden=true;f.fire('visibilitychange');
  assert.equal(old.isConnected,false);assert.equal(f.root.textContent,'');
  assert.equal(f.timers.size,0);assert.equal(f.polls,0);
  f.doc.activeElement=f.doc.body;
  return {old,get title(){return title;},get expanded(){return rendered&&info.open;}};
}

for(const mode of ['same','state','structure','expired','identity','interaction','pagehide','overage','clamp','scroll']){
  test('short tab return restores only the verified visible device view: '+mode,async t=>{
    const f=await fixture(t,true),view=deviceView(f),gate=Promise.withResolvers();
    if(mode==='state'||mode==='identity')f.version='b'.repeat(64);
    if(mode==='identity')f.light='light.other';
    if(mode==='structure')f.structure='c'.repeat(64);
    if(mode==='expired')f.error='selection_expired';
    if(mode==='overage'){
      const late=Date.now()+90001;
      t.mock.method(Date,'now',()=>late);
    }
    if(mode==='pagehide')f.win.dispatchEvent(new Event('pagehide'));
    f.awaitPoll=gate.promise;f.doc.hidden=false;f.fire('visibilitychange');
    assert.equal(f.root.textContent,'');assert.equal(f.win.scrollY,0);
    const status=f.status.textContent;
    if(mode==='interaction'){f.doc.activeElement=f.picker;f.fire('keydown');}
    // Shrinking the hidden document can clamp scroll to zero after resume.
    if(mode==='clamp')f.fire('scroll');
    if(mode==='scroll'){f.win.scrollY=16;f.fire('scroll');}
    gate.resolve();await new Promise(r=>setImmediate(r));
    if(mode==='same')assert.doesNotMatch(status,/Home Assistant wird gelesen/);
    assert.equal(f.polls,['pagehide','overage'].includes(mode)?0:1);
    assert.equal(f.reads,['same','interaction','scroll','clamp'].includes(mode)?1:2);
    assert.equal(f.timers.size,1);
    if(mode==='same'||mode==='state'||mode==='clamp'){
      assert.notEqual(view.title,view.old);
      assert.equal(f.win.scrollY,460);assert.ok(view.expanded);
      assert.equal(f.doc.activeElement,view.title);
    }else{
      assert.equal(f.win.scrollY,mode==='scroll'?16:0);assert.equal(view.expanded,false);
      assert.equal(f.doc.activeElement,mode==='interaction'?f.picker:f.doc.body);
    }
  });
}

test('a committed zone picker change preserves focus before remounting', async t=>{
  const f=await fixture(t,true);
  let moved=0;
  f.picker.focus=()=>{f.doc.activeElement=f.picker;moved++;};
  f.picker.dispatchEvent(new Event('change'));
  assert.equal(moved,1);
  assert.equal(f.doc.activeElement,f.picker);
  assert.equal(f.reads,1);
});

test('a new frame receives only a one-use view hint after a fresh matching snapshot',async()=>{
  const {rememberPane,takePane}=await import('../pilotsuite/web/ha-presentation.mjs');
  const key='7'.repeat(64),zone_id='ha-zone-private',doc={defaultView:{sessionStorage:{
    getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)
  }}},memory=new Map();
  const view={events:{connected:true},view_keys:{[zone_id]:key},zones:[{scope:{zone_id}}]};
  const save=(v=view,ts=1000)=>rememberPane(doc,v,zone_id,{section:'detail',module:'light',draft:'unconfirmed'},ts);
  save();
  assert.equal(memory.size,1);
  const value=[...memory.values()][0];
  assert.ok(!value.includes(zone_id)&&!value.includes('unconfirmed'));
  assert.deepEqual(takePane(doc,view,90000),{zone_id,module:'light',section:'detail'});
  assert.equal(memory.size,0);
  assert.equal(takePane(doc,view,90000),null);
  for(const after of [{view_keys:{[zone_id]:'8'.repeat(64)}},{events:{connected:false}},
    {zones:[]},{zones:view.zones.concat(view.zones)}, {view_keys:null}]){
    save();assert.equal(takePane(doc,{...view,...after},5000),null);
  }
  for(const time of [500,91000,Infinity]){save();assert.equal(takePane(doc,view,time),null);}
  save();memory.set([...memory.keys()][0],'{bad');
  assert.equal(takePane(doc,view,1200),null);
  save();save({...view,events:{connected:false}});
  assert.equal(memory.size,0);
  const denied={defaultView:{get sessionStorage(){throw Error('disabled')}}};
  rememberPane(denied,view,zone_id,{section:'brain'},1000);
  assert.equal(takePane(denied,view,5000),null);
});

test('fresh frame scroll hint stores only a bounded ordinal in a matching inventory',async()=>{
  const {rememberPane,takePane}=await import('../pilotsuite/web/ha-presentation.mjs');
  const key='8'.repeat(64),zone_id='zone-a',card={dataset:{directMember:'registry:b'},
    getBoundingClientRect:()=>({top:203.4,width:60,height:42,bottom:245.4})};
  const rows=[{member_id:'registry:b'},{member_id:'registry:a'}];
  const view={events:{connected:true},view_keys:{[zone_id]:key},zones:[{scope:{zone_id},
    input:{deviceContent:{entity_metadata:rows}}}]};
  let stored;
  const doc={getElementById:()=>({dataset:{active:'light'},querySelectorAll:()=>[card]}),
    defaultView:{scrollY:723,innerHeight:820,sessionStorage:{
      getItem:()=>stored,setItem:(k,v)=>stored=v,removeItem:()=>stored=null}}};
  const save=()=>rememberPane(doc,view,zone_id,{section:'detail',module:'light'},2000);
  save();
  assert.doesNotMatch(stored,/registry|zone-a/);
  assert.deepEqual(takePane(doc,view,2300).pos,[1,2,203]);
  assert.equal(takePane(doc,view,2400),null);
  save();
  assert.equal(takePane(doc,{...view,view_keys:{[zone_id]:'9'.repeat(64)}},2400),null);
  for(const bad of [[2,2,0],[0,3,-4097],[0,1,1.25],[-1,1,0],[0,2,1,0]]){
    save();
    stored=JSON.stringify({...JSON.parse(stored),pos:bad});
    assert.equal(takePane(doc,view,2500).pos,undefined);
  }
  rows[0]=rows[1];save();
  assert.equal(takePane(doc,view,3000).pos,undefined);
});

test('a scoped expired watch retires the old view and reads once, never repeats a write or loops',async t=>{
  const f=await fixture(t,true);
  const hold=Promise.withResolvers();
  f.awaitRead=hold.promise;f.error='selection_expired';
  const job=f.tick();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.reads,2);assert.equal(f.polls,1);
  assert.equal(f.root.textContent,'');assert.ok(f.picker.disabled);
  assert.match(f.status.textContent,/Zuordnung.*neu/);
  assert.equal(f.timers.size,0);hold.resolve();await job;
  assert.match(f.root.textContent,/Raum 2/);
  assert.equal(f.timers.size,1);
  await f.tick();
  assert.equal(f.reads,2);assert.equal(f.polls,2);assert.equal(f.timers.size,0);
  assert.ok(f.root.hidden);assert.match(f.status.textContent,/Zuordnung/);
  await f.app.refresh();assert.equal(f.reads,3);
  await f.tick();assert.equal(f.reads,4);
});

for(const mode of ['success','expired','denied','hide','manual','stop','raced','different-owner']){
  test('installed scope coalesces two expired reads once: '+mode,async t=>{
    const f=await fixture(t,true,false,false,true);
    let at=100000;
    t.mock.method(performance,'now',()=>at);
    f.error='selection_expired';
    if(mode==='raced')f.owner=undefined;
    if(mode==='different-owner')f.owner='e'.repeat(64);
    await f.tick();
    assert.equal(f.reads,2);
    if(mode==='different-owner'){
      assert.match(f.root.textContent,/Raum 2/);
      assert.deepEqual(f.delays,[]);return;
    }
    if(mode!=='raced'){
      assert.match(f.root.textContent,/Raum 2/);
      at+=16000;
      await f.tick();
    }else f.owner='b'.repeat(64);
    assert.deepEqual(f.delays,[mode==='raced'?60000:44000]);
    assert.equal(f.reads,2);assert.equal(f.timers.size,1);
    assert.ok(f.root.hidden&&f.picker.disabled);
    assert.match(f.status.textContent,/erneut/);
    const [late]=f.timers.values();
    if(mode==='hide'||mode==='stop'||mode==='manual'){
      if(mode==='hide'){f.doc.hidden=true;f.fire('visibilitychange');}
      if(mode==='stop')f.app.stop();
      if(mode==='manual'){f.error=null;await f.app.refresh();}
      await late();
      assert.equal(f.reads,mode==='manual'?3:2);
      assert.equal(f.timers.size,mode==='manual'?1:0);
    }else{
      at=160000;
      f.error=mode==='expired'?'selection_expired':mode==='denied'?'admin_required':null;
      await f.tick();
      assert.equal(f.reads,3);
      assert.match(f.root.textContent,/Raum 3/);
      await f.tick();
      const stopped=['expired','denied'].includes(mode);
      assert.equal(f.timers.size,stopped?0:1);
      assert.equal(f.root.hidden,stopped);
      assert.equal(f.delays.length,1);
      assert.equal(f.reads,3);
    }
    assert.equal(f.commands,undefined);
  });
}

for(const mode of ['hidden','offline','late','manual']){
  test('bounded watch renewal '+mode,async t=>{
    const f=await fixture(t,true),hold=Promise.withResolvers();
    f.awaitRead=hold.promise;f.error='selection_expired';
    const job=f.tick();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.reads,2);
    if(mode==='hidden'){f.doc.hidden=true;f.fire('visibilitychange');}
    if(mode==='offline')f.offline=true;
    if(mode==='manual'||mode==='late'){
      f.awaitRead=null;f.error=null;
      await f.app.refresh();
      if(mode==='late')f.app.stop();
    }
    hold.resolve();await job;
    if(mode==='manual'){
      assert.match(f.root.textContent,/Raum 3/);assert.equal(f.timers.size,1);
    }else{
      assert.equal(f.root.textContent,'');assert.equal(f.timers.size,0);
    }
    assert.equal(f.polls,1);
  });
}

test('Device card keeps its identity, reading, original, search and return outside closed technical details',async t=>{
  const f=await fixture(t,true,false,true),{doc,root}=f;
  await new Promise(resolve=>setImmediate(resolve));
  const walk=n=>[n,...n.children.flatMap(walk)],create=doc.createElement;
  const one=(el,cls)=>walk(el).find(n=>n.className===cls);
  const member='ps-device-inventory__member-row';
  const selector='li.'+member+'[data-member-id]';
  // Add only the card selectors and focus targets missing from the stock test document.
  doc.createElement=tag=>{
    const n=create(tag);
    n.dataset={};n.classList={add:cls=>{n.className+=' '+cls;}};
    n.querySelector=q=>q==='[data-live-switch]'?walk(n).find(e=>e.dataset?.liveSwitch):
      q.startsWith('.')?one(n,q.slice(1)):null;
    n.closest=q=>q==='.ps-member-search'?search:null;
    n.matches=()=>tag==='button';n.scrollIntoView=()=>{};
    n.remove=()=>n.parentNode.removeChild(n);
    Object.defineProperty(n,'parentElement',{get:()=>n.parentNode});
    return n;
  };
  const jump=doc.createElement('nav'),lookup=doc.getElementById;
  doc.body.append(jump);doc.getElementById=id=>id==='ps-jumps'?jump:lookup(id);
  root.querySelectorAll=q=>q===selector?walk(root).filter(n=>n.className===member):[];
  root.querySelector=q=>q==='li.'+member?one(root,member):null;
  f.aliases=['Leselampe'];
  f.sensor={entity_id:'sensor.level',state:'0',
    attributes:{friendly_name:'Helligkeit',unit_of_measurement:'lx',device_class:'illuminance'}};
  await f.app.refresh();await new Promise(resolve=>setImmediate(resolve));
  const findCard=id=>root.querySelectorAll(selector).find(row=>one(row,'ps-device-inventory__entity-id')?.textContent==='Entität: '+id);
  const card=findCard('light.a'),search=one(jump,'ps-member-search');
  assert.ok(card,f.status.textContent);
  const technical=one(card,'ps-device-technical');
  assert.ok(technical,'the device card should collapse technical metadata');
  assert.equal(technical.tagName,'details');assert(!technical.open);
  assert.equal(technical.children[0].tagName,'summary');
  assert.equal(technical.children[0].textContent,'Technische Details');
  assert.match(technical.children[0].getAttribute('aria-label'),/light\.a/);
  for(const key of ['stable-member','basis','category','device-id','device-label','device-class','aliases','original-target'])
    assert(technical.contains(one(card,'ps-device-inventory__'+key)),key);
  const outside=walk(card).filter(n=>!technical.contains(n));
  assert(outside.some(n=>n.ownText==='Wand'));
  assert(outside.some(n=>n.ownText==='Entität: light.a'));
  assert(outside.some(n=>n.ownText==='In Home Assistant öffnen'));
  const value=one(card,'ps-device-inventory__report-value'),toggle=outside.find(n=>n.dataset?.liveSwitch);
  assert(outside.includes(value));assert.equal(value.textContent,'Aus');assert(toggle);
  search.open=true;
  const field=walk(search).find(n=>n.type==='search');
  field.value='Leselampe';field.oninput();
  const hit=walk(search).find(n=>n.dataset?.searchMember);
  card.dataset.memberId=card.getAttribute('data-member-id');
  hit.onclick();assert.equal(doc.activeElement,card);assert(!technical.open);
  const back=walk(card).find(n=>n.ownText==='Zurück zur Auswahl');
  assert(back&&!technical.contains(back));
  technical.open=true;
  f.token='e'.repeat(64);f.version='b'.repeat(64);
  f.readings=[{member_id:card.dataset.memberId,entity_id:'light.a',device_id:null,state:'on',
    attributes:{brightness:102},last_updated:'2026-12-20T10:00:01Z'}];
  await f.tick();
  assert.equal(findCard('light.a'),card);assert.equal(value.textContent,'Ein · 40 %');
  assert.equal(toggle.textContent,'Ausschalten');assert(technical.open);
  assert.equal(toggle.dataset.directPart,'detail-switch');
  assert.equal(f.commands,undefined);
  toggle.onclick();
  assert.equal(f.commands?.length,1);
  const [command]=f.commands;
  assert.equal(command.origin,toggle);
  assert.equal(command.entity,'light.a');assert.equal(command.name,'light.turn_off');
  assert.deepEqual(command.parameters,{});
  assert.equal(command.guide.title,'Ausschalten');assert.equal(command.guide.state,'on');
  assert.equal(command.current,true);
  assert.equal(value.textContent,'Ein · 40 %','no invented new state after a click');
  toggle.textContent='Einschalten';
  toggle.onclick();assert.equal(f.commands.length,1,'stale button text cannot invert the command');
  toggle.textContent='Ausschalten';
  assert.equal(doc.activeElement,card);
  back.onclick();assert.equal(doc.activeElement,hit);assert.equal(field.value,'Leselampe');
  const sensor=findCard('sensor.level');assert.ok(sensor);
  const details=one(sensor,'ps-device-technical');
  assert(details&&!details.open);
  const history=walk(sensor).find(n=>n.ownText==='Verlauf · 2 Stunden');
  assert(history&&!details.contains(history));
  assert(!details.contains(one(sensor,'ps-device-inventory__report-value')));
});

test('Script changes reach both mounted cards and quiet 15 s replies renew only the automation count',async t=>{
  let at=0;
  t.mock.method(performance,'now',()=>at);
  const f=await fixture(t,true,false,true),{doc,root,win}=f;
  await new Promise(resolve=>setImmediate(resolve));
  const walk=n=>[n,...n.children.flatMap(walk)],create=doc.createElement;
  const member='ps-device-inventory__member-row';
  function selectors(n){
    n.prepend=child=>{n.append(child);n.children.unshift(n.children.pop());};
    n.querySelectorAll=q=>{
      if(q==='li.'+member+'[data-member-id]')return walk(n).filter(e=>e.className===member);
      if(q==='[data-zone-id]'||q==='[data-native-id]')return walk(n).filter(e=>e.getAttribute(q.slice(1,-1)));
      return [];
    };
    n.querySelector=q=>q.startsWith('.')?walk(n).find(e=>e.className===q.slice(1)):null;
    n.dataset={};
    return n;
  }
  doc.createElement=tag=>selectors(create(tag));selectors(root);
  const jump=doc.createElement('nav'),lookup=doc.getElementById;
  doc.body.append(jump);doc.getElementById=id=>id==='ps-jumps'?jump:lookup(id);
  const timer=win.setTimeout,clear=win.clearTimeout,expiry=new Map();
  win.setTimeout=(fn,ms)=>ms>0?(expiry.set(fn,at+ms),fn):timer(fn,ms);
  win.clearTimeout=id=>expiry.delete(id)||clear(id);
  const entity_id='automation.room',revision='d'.repeat(64);
  f.programs={[entity_id]:{revision,partial:true,managed:false}};
  f.sensor={entity_id,state:'on',attributes:{}};
  f.light='script.music';
  f.running=[{entity_id,revision,current:1}];
  await f.app.refresh();await new Promise(resolve=>setImmediate(resolve));
  const script=root.querySelectorAll('[data-native-id]').find(n=>n.getAttribute('data-native-id')===f.light);
  const card=root.querySelectorAll('li.'+member+'[data-member-id]').find(n=>n.getAttribute('data-member-id')==='registry:'+'2'.repeat(32));
  const state=script?.querySelector('.ps-house-overview__native-state');
  const value=card?.querySelector('.ps-device-inventory__report-value');
  assert.ok(state&&value,f.status.textContent);
  assert.equal(state.textContent,'Inaktiv');assert.equal(value.textContent,'Inaktiv');
  for(const [i,label] of ['Läuft','Inaktiv'].entries()){
    f.version=(i?'c':'b').repeat(64);f.token=(i?'f':'e').repeat(64);
    f.readings=[{member_id:'registry:'+'2'.repeat(32),entity_id:f.light,device_id:null,
      state:i?'off':'on',attributes:{},last_updated:'2026-12-20T10:00:0'+(i+1)+'Z'}];
    await f.tick();
    assert.equal(state.textContent,label);assert.equal(value.textContent,label);
  }
  f.readings=undefined;
  for(let i=0;i<3;i++){
    at+=15000;await f.tick();
    assert.deepEqual([...expiry.values()],[at+35000]);
    assert.match(root.textContent,/Laufend laut HA · 1 Lauf/);
    assert.equal(f.reads,2);
  }
  f.running=[];await f.tick();
  assert.equal(expiry.size,0);
  assert.doesNotMatch(root.textContent,/Laufend laut HA/);
  assert.equal(f.commands,undefined);
});

test('A quiet poll after a live light change does not reread the house, another revision still can',async t=>{
  const f=await fixture(t,true,false,true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.polls,1);
  const page=f.root.children[0];
  f.version='b'.repeat(64);
  f.token='e'.repeat(64);
  f.readings=[{member_id:'registry:'+'2'.repeat(32),entity_id:'light.a',device_id:null,state:'on',
    attributes:{brightness:102},last_updated:'2026-12-20T10:00:01Z'}];
  await f.tick();
  assert.equal(f.reads,1);
  f.readings=undefined;
  await f.tick();
  assert.equal(f.reads,1);
  assert.equal(f.root.children[0],page);
  f.version='c'.repeat(64);
  f.content='8'.repeat(64);
  await f.tick();
  assert.equal(f.reads,2);
});

test('A run count does not rebuild the view. A simultaneous non-streamed change still refreshes.',async t=>{
  const f=await fixture(t,true,false,true);
  await new Promise(resolve=>setImmediate(resolve));
  const page=f.root.children[0];
  f.version='b'.repeat(64);
  f.token='e'.repeat(64);
  await f.tick();
  assert.equal(f.reads,1);
  await f.tick();
  assert.equal(f.reads,1);
  await f.tick();
  assert.equal(f.reads,1);
  assert.equal(f.root.children[0],page);
  assert.equal(f.commands,undefined);
  f.version='c'.repeat(64);
  f.content='8'.repeat(64);
  f.token='f'.repeat(64);
  f.readings=[{member_id:'registry:'+'2'.repeat(32),entity_id:'light.a',device_id:null,state:'on',
    attributes:{brightness:102},last_updated:'2026-12-20T10:00:01Z'}];
  await f.tick();
  f.readings=undefined;
  await f.tick();
  assert.equal(f.reads,2);
  assert.equal(f.commands,undefined);
});

test('Frequent non-streamed changes coalesce while the live watch and manual refresh remain usable',async t=>{
  let at=100;
  t.mock.method(performance,'now',()=>at);
  const f=await fixture(t);
  f.version='v2';
  await f.tick();
  assert.equal(f.reads,2);
  const page=f.root.children[0];
  for(let n=3;n<=6;n++){
    at+=12000;
    f.version='v'+n;
    await f.tick();
    assert.equal(f.reads,2);
    assert.equal(f.root.children[0],page);
  }
  at+=12000;
  await f.tick();
  assert.equal(f.reads,3);
  f.version='v7';
  await f.app.refresh();
  assert.equal(f.reads,4);
  assert.equal(f.commands,undefined);
});

test('Continuous player signals cannot starve a pending non-streamed change',async t=>{
  let at=100;
  t.mock.method(performance,'now',()=>at);
  const f=await fixture(t,true,false,true);
  await new Promise(resolve=>setImmediate(resolve));
  const page=f.root.children[0];
  f.content='8'.repeat(64);
  for(let n=0;n<7;n++){
    f.version=String(n+1).repeat(64);
    f.token=f.version;
    await f.tick();
    if(n<6){
      assert.equal(f.reads,1);
      assert.equal(f.root.children[0],page);
    }
    at+=10000;
  }
  assert.equal(f.reads,2);
  assert.equal(f.commands,undefined);
});

// A return poll is cumulative. A new HA run or second light can accompany
// the exact reading that the visible view already applied.
for(const mode of ['counter','two-lights','duplicate','same-percent','device','stamp','unseen','gap','snapshot','same-revision-conflict']){
  test('cumulative return retains only identical verified observations: '+mode,async t=>{
    const f=await fixture(t,true,false,true);
    await new Promise(resolve=>setImmediate(resolve));
    f.sensor={entity_id:'light.b',state:'off',attributes:{friendly_name:'Decke'},last_updated:'2026-12-20T10:00:00Z'};
    await f.app.refresh();
    await new Promise(resolve=>setImmediate(resolve));
    const lamp={member_id:'registry:'+'2'.repeat(32),entity_id:'light.a',device_id:null,state:'on',
      attributes:{brightness:127},last_updated:'2026-12-20T10:00:01.000005Z'};
    f.version='b'.repeat(64);f.token='e'.repeat(64);
    f.readings=[structuredClone(lamp)];
    await f.tick();
    assert.equal(f.reads,2);
    f.doc.hidden=true;f.fire('visibilitychange');
    assert.equal(f.root.textContent,'');
    if(mode!=='same-revision-conflict'){f.version='c'.repeat(64);f.token='f'.repeat(64);}
    f.readings=[structuredClone(lamp)];
    if(mode==='two-lights')f.readings.unshift({...lamp,member_id:'registry:'+'3'.repeat(32),
      entity_id:'light.b',attributes:{brightness:204},last_updated:'2026-12-20T10:00:02Z'});
    if(mode==='duplicate')f.readings.push(structuredClone(lamp));
    if(mode==='same-percent'||mode==='same-revision-conflict')f.readings[0].attributes.brightness=128;
    if(mode==='device')f.readings[0].device_id='other';
    if(mode==='stamp')f.readings[0].last_updated='2026-12-20T10:00:01.000004Z';
    if(mode==='unseen')f.readings=[{...lamp,member_id:'registry:'+'3'.repeat(32),entity_id:'light.b',
      state:'off',attributes:{},last_updated:f.sensor.last_updated}];
    if(mode==='gap')f.gap=true;
    if(mode==='snapshot')f.content='7'.repeat(64);
    f.doc.hidden=false;f.fire('visibilitychange');
    await new Promise(resolve=>setImmediate(resolve));
    const reuse=mode==='counter'||mode==='two-lights';
    assert.equal(f.reads,reuse?2:3);
    if(reuse)assert.match(f.root.textContent,/Ein · 50 %/);
    if(mode==='two-lights')assert.match(f.root.textContent,/Ein · 80 %/);
    assert.equal(f.commands,undefined);
    assert.equal(f.timers.size,1);
  });
}

for(const mode of ['same','different-raw','older','duplicate','other-snapshot','new-stamp']){
  test('second visible return checks cumulative rows even with unchanged revision: '+mode,async t=>{
    const f=await fixture(t,true,false,true);
    await new Promise(resolve=>setImmediate(resolve));
    const hide=()=>{f.doc.hidden=true;f.fire('visibilitychange');};
    const show=async()=>{f.doc.hidden=false;f.fire('visibilitychange');await new Promise(resolve=>setImmediate(resolve));};
    hide();
    f.token='b'.repeat(64);f.version='e'.repeat(64);
    const sample={member_id:'registry:'+'2'.repeat(32),entity_id:'light.a',device_id:null,state:'on',
      attributes:{brightness:127},last_updated:'2026-12-20T10:00:01.000005Z'};
    f.readings=[sample];await show();
    assert.equal(f.reads,1);assert.match(f.root.textContent,/Ein · 50 %/);
    hide();
    f.readings=[structuredClone(sample)];
    if(mode==='different-raw')f.readings[0].attributes.brightness=128;
    if(mode==='older')f.readings[0].last_updated='2026-12-20T10:00:01.000004Z';
    if(mode==='new-stamp')f.readings[0].last_updated='2026-12-20T10:00:01.000006Z';
    if(mode==='duplicate')f.readings.push(structuredClone(sample));
    if(mode==='other-snapshot')f.content='7'.repeat(64);
    await show();
    assert.equal(f.reads,mode==='same'?1:2);
    assert.equal(f.commands,undefined);
  });
}

for(const cause of ['cancelled','admin_required','new-read']){
  test('only a transport cancellation before pagehide may retain the current pane: '+cause,async t=>{
    const {takePane}=await import('../pilotsuite/web/ha-presentation.mjs');
    const f=await fixture(t,true),store=new Map(),zone_id='ha-zone-'+'1'.repeat(32);
    f.win.sessionStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
    f.viewKeys={[zone_id]:'c'.repeat(64)};
    await f.app.refresh();
    f.picker.value=zone_id;f.picker.dispatchEvent(new Event('change'));
    if(cause==='admin_required')f.error=cause;
    else f.cancelFetch=true;
    await f.tick();
    assert.equal(f.root.textContent,'');
    assert.equal(store.size,0);
    if(cause==='new-read'){
      f.viewKeys={};await f.app.refresh();
    }
    f.win.dispatchEvent(new Event('pagehide'));
    const view={events:{connected:true},zones:[{scope:{zone_id}}],view_keys:{[zone_id]:'c'.repeat(64)}};
    if(cause==='cancelled'){
      assert.equal(store.size,1);
      assert.deepEqual(Object.keys(JSON.parse([...store.values()][0])).sort(),['at','key','section','tab']);
      assert.deepEqual(takePane(f.doc,view),{zone_id,module:null,section:'detail'});
    }
    assert.equal(store.size,0);
    assert.equal(takePane(f.doc,view),null);
  });
}
