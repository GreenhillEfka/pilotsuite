'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

const start=Date.UTC(2026,11,30,9,0)*1000, minute=60e6, end=start+120*minute;
const scope={zone_id:'room',revision:4,snapshot_id:'sample'}, member_id='registry:fixture',entity_id='sensor.room';
const el=tag=>({tag,children:[],attrs:{},append(...nodes){this.children.push(...nodes);},
  setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;}});
const doc={createElement:el,createElementNS(ns,tag){assert.equal(ns,'http://www.w3.org/2000/svg');return el(tag);}};
const walk=node=>[node,...node.children.flatMap(walk)];

async function chart(rows,{unit='°C',coverage,source}={}){
  const {selectedMeasurement}=await import('../pilotsuite/web/ha-member.mjs');
  const {projectNativeZoneSnapshot}=await import('../pilotsuite/web/native-zone-snapshot.mjs');
  const {projectMeasurementHistory}=await import('../pilotsuite/web/measurement-history-projection.mjs');
  const {projectZoneDeviceInventory}=await import('../pilotsuite/web/zone-device-inventory.mjs');
  const {renderZoneDeviceInventory}=await import('../pilotsuite/web/zone-device-inventory-visual.mjs');
  const {zone_id,revision,snapshot_id}=scope;
  const membership_aliases=[{member_id,entity_id,basis:['direct']}];
  const entity_metadata=[{snapshot_id,member_id,entity_id,domain:'sensor',device_id:null,device_label:null,
    device_class:null,label:'Room',aliases:[],original_target:null}];
  const input={deviceContent:{entity_metadata},scopeAliasInput:{module_ids:[],
    preparation:{registry_member_links:[{entity_id,member_id,stock_member:{unit}}]}}};
  const samples=rows.map(([t,v])=>({timestamp_us:start+t*minute,status:typeof v==='number'?'recorded':v,
    value:typeof v==='number'?v:null,unit:typeof v==='number'?unit:null}));
  const selected=selectedMeasurement({scope,input},member_id,
    {status:'history',entity_id,unit,window:{start_us:start,end_us:end},samples});
  const zone=projectNativeZoneSnapshot({zone_id,revision,module_ids:selected.scopeAliasInput.module_ids,
    assignments:[],memberships:membership_aliases},{snapshot_id,records:[{snapshot_id,numeric:41,
      entity:{entity_id,state:'41',attributes:{unit_of_measurement:unit}}}]});
  const p=projectZoneDeviceInventory({scope,zone_projection:zone,membership_aliases,entity_metadata});
  const [{request_id,...request}]=selected.appRequests.historyRequests;
  if(source)request.context.source_id=source;
  if(coverage)request.coverage=coverage.map(([a,b,status])=>({context:request.context,
    start_us:start+a*minute,end_us:start+b*minute,status}));
  const result=projectMeasurementHistory({zone,...request});
  const entry={scope:request.context.scope,request_id,result};
  const tree=walk(renderZoneDeviceInventory(doc,p,scope,{stockSnapshotText:r=>r.state,
    historyBindings:[{member_id,request_id,entry}]}));
  const select=tag=>tree.filter(n=>n.tag===tag);
  const caption=key=>tree.find(n=>n.className==='ps-device-inventory__history-'+key)?.textContent;
  return {labels:select('text'),points:select('circle'),lines:select('polyline'),caption};
}

test('direct Recorder marks a real zero with time when overall coverage is unknown',async()=>{
  const {labels,points,lines,caption}=await chart([[95,0],[4,8],[42,'unavailable']]);
  assert.equal(points.length,2);
  assert.equal(lines.length,0);
  assert.equal(points.at(-1).attrs['data-latest-recorded'],'true');
  assert.equal(caption('latest-value'),'Letzter aufgezeichneter Messpunkt: 0 °C');
  assert.match(caption('latest-time'),/10:35:00 UTC/);
  assert.ok(caption('gap-note'));
  assert.equal(labels.map(n=>n.textContent).join(' '),'zuletzt 0 °C · 10:35 UTC');
});

test('high, low and single point labels stay beside the marker in the reserved viewBox',async()=>{
  for(const rows of [[[0,-8],[119,25.123]],[[0,15],[119,-25.125]],[[5,0]],[[1,2],[119,2]]]){
    const {labels,points}=await chart(rows,{unit:'kWh'});
    assert.equal(labels.length,3);
    const marker=points.at(-1).attrs;
    assert.equal(labels[1].textContent,rows.at(-1)[1]+' kWh');
    for(const [i,{attrs:a}] of labels.entries()){
      assert.ok(+a.x>=+marker.cx+8 && +a.x + +a.textLength<=215);
      assert.ok(+a.y>=+a['font-size'] && +a.y<=79);
      if(i)assert.ok(+a.y - +labels[i-1].attrs.y >= +a['font-size']+1);
      assert.equal(a.lengthAdjust,'spacingAndGlyphs');
    }
  }
});

test('covered final value keeps supplied segments, duplicate agreeing samples and a single label',async()=>{
  const c=await chart([[0,25],[10,2],[45,'missing'],[98,0],[120,0],[120,0]],
    {unit:'lx',coverage:[[0,120,'covered']]});
  assert.equal(c.lines.length,2);
  assert.equal(c.points.length,5);
  assert.deepEqual(c.labels.map(x=>x.textContent),['0 lx']);
  await assert.rejects(chart([[120,1],[120,2]]),/contradictory samples/);
});

test('later gap samples or explicit trailing breaks suppress the extra label only',async()=>{
  for(const gap of ['missing','unavailable','unknown']){
    const c=await chart([[120,gap],[50,19]]);
    assert.equal(c.labels.length,0);
    assert.ok(c.caption('latest-value').endsWith('19 °C'));
  }
  for(const status of ['unknown','unavailable',null]){
    const coverage=[[0,60,'covered']];
    if(status)coverage.push([60,120,status]);
    assert.equal((await chart([[50,19]],{coverage})).labels.length,0);
  }
  assert.equal((await chart([[100,'unknown']])).labels.length,0);
});

test('long numbers or units and other supplied sources keep the original text-only annotation',async()=>{
  for(const [v,opts] of [[123456789.5,{}],[2,{unit:'very-long-unit'}],[3,{source:'other'}]]){
    const c=await chart([[80,v]],opts);
    assert.equal(c.labels.length,0);
    assert.ok(c.caption('latest-value').endsWith(v+' '+(opts.unit??'°C')));
  }
});

test('explicit original opens the exact HA dialog in the app frame only after verification',async t=>{
  const {inlineOriginal}=await import('../pilotsuite/web/ha-member.mjs');
  const element=new EventTarget(),view={frameElement:element},host={localName:'ha-panel-app'};
  Object.assign(element,{localName:'iframe',isConnected:true,contentWindow:view,getRootNode:()=>({host})});
  const seen=[],requests=[];
  element.addEventListener('hass-more-info',e=>seen.push([e.detail,e.composed,e.bubbles]));
  const member={ref:'local',zone_id:'a',member_id:'m',label_id:'label',entity_id:'sensor.lux'};
  let next;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    requests.push([url,init.method,init.headers['X-PilotSuite-View'],JSON.parse(init.body)]);
    assert.equal(init.redirect,'error');
    return {ok:true,json:()=>next};
  });
  const doc={defaultView:view,hidden:false};
  const begin=()=>inlineOriginal(doc,member,()=>true);
  next={status:'verified',entity_id:'sensor.lux'};
  assert.equal(await begin(),true);
  assert.deepEqual(requests,[['./original','POST','zones',member]]);
  assert.deepEqual(seen,[[{entityId:'sensor.lux'},true,true]]);
  for(const change of ['stale','hidden','other','frame']){
    const gate=Promise.withResolvers();
    next=gate.promise;
    let current=true;
    const pending=inlineOriginal(doc,member,()=>current);
    if(change==='stale')current=false;
    if(change==='hidden')doc.hidden=true;
    if(change==='frame')view.frameElement=null;
    gate.resolve({status:'verified',entity_id:change==='other'?'sensor.other':'sensor.lux'});
    assert.equal(await pending,false);
    doc.hidden=false;view.frameElement=element;
  }
  host.localName='other-panel';
  assert.equal(begin(),null);
  assert.equal(requests.length,5);assert.equal(seen.length,1);
});

test('mouse activation of the native card keeps its own focus, indirect requests preserve their origin',async t=>{
  const {memberTools}=await import('../pilotsuite/web/ha-member.mjs');
  const frame=new EventTarget(),view={frameElement:frame},host={localName:'ha-panel-app'};
  Object.assign(frame,{localName:'iframe',isConnected:true,contentWindow:view,getRootNode:()=>({host})});
  const doc={defaultView:view,hidden:false,body:{},createElement(tag){
    return {tag,items:[],isConnected:true,append(...els){this.items.push(...els)},setAttribute(){},
      focus(options){assert.equal(options.preventScroll,true);doc.activeElement=this;}};
  }};
  const row={member_id:'m',label:'Lampe',entity_id:'light.test',domain:'light'};
  const card=Object.assign(doc.createElement('li'),{querySelector:()=>null,getAttribute:()=>row.member_id});
  const zone={scope:{zone_id:'z',tag:'t'},input:{deviceContent:{entity_metadata:[row]},
    scopeAliasInput:{preparation:{registry_member_links:[]}}}};
  const seen=[];
  frame.addEventListener('hass-more-info',()=>seen.push(doc.activeElement));
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:()=>({status:'verified',entity_id:row.entity_id})}));
  const controls=memberTools({ownerDocument:doc,querySelectorAll:()=>[card]},zone,{layout_ref:'view'},()=>true);
  const launch=controls.get('m'),form=card.items[0].items[0],fromBrain=doc.createElement('button');
  doc.activeElement=doc.body;
  form.onsubmit({submitter:launch,preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(seen.length,1);
  assert.equal(seen[0]===launch,true,'WebKit pointer must leave a focus target for the native dialog');
  doc.activeElement=fromBrain;
  form.onsubmit({submitter:null,preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(seen[1]===fromBrain,true);
  form.onsubmit({submitter:launch,preventDefault(){}});
  doc.activeElement=fromBrain;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(seen.length,2,'a focus change cancels a delayed original');
});

test('the native dialog returns focus once to the same live opener, without replaying a submission',async t=>{
  const {memberTools}=await import('../pilotsuite/web/ha-member.mjs');
  const frame=new EventTarget(),view=new EventTarget(),host={localName:'ha-panel-app'};
  const paint=[];
  Object.assign(view,{frameElement:frame,requestAnimationFrame:fn=>paint.push(fn),setTimeout,clearTimeout});
  Object.assign(frame,{localName:'iframe',isConnected:true,contentWindow:view,getRootNode:()=>({host})});
  let current=true,requests=0,opens=0,restored=0;
  const doc=Object.assign(new EventTarget(),{defaultView:view,hidden:false,body:{},hasFocus:()=>true,
    createElement(tag){return {tag,items:[],dataset:{},isConnected:true,append(...els){this.items.push(...els);},
      setAttribute(){},checkVisibility(){return !this.hidden;},
      focus(options){assert.equal(options.preventScroll,true);doc.activeElement=this;restored++;}};}});
  const row={member_id:'m',label:'Lampe',entity_id:'light.test',domain:'light'};
  const card=Object.assign(doc.createElement('li'),{querySelector:()=>null,getAttribute:()=>row.member_id});
  const zone={scope:{zone_id:'z',tag:'t'},input:{deviceContent:{entity_metadata:[row]},
    scopeAliasInput:{preparation:{registry_member_links:[]}}}};
  const root={ownerDocument:doc,querySelectorAll:()=>[card]};
  const launch=memberTools(root,zone,{layout_ref:'view'},()=>current).get('m'),form=card.items[0].items[0];
  t.mock.method(globalThis,'fetch',async()=>{requests++;return {ok:true,json:()=>({status:'verified',entity_id:row.entity_id})};});
  frame.addEventListener('hass-more-info',()=>{
    opens++;
    doc.activeElement=doc.body;
    view.dispatchEvent(new Event('blur'));
  });
  const back=()=>{
    view.dispatchEvent(new Event('focus'));
    for(const fn of paint.splice(0))fn();
  };
  const cases=['direct','indirect','different control','pointer','retired','removed','hidden','disabled',
    'different member','new frame','pagehide','visibilitychange','interrupted return',
    'transient focus','transient then picker','transient then interaction','transient then stale','focus refused'];
  for(const scenario of cases){
    const button=doc.createElement('button');
    button.dataset.brainOriginal='m';
    const direct=scenario==='direct',origin=direct?launch:button;
    doc.activeElement=direct?doc.body:button;
    form.onsubmit({submitter:direct?launch:null,preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(doc.activeElement===doc.body);
    restored=0;
    if(scenario==='retired')current=false;
    if(scenario==='removed')button.isConnected=false;
    if(scenario==='disabled')button.disabled=true;
    if(scenario==='hidden')button.hidden=true;
    if(scenario==='different member')button.dataset.brainOriginal='other';
    if(scenario==='new frame')view.frameElement=null;
    if(scenario==='different control')doc.activeElement=launch;
    if(scenario==='pointer')doc.dispatchEvent(new Event('pointerdown'));
    if(scenario==='pagehide')view.dispatchEvent(new Event('pagehide'));
    if(scenario==='visibilitychange')doc.dispatchEvent(new Event('visibilitychange'));
    if(scenario==='interrupted return'){
      view.dispatchEvent(new Event('focus'));
      doc.dispatchEvent(new Event('keydown'));
    }
    if(scenario.startsWith('transient')){
      // The host briefly focuses the frame before a second dialog transition.
      // Only a later return to an empty, still-current document may refocus it.
      doc.hasFocus=()=>false;
      view.dispatchEvent(new Event('focus'));
      view.dispatchEvent(new Event('blur'));
      for(const fn of paint.splice(0))fn();
      assert.equal(restored,0);
      doc.hasFocus=()=>true;
      if(scenario==='transient then picker')doc.activeElement=launch;
      if(scenario==='transient then interaction')doc.dispatchEvent(new Event('pointerdown'));
      if(scenario==='transient then stale')current=false;
    }
    if(scenario==='focus refused'){
      const take=button.focus;
      button.focus=()=>{};
      back();
      button.focus=take;
      assert.equal(restored,0);
    }
    back();
    assert.equal(restored,direct||['indirect','transient focus','focus refused'].includes(scenario)?1:0,scenario);
    if(restored)assert.ok(doc.activeElement===origin);
    current=true;view.frameElement=frame;doc.activeElement=doc.body;
    view.dispatchEvent(new Event('blur'));back();
    assert.ok(doc.activeElement===doc.body,'retire after return or cancellation');
  }
  assert.equal(requests,cases.length);
  assert.equal(opens,cases.length);
});
