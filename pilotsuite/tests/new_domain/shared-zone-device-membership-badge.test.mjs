/* Explicit same-snapshot shared membership badge on the existing local Devices row.
 * Actual ordinary Host -> W02 -> App/House -> Selected -> DeviceContent -> Visual.
 * Fictional supplied data only. No browser, provider, route, command or live effect. */
import test from 'node:test';
import assert from 'node:assert/strict';

const P='ps-device-inventory__', OMIT=Symbol('omitted');
const SNAP='fictive-share-snapshot';
const A='fictive-zone-a', B='fictive-zone-b', C='fictive-zone-c';
const ids={lux:'stable-lux',missing:'stable-missing',unknown:'stable-unknown',conflict:'stable-conflict',
  local:'stable-local',camera:'stable-camera',other:'stable-other'};
const native={
  [ids.lux]:'sensor.fictive_lux',[ids.missing]:'sensor.fictive_missing',
  [ids.unknown]:'binary_sensor.fictive_unknown',[ids.conflict]:'light.fictive_conflict',
  [ids.local]:'light.fictive_local',[ids.camera]:'camera.fictive_still',[ids.other]:'light.fictive_other'
};
const tags=new Set(['section','article','div','p','h2','h3','h4','h5','h6','dl','dt','dd','ul','li','details','summary','figure','figcaption']);
const svgNS='http://www.w3.org/2000/svg';
function documentFixture(){
  const document={created:[],appendCalls:[],createElement(tag){assert.ok(tags.has(tag),tag);return make(tag,null);},
    createElementNS(ns,tag){assert.equal(ns,svgNS);assert.ok(['svg','polyline','circle'].includes(tag),tag);return make(tag,ns);}};
  function make(tag,ns){
    const e={nodeType:1,tagName:tag,namespaceURI:ns,ownerDocument:document,parentNode:null,className:'',children:[],attributes:new Map(),ownText:'',
      set textContent(value){assert.equal(typeof value,'string');this.ownText=value;this.children=[];},
      get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');},
      setAttribute(key,value){assert.equal(typeof value,'string');assert.ok(!key.startsWith('on'));this.attributes.set(key,value);},
      getAttribute(key){return this.attributes.get(key)??null;},
      append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);assert.strictEqual(node.ownerDocument,document);node.parentNode=this;this.children.push(node);}
        document.appendCalls.push({parent:this,nodes});},
      set innerHTML(_){assert.fail('no markup insertion');},addEventListener(){assert.fail('no event binding');}};
    document.created.push(e);return e;
  }
  return document;
}
const walk=e=>[e,...e.children.flatMap(walk)];
const cls=(e,k)=>walk(e).filter(x=>x.className.split(' ').includes(k)||String(x.getAttribute('class')??'').split(' ').includes(k));
const one=a=>{assert.equal(a.length,1);return a[0];};
const row=(e,id)=>one(walk(e).filter(x=>x.getAttribute('data-member-id')===id));
function tree(e,excluded=new Set()){
  return [e.tagName,e.namespaceURI,e.className,e.ownText,[...e.attributes],e.children.filter(n=>!excluded.has(n)).map(n=>tree(n,excluded))];
}
const badgeText=n=>'In mehreren Zonen genutzt · '+n+' ausdrücklich zugeordnete Zonen in dieser Ansicht; kein Nachweis aktueller Nutzung.';
function assertBadges(root,expected){
  const found=cls(root,P+'shared-zones');assert.equal(found.length,expected.length);
  const exactNodes=new Set();
  for(const [id,count] of expected){
    const r=row(root,id),summary=one(cls(r,P+'member-summary')),b=one(cls(summary,P+'shared-zones'));
    assert.equal(b.tagName,'p');assert.equal(b.textContent,badgeText(count));
    assert.equal(b.getAttribute('data-zone-membership-count'),String(count));
    assert.equal(b.getAttribute('data-member-id'),null);
    assert.equal(b.children.length,0);assert.strictEqual(b.parentNode,summary);
    exactNodes.add(b);
  }
  assert.deepEqual(new Set(found),exactNodes);
  return exactNodes;
}
function make(zone,revision){
  const local=zone===A;
  const specs=local?
    [[ids.lux,'0',{numeric:0,unit:'lx'}],[ids.missing,OMIT,{}],[ids.unknown,'unknown',{}],
     [ids.conflict,'off',{}],[ids.local,'on',{}],[ids.camera,'idle',{}]]:
    zone===B?
    [[ids.lux,'0',{numeric:0,unit:'lx'}],[ids.missing,'1',{numeric:1}],[ids.unknown,'on',{}],
     [ids.conflict,'on',{}],[ids.other,'on',{}]]:
    [[ids.lux,'0',{numeric:0,unit:'lx'}]];
  const rows=specs.map(([member_id,state,extras])=>({id:native[member_id],name:'Ein gleicher Anzeigename',
    ...(state===OMIT?{}:{state}),...extras}));
  const anchor='binary_sensor.anchor_'+zone,tag='tag-'+zone,
    scope={zone_id:zone,revision,snapshot_id:SNAP};
  const zoneRow={id:anchor,tag,name:'Fiktive Zone',members:rows};
  const stockInput={stock_projection:{status:'current',zones:[zoneRow],selected:{anchor,tag}},
    scope:{anchor,tag,...scope},
    member_aliases:specs.map(([member_id])=>({member_id,entity_id:native[member_id],basis:['direct']})),
    module_ids:['main'],assignments:[]};
  const metadata=specs.map(([member_id])=>({snapshot_id:SNAP,member_id,entity_id:native[member_id],
    device_id:[ids.lux,ids.local,ids.other].includes(member_id)?'same-declared-device':null,
    device_label:[ids.lux,ids.local,ids.other].includes(member_id)?'Gleiche Gerätebezeichnung':null,
    domain:member_id===ids.lux||member_id===ids.missing?'sensor':member_id===ids.unknown?'binary_sensor':
      member_id===ids.camera?'camera':'light',device_class:member_id===ids.lux?'illuminance':null,
    label:'Gleicher sichtbarer Name',aliases:[],original_target:member_id===ids.camera?'literal:camera-reference':null,
    ...(member_id===ids.camera?{camera_preview:{preview_kind:'still',captured_at:null,
      reported_at:'2030-01-03T08:30:00Z',fetched_at:'2030-01-03T08:31:00Z'}}:{})}));
  return {scope,stockInput,rows,metadata};
}
function request(c){
  const context={scope:{...c.scope,module_id:'main'},member_id:ids.lux,reference_id:null,
    source_id:'fictive-recorder',unit:'lx',time_basis:'unix_epoch_us'};
  const start_us=1893657600000000,end_us=start_us+20;
  return {request_id:'fictive-chart',context,window:{start_us,end_us},
    coverage:[{context,start_us,end_us:start_us+10,status:'covered'},
      {context,start_us:start_us+10,end_us,status:'unknown'}],
    samples:[{context,sample_id:'first',timestamp_us:start_us,status:'recorded',value:0,unit:'lx'},
      {context,sample_id:'last',timestamp_us:start_us+20,status:'recorded',value:4,unit:'lx'}],carry_in:null};
}
export function registerSharedMembershipBadgeTests({oldVisual,visual,oldVertical,vertical,prepare,host,compose,app,inventory,plan}){
  const a=make(A,7),b=make(B,'7'),c=make(C,3);
  function actual(ctx){
    const prepared=prepare(ctx.stockInput);assert.equal(prepared.status,'prepared');
    const p=host(prepared.definition,prepared.snapshot);
    const v=compose(documentFixture(),p,{}, {stockSnapshotText(report){assert.ok(p.members.includes(report));return report.state??'null';}});
    assert.strictEqual(v.projection,p);
    const i=inventory({scope:ctx.scope,zone_projection:p,membership_aliases:prepared.definition.memberships,entity_metadata:ctx.metadata});
    return {prepared,p,v,i};
  }
  const pa=actual(a),pb=actual(b),pc=actual(c);
  const full=(views)=>app({snapshot_id:SNAP,zoneViews:views});
  const all=full([pa.v,pb.v,pc.v]),only=full([pa.v]);
  const expected=[[ids.lux,3],[ids.missing,2],[ids.unknown,2],[ids.conflict,2]];
  function render(fn,houseState=OMIT,projection=pa.i){
    const d=documentFixture(),calls=[];
    const o={stockSnapshotText(report){assert.ok(projection.rows.some(r=>r.report===report&&r.report_status==='supplied'));calls.push(report);return 'Original '+report.state;}};
    if(houseState!==OMIT)o.houseState=houseState;
    const before=JSON.stringify(projection);const root=fn(d,projection,projection.scope,o);
    assert.equal(JSON.stringify(projection),before);assert.equal(root.parentNode,null);
    assert.equal(walk(root).length,d.created.length);return {root,calls};
  }
  const equalCalls=(x,y)=>{assert.equal(x.length,y.length);x.forEach((v,i)=>assert.strictEqual(v,y[i]));};
  function relation(house,mid){return one(house.members.filter(m=>m.id===mid));}
  function sameDirect(old,next,removed=new Set()){
    assert.deepEqual(tree(next.root,removed),tree(old.root));equalCalls(next.calls,old.calls);
  }
  test('S1 omitted, null, selected-only House and same local device-ID retain exact V13 Devices tree',()=>{
    const old=render(oldVisual);
    for(const house of [OMIT,null,only.houseState]){
      const next=render(visual,house);assertBadges(next.root,[]);sameDirect(old,next);
    }
    assert.equal(cls(old.root,P+'shared-local').length,1);
    assert.equal(relation(only.houseState,ids.lux).memberships.length,1);
  });
  test('S2 actual 3-zone House joins explicit stable native aliases once; missing/conflicting State never borrowed',()=>{
    const before=JSON.stringify(all.houseState),old=render(oldVisual),next=render(visual,all.houseState);
    const exact=assertBadges(next.root,expected);sameDirect(old,next,exact);
    assert.equal(JSON.stringify(all.houseState),before);
    assert.equal(new Set(walk(next.root).filter(n=>n.getAttribute('data-member-id')!==null).map(n=>n.getAttribute('data-member-id'))).size,pa.i.rows.length);
    assert.equal(relation(all.houseState,ids.conflict).report.status,'conflicting_reports');
    assert.equal(relation(all.houseState,ids.missing).report.value.numeric,1);
    assert.equal(row(next.root,ids.missing).getAttribute('data-report-status'),'not_supplied');
    assert.equal(row(next.root,ids.unknown).getAttribute('data-report-status'),'unknown');
    assert.equal(cls(row(next.root,ids.missing),P+'report-value').length,0);
    assert.equal(cls(row(next.root,ids.unknown),P+'report-value').length,0);
    assert.equal(one(cls(row(next.root,ids.conflict),P+'report-value')).textContent,'Original off');
    assertBadges(row(next.root,ids.local),[]);
    assert.equal(relation(all.houseState,ids.local).memberships.length,1);
    assert.equal(relation(all.houseState,ids.other).memberships.length,1);
    for(const order of [[pc.v,pa.v,pb.v],[pb.v,pc.v,pa.v]]){
      const o=render(visual,full(order).houseState);assertBadges(o.root,expected);assert.deepEqual(tree(o.root),tree(next.root));
    }
  });
  test('S3 malformed/stale optional House relation stays neutral without suppressing original Devices or formatter',()=>{
    const original=render(oldVisual),copy=()=>JSON.parse(JSON.stringify(all.houseState));
    const hzone=(h,z)=>one(h.zones.filter(v=>v.zone_id===z));
    const links=h=>relation(h,ids.lux).memberships;
    const aLink=h=>one(links(h).filter(v=>v.zone_id===A));
    const bLink=h=>one(links(h).filter(v=>v.zone_id===B));
    const cases=[
      h=>h.schema='fictive-other',h=>h.snapshot_id='stale',
      h=>h.zones.push(h.zones[0]),h=>h.members.push(h.members[0]),
      h=>hzone(h,A).revision='7',h=>hzone(h,B).snapshot_id='stale',
      h=>hzone(h,A).memberships.pop(),h=>hzone(h,A).memberships.push(hzone(h,A).memberships[0]),
      h=>hzone(h,A).memberships.find(m=>m.id===ids.lux).basis=['effective'],
      h=>relation(h,ids.lux).snapshot_id='stale',h=>h.members=h.members.filter(m=>m.id!==ids.lux),
      h=>aLink(h).revision='7',h=>bLink(h).revision=7,h=>aLink(h).report_supplied=false,
      h=>bLink(h).zone_id='fictive-foreign',h=>links(h).push(links(h)[0]),
      h=>relation(h,ids.lux).memberships=links(h).filter(l=>l.zone_id!==B),
      h=>bLink(h).basis=['effective'],h=>bLink(h).basis=['invented'],
      h=>bLink(h).report_supplied='yes',h=>hzone(h,C).memberships=[],
      h=>relation(h,ids.lux).memberships=[]
    ];
    for(const distort of cases){const h=copy();distort(h);const next=render(visual,h);assertBadges(next.root,[]);sameDirect(original,next);}
    for(const v of [undefined,{},[],false]){const next=render(visual,v);assertBadges(next.root,[]);sameDirect(original,next);}
  });
  function selected(fn,others,includeDevices=true,history=false){
    const d=documentFixture(),calls=[],before=JSON.stringify(a.stockInput),r=request(a);
    const input={stockInput:a.stockInput,companions:{},layout:{surface:'settings',slot_id:'hero'},
      otherZoneViews:others,...(includeDevices?{deviceContent:{entity_metadata:a.metadata,
        ...(history?{historyBindings:[{member_id:ids.lux,request_id:r.request_id}]}:{})}}:{}),
      ...(history?{appRequests:{historyRequests:[r]}}:{})};
    const out=fn(d,input,{plan,stockSnapshotText(original){assert.ok(a.rows.includes(original));calls.push(original);return 'Original '+String(original.state);}});
    assert.equal(out.status,'assembled');assert.equal(out.assembly.element.parentNode,null);
    assert.strictEqual(out.assembly.preview.view,out.appView.zoneViews[0]);
    assert.deepEqual(out.appView.zoneViews.slice(1),others);
    others.forEach((v,i)=>assert.strictEqual(out.appView.zoneViews[i+1],v));
    assert.equal(JSON.stringify(a.stockInput),before);
    const ds=out.assembly.preview.placements.filter(p=>p.id==='devices');
    if(includeDevices){assert.equal(out.device_content_status,'included');assert.equal(ds.length,1);}
    else assert.equal(ds.length,0);
    return {out,calls,root:out.assembly.element,device:ds[0]?.content};
  }
  test('S4 actual selected settings pane passes same App House relation once, exact chart/camera/current/other DOM preserved',()=>{
    const old=selected(oldVertical,[pb.v,pc.v],true,true),next=selected(vertical,[pb.v,pc.v],true,true);
    const removed=assertBadges(next.device,expected);
    assert.deepEqual(tree(next.root,removed),tree(old.root));equalCalls(next.calls,old.calls);
    assert.deepEqual(next.out.appView.houseState,old.out.appView.houseState);
    assert.deepEqual(next.out.appView.historyProjections,old.out.appView.historyProjections);
    assert.deepEqual(next.out.appView.templateOffers,old.out.appView.templateOffers);
    assert.deepEqual(next.out.appView.styxContext,old.out.appView.styxContext);
    const figure=one(cls(row(next.device,ids.lux),P+'history'));
    assert.ok(figure.textContent.includes('Letzter aufgezeichneter Messpunkt: 4 lx'));
    const cam=row(next.device,ids.camera);assert.equal(one(cls(cam,P+'camera-captured-at')).textContent,'Aufnahmezeit: unbekannt');
    assert.equal(one(cls(cam,P+'camera-fetched-at')).textContent,'Abrufzeit laut Metadaten: 2030-01-03T08:31:00Z');
    assert.equal(one(cls(row(next.device,ids.lux),P+'report-value')).textContent,'Original 0');
    assert.equal(relation(next.out.appView.houseState,ids.lux).memberships.length,3);
    assert.equal(pb.v.element.parentNode,null);assert.equal(pc.v.element.parentNode,null);
  });
  test('S5 previous selected pane without Devices or with only its zone is exact V13, no inferred badge or extra card',()=>{
    for(const [others,devices,history] of [[[],true,false],[[],true,true],[[pb.v],false,false]]){
      const old=selected(oldVertical,others,devices,history),next=selected(vertical,others,devices,history);
      assertBadges(next.root,[]);assert.deepEqual(tree(next.root),tree(old.root));equalCalls(next.calls,old.calls);
      assert.deepEqual(next.out.appView.houseState,old.out.appView.houseState);
    }
  });
}
