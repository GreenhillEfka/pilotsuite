'use strict';
// Two local, equal-name lamps and one simulated HA App frame. No real requests.
const test=require('node:test');
const assert=require('node:assert/strict');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

async function setup(t){
  const {originalControls}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {memberTools}=await import('../pilotsuite/web/ha-member.mjs');
  const frame=new EventTarget(),paint=[],requests=[],opened=[];
  const view=Object.assign(new EventTarget(),{frameElement:frame,scrollY:731,
    requestAnimationFrame:fn=>paint.push(fn),setTimeout,clearTimeout});
  Object.assign(frame,{localName:'iframe',isConnected:true,contentWindow:view,
    getRootNode:()=>({host:{localName:'ha-panel-app'}})});
  const doc=Object.assign(new EventTarget(),{hidden:false,body:{},hasFocus:()=>true,defaultView:view,
    createElement(localName){return {localName,ownerDocument:doc,isConnected:true,dataset:{},children:[],
      setAttribute(){},getAttribute(key){return this[key];},append(...nodes){this.children.push(...nodes);},
      focus(options){assert.equal(options?.preventScroll,true);doc.activeElement=this;},
      requestSubmit(){assert.equal(localName,'form');let stopped=false;
        this.onsubmit({submitter:null,preventDefault:()=>{stopped=true;}});
        assert.equal(stopped,true,'no unverified form navigation');}};}});
  doc.activeElement=doc.body;
  const rows=['left','right'].map((key,i)=>({member_id:'registry:'+String(i+1).repeat(32),entity_id:'light.'+key,
    label:'Licht',domain:'light',snapshot_id:'s'}));
  const zone={scope:{zone_id:'workshop',tag:'room',snapshot_id:'s'},input:{deviceContent:{entity_metadata:rows},
    scopeAliasInput:{preparation:{registry_member_links:[]}}}};
  const cards=new Map(rows.map(row=>{
    const card=doc.createElement('li');
    card.getAttribute=k=>k==='data-member-id'?row.member_id:null;
    card.querySelector=selector=>selector.startsWith('form')?card.children[0]?.children[0]:null;
    return [row.member_id,card];
  }));
  const state={current:true,serial:0,selected:rows[1].member_id};
  const current=()=>state.current;
  const tools=originalControls(doc,zone,cards,current,()=>state.serial);
  memberTools({ownerDocument:doc,querySelectorAll:()=>cards.values()},zone,{layout_ref:'ref'},current,
    undefined,undefined,tools.pointCheck);
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const gate=Promise.withResolvers();
    requests.push({url,body:JSON.parse(init.body),reply:entity_id=>gate.resolve({status:'verified',entity_id})});
    return {ok:true,json:()=>gate.promise};
  });
  frame.addEventListener('hass-more-info',e=>{
    opened.push([e.detail.entityId,doc.activeElement]);
    doc.activeElement=doc.body;view.dispatchEvent(new Event('blur'));
  });
  const back=()=>{view.dispatchEvent(new Event('focus'));for(const fn of paint.splice(0))fn();};
  const tap=(canvas,id=state.selected)=>tools.originalPoint(id,canvas,()=>state.selected===id);
  return {doc,view,tools,requests,opened,rows,state,tap,back,cards};
}

for(const kind of ['brain-point','segment-point'])test(kind+' · nur die bestätigte Entität öffnet ihre HA-Karte, Rückkehr auf den Canvas',async t=>{
  const {doc,view,requests,opened,rows,tap,back}=await setup(t);
  const canvas=doc.createElement('canvas');canvas.dataset.cardOrigin=kind;
  const {entity_id,member_id}=rows[1];
  assert.equal(requests.length,0);
  tap(canvas);
  assert.equal(doc.activeElement,canvas);
  assert.equal(requests.length,1);assert.equal(opened.length,0);
  assert.equal(requests[0].url,'./original');
  assert.deepEqual(requests[0].body,{ref:'ref',zone_id:'workshop',label_id:'room',member_id,entity_id});
  requests[0].reply(entity_id);await tick();
  assert.deepEqual(opened,[[entity_id,canvas]]);
  back();assert.equal(doc.activeElement,canvas);
  assert.equal(requests.length,1);assert.equal(view.scrollY,731);
});

test('Kein Original bei Wechsel von Punkt, Zone, Fokus, Identität oder bei ungeprüfter Rückmeldung',async t=>{
  const {doc,requests,opened,rows,state,tap,tools}=await setup(t);
  const canvas=doc.createElement('canvas');canvas.dataset.cardOrigin='brain-point';
  const [left,right]=rows;
  tap(doc.createElement('button'));tap(canvas,'missing');tap(canvas,left.member_id);
  tools.originalPoint(right.member_id,canvas);
  assert.equal(requests.length,0);
  for(const reason of ['other','zone','focus','response','detached','gesture','row']){
    tap(canvas);
    const request=requests.at(-1);
    if(reason==='other')state.selected=left.member_id;
    if(reason==='zone')state.current=false;
    if(reason==='focus')doc.activeElement=doc.body;
    if(reason==='detached')canvas.isConnected=false;
    if(reason==='gesture')state.serial++;
    if(reason==='row')rows[1]={...right};
    request.reply(reason==='response'?left.entity_id:right.entity_id);await tick();
    assert.equal(opened.length,0,reason);
    state.selected=right.member_id;state.current=true;canvas.isConnected=true;rows[1]=right;
  }
  assert.equal(requests.length,7);
});

test('Eine neue Originaltaste verdrängt den alten Punkttipp und behält ihren eigenen Rückweg',async t=>{
  const {doc,requests,opened,rows,state,tap,tools,back}=await setup(t);
  const canvas=doc.createElement('canvas');canvas.dataset.cardOrigin='segment-point';
  const button=doc.createElement('button');
  tap(canvas);state.serial++;
  tools.original(rows[0].member_id,button);
  requests[1].reply(rows[0].entity_id);await tick();
  requests[0].reply(rows[1].entity_id);await tick();
  assert.deepEqual(opened,[[rows[0].entity_id,button]]);
  back();assert.equal(doc.activeElement,button);
});

test('Segment ↔ Brain nimmt das exakte Familienmitglied mit, bei Gerätewahl bleibt der Zielpunkt leer',async()=>{
  const {brainSurfaceView}=await import('../pilotsuite/web/ha-presentation.mjs');
  const scope={zone_id:'z',snapshot_id:'s',revision:'r'};
  const row={member_id:'light-id',entity_id:'light.left',snapshot_id:'s',device_id:'dev'};
  const rows=[row,{...row,member_id:'other',entity_id:'light.right',device_id:'other-dev'},
    {...row,member_id:'loose',entity_id:'input_number.helper',device_id:null}];
  const zone={scope,input:{deviceContent:{entity_metadata:rows}}},region={scope,geometry:{shape_id:'frontal'}};
  const orbit={yaw:-.2,pitch:.1,zoom:2.5},segment={yaw:.7,pitch:.5,zoom:1.6};
  const first=Object.freeze({zone_id:'z',shape_id:'frontal',orbit,segment,
    level:'zone',device_id:null,member_id:null,segmentDevice:null,segmentMember:'light-id',segmentZoneFrame:true});
  const forward=view=>brainSurfaceView(view,zone,region,'brain');
  const back=view=>brainSurfaceView(view,zone,region,'segment');
  const inBrain=forward(first);
  assert.equal(inBrain.level,'member');assert.equal(inBrain.frameFamily,true);
  assert.equal(inBrain.member_id,'light-id');assert.equal(inBrain.device_id,'dev');
  assert.equal(inBrain.segmentDevice,'dev');assert.deepEqual(inBrain.orbit,{...orbit,zoom:1});
  assert.deepEqual(inBrain.segment,segment);
  const inZone=back({...inBrain,member_id:'other',device_id:null,zoneFrame:true});
  assert.equal(inZone.segmentMember,'other');assert.equal(inZone.segmentDevice,'other-dev');
  assert.notEqual(inZone.segmentZoneFrame,true);
  assert.deepEqual(inZone.segment,{...segment,zoom:1});assert.equal(segment.zoom,1.6);assert.equal(orbit.zoom,2.5);
  const group=forward({...first,segmentDevice:'dev',segmentMember:null});
  assert.equal(group.level,'device');assert.equal(group.member_id,null);
  assert.equal(back(group).segmentDevice,'dev');assert.equal(back(group).segmentMember,null);
  const loose=forward({...first,segmentMember:'loose'});
  assert.equal(loose.member_id,'loose');assert.equal(loose.device_id,null);
  assert.notEqual(loose.frameFamily,true);
  for(const change of [{zone_id:'other'},{shape_id:'other'},{segmentDevice:'other-dev'},{segmentMember:'missing'},{segment:null}])
    assert.equal(forward({...first,...change}),null);
  assert.equal(brainSurfaceView(first,zone,{...region,scope:{...scope,snapshot_id:'old'}},'brain'),null);
  rows.push({...row});
  assert.equal(forward(first),null);
});

test('Die Gerätekarte öffnet denselben eindeutigen Klimasollwert wie der Brain-Punkt ohne Ausführung',async()=>{
  const {climateShortcut}=await import('../pilotsuite/web/ha-presentation.mjs');
  const {climateIntent}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const row={member_id:'m',entity_id:'climate.room',domain:'climate'};
  const entry={row,value:{state:'heat'},climateTarget:{target:21.5,unit:'°C'}};
  const card={isConnected:true,getAttribute:key=>key==='data-member-id'?'m':null};
  const calls=[],actions={openEntity:(...args)=>calls.push(args)};
  const origin={isConnected:true};let active=true;
  const current=()=>active;
  const target=climateShortcut(card,entry,actions,current);
  assert.equal(target.title,climateIntent(entry).title);
  assert.equal(calls.length,0);
  target.invoke(origin);
  assert.deepEqual(calls,[[row,current,origin,'climate.set_temperature',{temperature:21.5}]]);
  entry.climateTarget.target=22;target.invoke(origin);
  entry.climateTarget.target=21.5;active=false;target.invoke(origin);
  assert.equal(calls.length,1);
  active=true;
  assert.equal(climateShortcut(card,{...entry,climateTarget:null},actions,current),null);
  assert.equal(climateShortcut(card,{...entry,value:{state:'unavailable'}},actions,current),null);
  assert.equal(climateShortcut(card,{...entry,row:{...row,member_id:'foreign'}},actions,current),null);
});

test('HA-Rückweg hält den sichtbaren Öffner und Livehinweis fest, neue Gesten haben Vorrang',async t=>{
  const {doc,view,rows,tap,requests,back,state}=await setup(t);
  const live={textContent:'Live · Werte aktuell',hidden:false};
  doc.getElementById=id=>id==='ps-live'?live:null;
  const canvas=doc.createElement('canvas');
  canvas.dataset.cardOrigin='segment-point';
  const shifts=[];
  Object.assign(view,{innerWidth:1044,innerHeight:900,scrollBy({top,behavior}){
    assert.equal(behavior,'instant');shifts.push(top);view.scrollY+=top;
  }});
  canvas.getBoundingClientRect=()=>({top:1042-view.scrollY,bottom:1460-view.scrollY});
  for(const scenario of ['normal','host','wheel','touchstart','resize','stale','inflight']){
    view.scrollY=731;
    view.innerWidth=1044;
    state.serial++;
    shifts.length=0;
    tap(canvas);
    assert.equal(live.textContent,'Live · Werte aktuell');
    if(scenario==='inflight')view.scrollY-=100;
    requests.at(-1).reply(rows[1].entity_id);await tick();
    view.scrollY-=85;
    if(scenario==='host')doc.activeElement=canvas;
    if(['wheel','touchstart'].includes(scenario))doc.dispatchEvent(new Event(scenario));
    if(scenario==='resize')view.innerWidth=820;
    if(scenario==='stale')state.serial++;
    back();
    assert.equal(live.textContent,'Live · Werte aktuell');
    assert.deepEqual(shifts,['normal','host','inflight'].includes(scenario)?[85]:[],scenario);
    doc.dispatchEvent(new Event('pointerdown'));
  }
});

test('Später Bildaufbau nach HA-Rückkehr verliert den Fokus nicht und übergeht keine Entscheidung',async t=>{
  const {doc,view,rows,tap,requests,state}=await setup(t);
  const canvas=doc.createElement('canvas');
  canvas.dataset.cardOrigin='brain-point';
  let final,paint;
  view.requestAnimationFrame=fn=>{paint=fn;};
  view.setTimeout=(fn,ms)=>{if(ms===600)final=fn;return ms;};
  view.clearTimeout=()=>{};
  for(const scenario of ['late','gesture','retired','other','outside']){
    state.current=true;
    doc.hasFocus=()=>true;
    tap(canvas);
    requests.at(-1).reply(rows[1].entity_id);await tick();
    view.dispatchEvent(new Event('focus'));
    if(scenario==='gesture')doc.dispatchEvent(new Event('touchstart'));
    if(scenario==='retired')state.current=false;
    if(scenario==='other')doc.activeElement=doc.createElement('button');
    if(scenario==='outside')doc.hasFocus=()=>false;
    const expected=scenario==='late'?canvas:doc.activeElement;
    final();assert.equal(doc.activeElement,expected,scenario);
    doc.activeElement=doc.body;doc.hasFocus=()=>true;state.current=true;
    paint();assert.equal(doc.activeElement,doc.body);
  }
});

test('Sichtbarer Originalknopf behält den Platz ab der Auswahl, späteres Scrollen hat Vorrang',async t=>{
  for(const phase of ['press','verify','late','wheel','touchmove','resize','change'])await t.test(phase,async t=>{
    const {doc,view,rows,tools,requests,back}=await setup(t);
    const button=doc.createElement('button');
    button.dataset.brainOriginal=rows[1].member_id;
    button.closest=s=>s.includes('data-brain-original')?button:null;
    const timers=new Map();
    Object.assign(view,{innerWidth:1044,innerHeight:900,
      setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout(ms){timers.delete(ms);},
      scrollBy({top,behavior}){assert.equal(behavior,'instant');view.scrollY+=top;}
    });
    const y=()=>1300-view.scrollY;
    button.getBoundingClientRect=()=>({top:y(),bottom:y()+44});
    const start=y();
    const press=new Event('pointerdown');
    Object.defineProperty(press,'target',{value:button});
    doc.dispatchEvent(press);
    if(phase==='press')view.scrollY-=156;
    tools.original(rows[1].member_id,button);
    if(phase==='resize')view.innerHeight=840;
    if(phase==='wheel'||phase==='touchmove')doc.dispatchEvent(new Event(phase));
    if(!['press','late','change'].includes(phase))view.scrollY-=156;
    requests.at(-1).reply(rows[1].entity_id);await tick();
    back();
    if(phase==='change')button.dataset.brainOriginal=rows[0].member_id;
    if(['late','change'].includes(phase))view.scrollY-=156;
    timers.get(600)?.();
    assert.equal(y()-start,['press','verify','late'].includes(phase)?0:156);
    assert.equal(requests.length,1);
  });
});
