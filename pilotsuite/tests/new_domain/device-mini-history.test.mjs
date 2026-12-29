/* Actual current V9 Host/W02 -> Composer -> App History -> existing local DeviceVisual.
 * All observations, identities and timestamps are fictional. Detached inert SVG/DOM. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';

const P='ps-device-inventory__history';
const NS='http://www.w3.org/2000/svg';
const OMIT=Symbol('omitted');
const MID='sensor.reading_lux';
const CAM='fictional-mini-history-camera';
const CAM_ENTITY='camera.fictional_history';
const START=1800000000000000;
const END=START+100;
const clone=structuredClone;

class E {
  constructor(tag,doc,ns=null){this.tagName=tag;this.ownerDocument=doc;this.namespaceURI=ns;this.className='';this.parentNode=null;this.children=[];this.attrs=new Map();this.ownText='';}
  set textContent(v){this.ownText=String(v);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(k,v){this.attrs.set(k,String(v));}
  getAttribute(k){return this.attrs.get(k)??null;}
}
function docFixture(mode='svg'){
  const d={nsCalls:0,createElement(tag){return new E(tag,d)}};
  if(mode==='svg')d.createElementNS=(ns,tag)=>{assert.equal(ns,NS);d.nsCalls++;return new E(tag,d,ns);};
  if(mode==='noSVGAllowed')d.createElementNS=()=>assert.fail('no optional SVG should be attempted');
  return d;
}
const walk=n=>[n,...n.children.flatMap(walk)];
const serial=n=>[n.tagName,n.namespaceURI,n.className,n.ownText,[...n.attrs],n.children.map(serial)];
const one=(a,m)=>{assert.equal(a.length,1,m);return a[0];};
const row=(root,mid)=>one(walk(root).filter(n=>n.getAttribute('data-member-id')===mid),mid);
const cls=(n,k)=>walk(n).filter(x=>x.className.split(' ').includes(k)||(x.getAttribute('class')??'').split(' ').includes(k));
const figure=root=>one(cls(row(root,MID),P),'one history figure at existing member');
const plots=f=>cls(f,P+'-plot');
const segments=f=>cls(f,P+'-segment');
const points=f=>cls(f,P+'-point');
const lastMarker=f=>one(walk(f).filter(n=>n.getAttribute('data-latest-recorded')==='true'),'one last marker');
const txt=(n,c)=>one(cls(n,c),c).textContent;

export function registerDeviceMiniHistoryTests({host,compose,app,inventory,oldVisual,visual,commonFixture,computed}){
  const moduleScope={...computed.moduleScope},scope={zone_id:moduleScope.zone_id,revision:moduleScope.revision,snapshot_id:moduleScope.snapshot_id};
  const graphInput={scope:moduleScope,rules:[{scope:moduleScope,rule_id:'automation.fictional-history-reading',rule_revision:'fictive-r1',label:'Fiktive vorhandene Regel',
    nodes:[{node_id:'trigger',kind:'trigger',label:'Fiktiver Auslöser',member_id:'binary_sensor.motion'},
      {node_id:'action',kind:'action',label:'Fiktive Aktion',member_id:'light.reading'}],
    edges:[{edge_id:'edge',from_node_id:'trigger',to_node_id:'action',label:null}]}],
    evidence:[],coverage:null,proposals:[]};
  const cameraMetadata={snapshot_id:scope.snapshot_id,member_id:CAM,entity_id:CAM_ENTITY,device_id:null,
    device_label:null,domain:'camera',device_class:null,label:'Fiktive Kamera',aliases:[],original_target:'literal:fictional-existing-camera',
    camera_preview:{preview_kind:'still',captured_at:null,reported_at:'2030-01-02T09:00:00Z',fetched_at:'2030-01-02T09:01:00Z'}};
  const membershipMetadata={snapshot_id:scope.snapshot_id,member_id:MID,entity_id:MID,device_id:null,device_label:null,
    domain:'sensor',device_class:'illuminance',label:'Fiktiver Messwert',aliases:['Fiktiver Lux-Bezug'],original_target:null};

  function buildView({current=42,currentUnit='lx'}={}){
    const definition=clone(commonFixture.definition),snapshot=clone(commonFixture.snapshot);
    const pos=snapshot.records.findIndex(x=>x.entity.entity_id===MID);
    if(current===OMIT)snapshot.records.splice(pos,1);
    else snapshot.records[pos]={snapshot_id:scope.snapshot_id,entity:{entity_id:MID,state:String(current),
      attributes:{unit_of_measurement:currentUnit}},numeric:current,source_id:'fictive-native-current-source',
      reported_at:'2030-01-02T14:00:00Z'};
    definition.memberships.push({member_id:CAM,entity_id:CAM_ENTITY,basis:['direct']});
    snapshot.records.push({snapshot_id:scope.snapshot_id,entity:{entity_id:CAM_ENTITY,state:'idle',attributes:{}},
      reported_at:'2030-01-02T12:00:00Z'});
    definition.presence_anchor_alias={member_id:'fictive-separate-history-anchor',entity_id:'binary_sensor.fictive_history_anchor'};
    snapshot.presence_anchor_record={snapshot_id:scope.snapshot_id,entity:{entity_id:definition.presence_anchor_alias.entity_id,state:'off'}};
    const projection=host(definition,snapshot);
    const view=compose(docFixture(),projection,{ruleInputs:[graphInput],
      learningProjections:[{scope:moduleScope,expectedProposalId:computed.proposalId,result:computed.full}]},
      {stockSnapshotText(report){assert.ok(projection.members.includes(report));return 'Fiktive Modulmeldung '+report.state;}});
    assert.strictEqual(view.projection,projection);
    const chosen=one(view.moduleViews.filter(x=>x.scope.module_id===moduleScope.module_id),'chosen module');
    assert.strictEqual(chosen.learningResult,computed.full);
    const deviceInput={zone_projection:projection,scope,membership_aliases:definition.memberships,
      entity_metadata:[clone(membershipMetadata),clone(cameraMetadata)]};
    const dev=inventory(deviceInput);
    return {definition,snapshot,projection,view,chosen,dev,deviceInput};
  }
  function historyRequest({unit='lx',reference_id='selected-lux',start=START,end=END,mode='segmented',
    samplesOverride,coverageOverride,carryOverride,request_id='history-mini-selected'}={}){
    const context={scope:{...moduleScope},member_id:MID,reference_id,
      source_id:'fictive-independent-recorder',unit,time_basis:'unix_epoch_us'};
    const sample=(sample_id,offset,value,status='recorded',sampleUnit=unit)=>({context:clone(context),sample_id,
      timestamp_us:start+offset,status,value,unit:sampleUnit});
    const cov=(begin,finish,status)=>({context:clone(context),start_us:start+begin,end_us:start+finish,status});
    const duration=end-start;
    const cases={
      segmented:{coverage:[cov(0,25,'covered'),cov(25,60,'unknown'),cov(60,duration,'covered')],
        samples:[sample('early',0,0),sample('rise',20,4),sample('missing',40,null,'missing',null),sample('late',60,-2),sample('final',duration,0)],
        carry_in:sample('previous',-1,77)},
      singleton:{coverage:[cov(0,duration,'covered')],samples:[sample('single',duration,0)],carry_in:null},
      emptyCovered:{coverage:[cov(0,duration,'covered')],samples:[],carry_in:null},
      emptyUnknown:{coverage:[],samples:[],carry_in:null},
      gapOnly:{coverage:[cov(0,duration,'covered')],samples:[sample('gap',duration,null,'unknown',null)],carry_in:null},
      extremes:{coverage:[cov(0,duration,'covered')],samples:[sample('min',0,-Number.MAX_VALUE),
        sample('micro',1,Number.MIN_VALUE),sample('max',duration,Number.MAX_VALUE)],carry_in:null},
      sameTime:{coverage:[cov(0,duration,'covered')],samples:[sample('b',duration,0),sample('a',duration,0)],carry_in:null},
    };
    const x=cases[mode];
    return {request_id,context,window:{start_us:start,end_us:end},coverage:coverageOverride??x.coverage,
      samples:samplesOverride??x.samples,carry_in:carryOverride===undefined?x.carry_in:carryOverride};
  }
  function withEntry(ctx,request=historyRequest()){
    const before=serial(ctx.view.element);
    const shared=app({snapshot_id:scope.snapshot_id,zoneViews:[ctx.view],historyRequests:[request],
      styxSelection:{scope:moduleScope}});
    assert.strictEqual(shared.zoneViews[0],ctx.view);
    assert.deepEqual(serial(ctx.view.element),before);
    const entry=one(shared.historyProjections.entries,'actual one App history result');
    assert.equal(entry.request_id,request.request_id);
    assert.equal(entry.result.context.member_id,MID);
    return {shared,entry,binding:{member_id:MID,request_id:entry.request_id,entry}};
  }
  function render(fn,ctx,bindings=OMIT,mode='svg'){
    const d=docFixture(mode),calls=[];
    const opts={stockSnapshotText(m){assert.ok(ctx.projection.members.includes(m));calls.push(m);return 'Fiktive Gerätemeldung '+m.state;}};
    if(bindings!==OMIT)opts.historyBindings=bindings;
    const root=fn(d,ctx.dev,scope,opts);
    assert.equal(root.parentNode,null);
    return {root,calls,d};
  }
  function unchanged(ctx,bindings){
    const old=render(oldVisual,ctx,OMIT,'noSVGAllowed');
    const result=render(visual,ctx,bindings,'noSVGAllowed');
    assert.deepEqual(serial(legacyDeviceAppearance(result.root,old.root)),serial(old.root));
    assert.deepEqual(result.calls,old.calls);
    assert.equal(cls(result.root,P).length,0);
    return result;
  }

  test('no option, explicit undefined/empty: old DeviceVisual DOM and current camera/formatter references exact',()=>{
    const ctx=buildView();
    unchanged(ctx,OMIT);unchanged(ctx,undefined);unchanged(ctx,[]);
    const a=render(oldVisual,ctx),b=render(visual,ctx);
    assert.deepEqual(serial(legacyDeviceAppearance(row(b.root,CAM),row(a.root,CAM))),serial(row(a.root,CAM)));
    assert.ok(row(b.root,CAM).textContent.includes('Aufnahmezeit: unbekannt'));
  });

  test('actual App history draws two supplied segments, four actual points, true last zero not current or carry-in',()=>{
    const ctx=buildView(),x=withEntry(ctx),entry=x.entry,binding=x.binding;
    const before=clone({device:ctx.dev,entry,projection:ctx.projection});
    const sourceTree=serial(ctx.view.element),ruleGraph=ctx.chosen.ruleProjection,old=render(oldVisual,ctx);
    assert.strictEqual(binding.entry,x.shared.historyProjections.entries[0]);
    assert.notStrictEqual(entry.result.current_report.report,ctx.projection.members.find(m=>m.id===MID)); // canonical copy
    assert.equal(entry.result.current_report.report.source_id,'fictive-native-current-source');
    assert.equal(entry.result.context.source_id,'fictive-independent-recorder');
    const result=render(visual,ctx,[binding]),card=row(result.root,MID),f=figure(result.root);
    assert.equal(f.parentNode,card);assert.strictEqual(card.children.at(-1),f);
    assert.equal(f.getAttribute('data-history-request-id'),entry.request_id);
    assert.equal(f.getAttribute('data-history-status'),'recorded_with_gaps');
    assert.equal(cls(result.root,P).length,1);assert.equal(plots(f).length,1);
    assert.equal(segments(f).length,2);assert.equal(points(f).length,4);assert.equal(lastMarker(f).getAttribute('data-point-index'),'3');
    assert.equal(lastMarker(f).getAttribute('cx'),points(f)[3].getAttribute('cx'));
    assert.equal(lastMarker(f).getAttribute('cy'),points(f)[3].getAttribute('cy'));
    assert.equal(txt(f,P+'-latest-value'),'Letzter aufgezeichneter Messpunkt: 0 lx');
    assert.ok(txt(f,P+'-gap-note').includes('keine Zwischenwerte'));
    assert.ok(txt(f,P+'-carry-note').includes('nicht eingezeichnet'));
    assert.ok(!f.textContent.includes('77 lx')&&!f.textContent.includes('42 lx'));
    assert.equal(txt(card,'ps-device-inventory__report-value'),'Fiktive Gerätemeldung 42');
    for(let i=0;i<points(f).length;i++)assert.equal(points(f)[i].getAttribute('data-point-index'),String(i));
    assert.deepEqual(serial(legacyDeviceAppearance(row(result.root,CAM),row(old.root,CAM))),serial(row(old.root,CAM)));
    assert.deepEqual(result.calls,old.calls);
    assert.equal(walk(result.root).filter(n=>n.getAttribute('data-member-id')!==null).length,ctx.dev.rows.length);
    assert.deepEqual({device:ctx.dev,entry,projection:ctx.projection},before);
    assert.strictEqual(ctx.view.moduleViews.find(m=>m.scope.module_id===moduleScope.module_id),ctx.chosen);
    assert.strictEqual(ctx.chosen.learningResult,computed.full);
    assert.strictEqual(ctx.chosen.ruleProjection,ruleGraph);
    assert.ok(walk(f).every(n=>!['button','a','input','video','img','iframe'].includes(n.tagName)));
    assert.deepEqual(serial(ctx.view.element),sourceTree);
    assert.ok(!Object.isFrozen(binding));
  });

  test('a single explicitly recorded zero with different historical and native unit/source is visible',()=>{
    const ctx=buildView(),x=withEntry(ctx,historyRequest({unit:'fc',reference_id:null,mode:'singleton'}));
    assert.equal(x.entry.result.current_report.status,'unit_mismatch');
    const result=render(visual,ctx,[x.binding]),f=figure(result.root);
    assert.equal(plots(f).length,1);assert.equal(segments(f).length,0);assert.equal(points(f).length,1);
    assert.equal(lastMarker(f),points(f)[0]);
    assert.equal(txt(f,P+'-latest-value'),'Letzter aufgezeichneter Messpunkt: 0 fc');
    assert.equal(txt(row(result.root,MID),'ps-device-inventory__report-value'),'Fiktive Gerätemeldung 42');
  });

  test('actual known-empty vs unknown/no coverage or gap-only is neutral, never synthetic zero',()=>{
    for(const mode of ['emptyCovered','emptyUnknown','gapOnly']){
      const ctx=buildView(),x=withEntry(ctx,historyRequest({mode}));
      const result=render(visual,ctx,[x.binding],'noSVGAllowed'),f=figure(result.root);
      assert.equal(f.getAttribute('data-history-status'),mode==='emptyCovered'?'empty_covered':'unknown');
      assert.equal(plots(f).length,0);assert.equal(points(f).length,0);
      assert.equal(cls(f,P+'-latest-value').length,0);
      if(mode==='emptyCovered')assert.ok(txt(f,P+'-availability').includes('als abgedeckt gemeldeten Zeitraum'));
      else assert.ok(txt(f,P+'-availability').includes('nicht vollständig belegt'));
      assert.ok(!f.textContent.includes('0 lx'));
    }
  });

  test('actual extreme finite values, exact microsecond window and agreeing simultaneous points use finite coordinates',()=>{
    const cases=[historyRequest({mode:'extremes',start:Number.MAX_SAFE_INTEGER-100,end:Number.MAX_SAFE_INTEGER}),
      historyRequest({mode:'sameTime'})];
    for(const request of cases){
      const ctx=buildView(),x=withEntry(ctx,request),result=render(visual,ctx,[x.binding]),f=figure(result.root);
      assert.equal(points(f).length,x.entry.result.points.length);
      assert.equal(segments(f).length,x.entry.result.segments.filter(s=>s.point_indices.length>1).length);
      for(const node of points(f)){
        const cx=Number(node.getAttribute('cx')),cy=Number(node.getAttribute('cy'));
        assert.ok(Number.isFinite(cx)&&cx>=12&&cx<=208);
        assert.ok(Number.isFinite(cy)&&cy>=10&&cy<=74);
      }
      for(const segment of segments(f))assert.ok(!/NaN|Infinity/.test(segment.getAttribute('points')));
      assert.equal(lastMarker(f).getAttribute('data-point-index'),String(x.entry.result.points.length-1));
      assert.ok(txt(f,P+'-latest-time').endsWith(' UTC'));
    }
  });

  test('contradictory copied plot-ready descriptions are withheld, ordinary DOM exact',()=>{
    const ctx=buildView(),x=withEntry(ctx);
    const mutate=[
      e=>{e.result.segments=[{point_indices:[0,1,2,3]}]}, // crosses explicit gap/unknown span
      e=>{e.result.segments=[{point_indices:[0,1]},{point_indices:[1,3]}]}, // duplicate/missing index
      e=>{e.result.segments[0].point_indices=[1,0]},
      e=>{e.result.points[0].timestamp_us=e.result.window.start_us-1},
      e=>{e.result.points[0].value=Infinity},
      e=>{e.result.points[1].sample_id=e.result.points[0].sample_id},
      e=>{e.result.points[1].unit='other'},
      e=>{e.result.last_recorded_point.value=42},
      e=>{e.result.last_recorded_point.sample_ids=['not-recorded']},
      e=>{e.result.gaps[0].timestamp_us=e.result.points[0].timestamp_us},
      e=>{e.result.coverage[0].end_us-=1},
      e=>{e.result.carry_in.timestamp_us=e.result.window.start_us},
      e=>{e.result.current_report.report.source_id='unrelated-current'},
      e=>{e.result.current_report.report.numeric=0},
      e=>{e.result.context.source_id=''},
      e=>{e.result.window.end_us=e.result.window.start_us},
      e=>{e.result.context.scope.revision=String(e.result.context.scope.revision)},
      e=>{e.result.context.member_id=CAM},
    ];
    for(const alter of mutate){
      const entry=clone(x.entry);alter(entry);
      unchanged(ctx,[{member_id:MID,request_id:entry.request_id,entry}]);
    }
  });

  test('foreign, missing, duplicate or malformed binding never adds a chart or suppresses ordinary camera row',()=>{
    const ctx=buildView(),x=withEntry(ctx),b=x.binding;
    const foreignScope={...b.entry,scope:{...moduleScope,zone_id:'other'}};
    const foreignMember={...b,member_id:CAM};
    const invalid=[
      null,{},[null],[{member_id:MID,request_id:b.request_id}],
      [{...b,request_id:'unknown'}],[{...b,entry:foreignScope}],[foreignMember],[b,b],
      [b,{...b,request_id:'second'}],[{...b,extra:true}],
    ];
    const sparse=[];sparse[1]=b;invalid.push(sparse);
    for(const bindings of invalid)unchanged(ctx,bindings);
  });

  test('recorded history can exist with no current report; not silently rendered as a current zero',()=>{
    const ctx=buildView({current:OMIT}),x=withEntry(ctx,historyRequest({reference_id:null,mode:'singleton'}));
    assert.equal(x.entry.result.current_report.report,null);
    const result=render(visual,ctx,[x.binding]),f=figure(result.root);
    assert.equal(txt(f,P+'-latest-value'),'Letzter aufgezeichneter Messpunkt: 0 lx');
    const card=row(result.root,MID);
    assert.equal(card.getAttribute('data-report-status'),'not_supplied');
    assert.equal(cls(card,'ps-device-inventory__report-value').length,0);
    assert.ok(!result.calls.some(r=>r.id===MID));
  });

  test('the original history classifier must agree with the separately supplied current report',()=>{
    const ctx=buildView({current:37,currentUnit:'°C'});
    const x=withEntry(ctx,historyRequest({unit:'°C',reference_id:null,mode:'singleton'}));
    assert.equal(x.entry.result.current_report.status,'reported_numeric');
    assert.equal(x.entry.result.current_report.same_unit,true);
    assert.equal(x.entry.result.current_report.report.numeric,37);
    assert.equal(txt(figure(render(visual,ctx,[x.binding]).root),P+'-latest-value'),
      'Letzter aufgezeichneter Messpunkt: 0 °C');
    for(const patch of [{status:'not_supplied'},{same_unit:false},{status:'unit_mismatch',same_unit:true}]){
      const entry=clone(x.entry);Object.assign(entry.result.current_report,patch);
      unchanged(ctx,[{member_id:MID,request_id:entry.request_id,entry}]);
    }
    const mismatch=withEntry(ctx,historyRequest({unit:'°F',reference_id:null,mode:'singleton'}));
    assert.equal(mismatch.entry.result.current_report.status,'unit_mismatch');
    assert.equal(mismatch.entry.result.current_report.same_unit,false);
    assert.equal(txt(figure(render(visual,ctx,[mismatch.binding]).root),P+'-latest-value'),
      'Letzter aufgezeichneter Messpunkt: 0 °F');
  });

  test('valid present history with no SVG facility gives honest literal last value, no pretend diagram',()=>{
    const ctx=buildView(),x=withEntry(ctx,historyRequest({mode:'singleton'}));
    const result=render(visual,ctx,[x.binding],'noNamespace'),f=figure(result.root);
    assert.equal(plots(f).length,0);
    assert.equal(txt(f,P+'-unavailable-plot'),'Diagrammdarstellung nicht verfügbar.');
    assert.equal(txt(f,P+'-latest-value'),'Letzter aufgezeichneter Messpunkt: 0 lx');
  });
}
