import test from 'node:test';
import assert from 'node:assert/strict';

/* Inert detached DOM and fictional ordinary Stock shape only. Actual common
 * stock-preparation, Host/W02, inventory and device visual sources are used. */
class El{
  constructor(tagName,ownerDocument){this.tagName=tagName;this.ownerDocument=ownerDocument;
    this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
function doc(){
  const document={created:[],createElement(tag){const el=new El(tag,document);document.created.push(el);return el;}};
  return document;
}
const walk=node=>[node,...node.children.flatMap(walk)];

export function registerSelectedDeviceContentTests(prepareStockZoneHostInput,projectNativeZoneSnapshot,
  prepareSelectedZoneDeviceContent){
  const A='binary_sensor.fixture_zone_anchor',AT='fixture-zone-tag';
  const scope={zone_id:'fixture-domain-zone',revision:'fixture-revision',snapshot_id:'fixture-observation-id'};
  const n={motion:'binary_sensor.fixture_motion',presence:'binary_sensor.fixture_group_presence',light:'light.fixture_group',
    lux:'sensor.fixture_lux',temperature:'sensor.fixture_temp',unknown:'sensor.fixture_unknown',
    unavailable:'sensor.fixture_unavailable',missing:'sensor.fixture_missing'};
  const m=Object.fromEntries(Object.keys(n).map(k=>[k,'stable-fixture-'+k]));
  const mod='fixture-light-module';
  const stockRow=(key,v={})=>({id:n[key],name:'Fiktives Mitglied '+key,passiveDevice:{opaque:'original'},...v});
  function fixture(){
    const members=[stockRow('motion',{state:'on'}),stockRow('presence',{state:'off'}),
      stockRow('light',{state:'on',brightnessPct:0}),
      stockRow('lux',{state:'0',numeric:0,unit:'lx'}),
      stockRow('temperature',{state:'21.50',numeric:21.5,unit:'°C'}),
      stockRow('unknown',{state:'unknown',numeric:0,unit:'°C',brightnessPct:0}),
      stockRow('unavailable',{state:'unavailable',numeric:0,unit:'lx'}),stockRow('missing',{})];
    const zone={id:A,tag:AT,name:'Beispielzone',presence:'on',members};
    const stock_projection={status:'current',zones:[zone],selected:{anchor:A,tag:AT,member:members[2]}};
    const member_aliases=Object.keys(n).map(key=>({member_id:m[key],entity_id:n[key],basis:['direct']}));
    return {stock_projection,scope:{anchor:A,tag:AT,...scope},member_aliases,module_ids:[mod],assignments:[
      {module_id:null,role:'presence',reference_id:'fixture-presence-group',member_ids:[m.motion],report_member_id:m.presence},
      {module_id:mod,role:'light',reference_id:'fixture-light-group',member_ids:[m.light],report_member_id:m.light},
      {module_id:mod,role:'lux',reference_id:'fixture-lux-ref',member_ids:[m.lux],report_member_id:m.lux}
    ]};
  }
  function prepared(f=fixture()){
    const preparation=prepareStockZoneHostInput(f);
    assert.equal(preparation.status,'prepared');
    const projection=projectNativeZoneSnapshot(preparation.definition,preparation.snapshot);
    return {f,preparation,projection};
  }
  function context(p=prepared(),meta,document=doc()){
    const calls=[];
    const input={scope:{...scope},stock_preparation:p.preparation,zone_projection:p.projection};
    if(meta!==undefined)input.entity_metadata=meta;
    const opts={stockSnapshotText(original){
      calls.push(original);
      // A test spy only; the production adapter never implements a formatter.
      return 'Fiktiv '+original.name+' / '+String(original.state)+' / '+
        (Object.is(original.numeric,-0)?'-0':String(original.numeric));
    }};
    return {p,input,document,calls,opts,run(){return prepareSelectedZoneDeviceContent(document,input,opts);}};
  }
  const row=(p,key)=>p.f.stock_projection.zones[0].members.find(r=>r.id===n[key]);
  const report=(p,key)=>p.projection.members.find(r=>r.id===m[key]);
  const badge=(content,key)=>walk(content).find(r=>r.getAttribute('data-member-id')===m[key]);
  const role=(content,name)=>walk(content).find(r=>r.getAttribute('data-role')===name);
  function denied(c){
    assert.equal(c.run(),null);
    assert.deepEqual(c.calls,[]);
    assert.equal(c.document.created.length,0);
  }
  const meta=(key,values={})=>({snapshot_id:scope.snapshot_id,member_id:m[key],entity_id:n[key],device_id:null,
    device_label:null,domain:null,device_class:null,label:null,aliases:[],original_target:null,...values});

  test('actual prepared Stock + same W02 becomes exactly one detached native Devices content declaration',()=>{
    const c=context(),declaration=c.run();
    assert.deepEqual(Object.keys(declaration),['role','kind','scope','content']);
    assert.equal(declaration.role,'devices');
    assert.equal(declaration.kind,'content');
    assert.deepEqual(declaration.scope,scope);
    assert.equal(declaration.content.ownerDocument,c.document);
    assert.equal(declaration.content.parentNode,null);
    assert.equal(declaration.content.getAttribute('data-inventory-status'),'supplied');
    assert.equal(walk(declaration.content).filter(x=>x.getAttribute('data-member-id')!==null).length,8);
    assert.equal(role(declaration.content,'presence').getAttribute('data-binding-status'),'known');
    assert.equal(role(declaration.content,'lux').getAttribute('data-binding-status'),'known');
    assert.equal(c.p.projection.presence.report_member_id,m.presence);
    assert.equal(report(c.p,'presence').state,'off');
    assert.equal(c.p.f.stock_projection.zones[0].presence,'on');
    assert.equal(c.calls.length,5);
    for(const key of ['motion','presence','light','lux','temperature'])
      assert.ok(c.calls.includes(row(c.p,key)));
    for(const key of ['unknown','unavailable','missing'])assert.ok(!c.calls.includes(row(c.p,key)));
    assert.strictEqual(c.calls.find(v=>v.id===n.light),c.p.f.stock_projection.selected.member);
  });

  test('optional explicit Native metadata alone reaches the existing DeviceInventory and Visual; no generated target',()=>{
    const c=context(prepared(),[meta('light',{domain:'light',label:'Fiktive Gruppe',
      original_target:'literal-native-reference'}),meta('temperature',{domain:'sensor',device_class:'temperature',
      device_id:'fictive-device',device_label:'Fiktives Thermostat'})]);
    const d=c.run();
    assert.ok(d);
    const l=badge(d.content,'light'),t=badge(d.content,'temperature');
    assert.match(l.textContent,/Fiktive Gruppe/);
    assert.match(l.textContent,/Original-Ziel \(nur Referenz\): literal-native-reference/);
    assert.match(t.textContent,/fictive-device/);
    assert.match(t.textContent,/temperature/);
    assert.match(badge(d.content,'motion').textContent,/Keine Zusatzmetadaten vorgelegt/);
    assert.ok(walk(d.content).every(el=>!['a','button','input'].includes(el.tagName)));
    assert.strictEqual(c.calls.find(v=>v.id===n.light),row(c.p,'light'));
  });

  test('valid decimal State text, finite numeric values, signed zero and brightness are preserved via original formatter',()=>{
    const f=fixture(),t=f.stock_projection.zones[0].members.find(r=>r.id===n.temperature);
    t.state='-0.00';t.numeric=-0;
    const c=context(prepared(f)),d=c.run();
    assert.ok(d);
    const original=c.calls.find(v=>v.id===n.temperature);
    assert.strictEqual(original,t);
    assert.equal(original.state,'-0.00');
    assert.ok(Object.is(original.numeric,-0));
    assert.ok(Object.is(report(c.p,'temperature').numeric,-0));
    assert.equal(report(c.p,'lux').numeric,0);
    assert.equal(report(c.p,'light').brightnessPct,0);
    assert.match(badge(d.content,'temperature').textContent,/-0\.00 \/ -0/);
    // The independently present normal decimal→finite-number pair is valid too.
    const positive=context(),valid=positive.run();
    assert.ok(valid);
    assert.equal(report(positive.p,'temperature').state,'21.50');
    assert.equal(report(positive.p,'temperature').numeric,21.5);
    assert.strictEqual(positive.calls.find(v=>v.id===n.temperature),row(positive.p,'temperature'));
  });

  test('genuine unknown/unavailable/missing reports are neutral and never sent to original stock formatter',()=>{
    const c=context(),d=c.run();
    assert.equal(report(c.p,'unknown').numeric,null);
    assert.equal(report(c.p,'unknown').brightnessPct,null);
    assert.equal(report(c.p,'unavailable').numeric,null);
    assert.equal(report(c.p,'missing'),undefined);
    assert.equal(badge(d.content,'unknown').getAttribute('data-report-status'),'unknown');
    assert.equal(badge(d.content,'unavailable').getAttribute('data-report-status'),'unavailable');
    assert.equal(badge(d.content,'missing').getAttribute('data-report-status'),'not_supplied');
    assert.equal(c.calls.some(r=>[n.unknown,n.unavailable,n.missing].includes(r.id)),false);
  });

  test('same-scope actual W02 from a different report or declaration cannot be substituted',()=>{
    const p=prepared();
    // An actual other Host output carries the same caller scope and native ids
    // but different supplied report state, or different explicit reference.
    const differentState=structuredClone(p.preparation.snapshot);
    differentState.records.find(r=>r.entity.entity_id===n.light).entity.state='off';
    const a=context(p);a.input.zone_projection=projectNativeZoneSnapshot(p.preparation.definition,differentState);
    denied(a);
    const differentRoles=structuredClone(p.preparation.definition);
    differentRoles.assignments[0].report_member_id=m.motion;
    const b=context(p);b.input.zone_projection=projectNativeZoneSnapshot(differentRoles,p.preparation.snapshot);
    denied(b);
    const differentId=structuredClone(p.preparation.definition);
    differentId.assignments[2].reference_id='fixture-other-lux-ref';
    const c=context(p);c.input.zone_projection=projectNativeZoneSnapshot(differentId,p.preparation.snapshot);
    denied(c);
    const differentModule=structuredClone(p.preparation.definition);
    differentModule.module_ids.push('unexpected-extra-module');
    const d=context(p);d.input.zone_projection=projectNativeZoneSnapshot(differentModule,p.preparation.snapshot);
    denied(d);
  });

  test('changing original stock ordinary values or member object after the preparation holds before any formatter',()=>{
    for(const alter of [
      p=>row(p,'light').state='off',
      p=>row(p,'temperature').numeric=22,
      p=>row(p,'temperature').unit='K',
      p=>row(p,'light').brightnessPct=1,
      p=>p.f.stock_projection.zones[0].members[0]={...p.f.stock_projection.zones[0].members[0]},
      p=>p.f.stock_projection.zones[0].members.push(stockRow('motion',{state:'off'})),
      p=>p.f.stock_projection.zones[0].tag='different-tag'
    ]){
      const p=prepared();alter(p);denied(context(p));
    }
  });

  test('actual W02 may reject an unsupported supplied numeric or brightness field; no misleading original formatter call',()=>{
    for(const alter of [
      f=>{const r=f.stock_projection.zones[0].members.find(x=>x.id===n.temperature);r.state='1e-9999';r.numeric=0;},
      f=>{const r=f.stock_projection.zones[0].members.find(x=>x.id===n.temperature);r.state='21.5';r.numeric=22;},
      f=>{const r=f.stock_projection.zones[0].members.find(x=>x.id===n.light);r.brightnessPct=101;}
    ]){
      const f=fixture();alter(f);const p=prepared(f);
      assert.ok(report(p,'temperature').numeric===null||report(p,'light').brightnessPct===null);
      denied(context(p));
    }
  });

  test('scope mismatch, held Stock preparation and malformed alias relation return no content',()=>{
    const a=context();a.input.scope={...scope,revision:7};denied(a);
    const b=context();b.input.scope={...scope,snapshot_id:'wrong-fixture-snapshot'};denied(b);
    const c=context();c.input.scope={...scope,zone_id:'wrong-fixture-zone'};denied(c);
    const p=prepared(),f=fixture();f.stock_projection.selected=null;
    const d=context(p);d.input.stock_preparation=prepareStockZoneHostInput(f);
    denied(d);
    const e=context(p);e.input.stock_preparation={...p.preparation,stock_member_links:p.preparation.stock_member_links.slice(1)};
    denied(e);
    const g=context(p);g.input.stock_preparation={...p.preparation,
      stock_member_links:p.preparation.stock_member_links.map(link=>link.member_id===m.light?
        {...link,entity_id:n.motion}:link)};
    denied(g);
  });

  test('foreign, duplicate or unproven native metadata cannot fabricate a device row',()=>{
    for(const bad of [
      [meta('light',{snapshot_id:'foreign-fixture-snapshot'})],
      [meta('light',{entity_id:n.motion})],
      [meta('light'),meta('light')],
      [meta('light',{device_label:'unbound label'})],
      [meta('light',{domain:''})],
      null
    ]){
      denied(context(prepared(),bad));
    }
  });

  test('actual empty local roster yields one genuine empty detached Devices content, no formatter',()=>{
    const f=fixture();
    f.stock_projection.zones[0].members=[];
    delete f.stock_projection.selected.member;
    f.member_aliases=[];f.module_ids=[];f.assignments=[];
    const c=context(prepared(f)),d=c.run();
    assert.equal(d.role,'devices');
    assert.equal(d.content.getAttribute('data-inventory-status'),'supplied');
    assert.equal(d.content.parentNode,null);
    assert.equal(walk(d.content).filter(el=>el.getAttribute('data-member-id')!==null).length,0);
    assert.equal(role(d.content,'presence').getAttribute('data-binding-status'),'absent');
    assert.deepEqual(c.calls,[]);
  });

  test('original stock, explicit preparation and actual W02 remain unchanged; independent formatter calls stay exact',()=>{
    const c=context(),before=structuredClone(c.p.f),beforeProjection=structuredClone(c.p.projection);
    const d=c.run();
    assert.ok(d);
    assert.deepEqual(c.p.f,before);
    assert.deepEqual(c.p.projection,beforeProjection);
    assert.equal(c.p.f.stock_projection.selected.member.parentNode,undefined);
    assert.strictEqual(c.p.preparation.stock_zone,c.p.f.stock_projection.zones[0]);
    assert.ok(c.calls.every(original=>c.p.f.stock_projection.zones[0].members.includes(original)));
    assert.equal(d.content.parentNode,null);
    const originalFormatter=c.opts.stockSnapshotText;
    c.opts.stockSnapshotText=null;
    assert.equal(c.run(),null);
    c.opts.stockSnapshotText=originalFormatter;
  });
}
