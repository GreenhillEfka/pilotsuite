import assert from 'node:assert/strict';
import test from 'node:test';
const P='ps-device-inventory__';
class Element{
  constructor(tagName,document,namespaceURI=null){this.tagName=tagName;this.ownerDocument=document;this.namespaceURI=namespaceURI;
    this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){assert.equal(typeof value,'string');for(const c of this.children)c.parentNode=null;this.children=[];this.ownText=value;}
  get textContent(){return this.ownText+this.children.map(c=>c.textContent).join('');}
  setAttribute(name,value){assert.equal(typeof value,'string');assert.ok(!name.startsWith('on'));this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  append(...nodes){for(const node of nodes){assert.ok(node instanceof Element);assert.strictEqual(node.ownerDocument,this.ownerDocument);
    assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  set innerHTML(_){throw Error('No markup assignment');}addEventListener(){throw Error('No action event');}
}
function doc(){
  const allowed=new Set(['section','article','div','h2','h3','h4','h5','h6','p','ul','li','figure','figcaption','span','dl','dt','dd','small','strong']);
  const d={created:[],createElement(tag){assert.ok(allowed.has(tag),'ordinary HTML '+tag);const e=new Element(tag,this);this.created.push(e);return e;},
    createElementNS(ns,tag){assert.equal(ns,'http://www.w3.org/2000/svg');
      assert.ok(['svg','path','polyline','line','circle','rect','text','title','g'].includes(tag),'ordinary SVG '+tag);
      const e=new Element(tag,this,ns);this.created.push(e);return e;}};
  return d;
}
const walk=e=>[e,...e.children.flatMap(walk)],cls=(e,k)=>walk(e).filter(x=>x.className.split(' ').includes(P+k)),
  one=xs=>{assert.equal(xs.length,1);return xs[0];},attr=(e,k)=>e.getAttribute(k);
const sorted=xs=>xs.map(x=>JSON.stringify(x)).sort();
const tree=e=>[e.tagName,e.namespaceURI,e.className,e.ownText,[...e.attributes].sort((a,b)=>a[0].localeCompare(b[0])),e.children.map(tree)];
const leafFacts=e=>sorted(walk(e).filter(x=>x!==e&&!x.children.length&&x.ownText!=='').map(x=>[x.tagName,x.namespaceURI,x.className,x.ownText,[...x.attributes].filter(([k])=>k!=='style').sort()]));
const row=(root,mid)=>one(cls(root,'member-row').filter(e=>attr(e,'data-member-id')===mid));
const copy=structuredClone;
export function registerIndependentDeviceGroupedPresentation({oldVisual,visual,host,inventory,history,make}){
  let rowChecks=0,groupChecks=0,formatterChecks=0,historyChecks=0,invalidChecks=0;
  function show(fn,p,bindings=undefined,scope=p.scope){
    const d=doc(),calls=[],before=structuredClone(p);
    const root=fn(d,p,scope,{stockSnapshotText(report){calls.push(report);return 'Original-Meldung '+report.id+' | '+String(report.state)+' | '+String(report.numeric)+' | '+String(report.unit);},
      ...(bindings===undefined?{}:{historyBindings:bindings})});
    assert.equal(root.parentNode,null);assert.deepEqual(p,before);
    const seen=walk(root);assert.equal(seen.length,new Set(seen).size);assert.equal(seen.length,d.created.length);
    assert.ok(d.created.every(e=>seen.includes(e)));
    assert.ok(seen.every(e=>!['a','button','input','video','img','iframe'].includes(e.tagName)));
    return {root,calls};
  }
  function parity(p,a,b){
    assert.equal(attr(a.root,'data-inventory-status'),'supplied');assert.equal(attr(b.root,'data-inventory-status'),'supplied');
    const oldIds=cls(a.root,'member-row').map(e=>attr(e,'data-member-id'));
    const newIds=cls(b.root,'member-row').map(e=>attr(e,'data-member-id'));
    assert.equal(newIds.length,p.rows.length);assert.equal(new Set(newIds).size,p.rows.length);
    assert.deepEqual(newIds.slice().sort(),oldIds.slice().sort());
    const reports=p.rows.filter(r=>r.report_status==='supplied').map(r=>r.report);
    for(const result of [a,b]){assert.equal(result.calls.length,reports.length);
      result.calls.forEach((v,i)=>{assert.strictEqual(v,reports[i]);formatterChecks++;});}
    for(const r of p.rows){
      const o=row(a.root,r.member_id),n=row(b.root,r.member_id);
      assert.deepEqual([...o.attributes].filter(([k])=>k!=='style'),[...n.attributes].filter(([k])=>k!=='style'));
      assert.deepEqual(leafFacts(n),leafFacts(o));
      const oh=cls(o,'history'),nh=cls(n,'history');
      if(oh.length){assert.equal(nh.length,1);assert.deepEqual(tree(nh[0]),tree(oh[0]));assert.strictEqual(n.children.at(-1),nh[0]);historyChecks++;}
      else assert.equal(nh.length,0);
      rowChecks++;
    }
    for(const kind of ['member-ref','device-group','domain-group','role-group'])
      assert.equal(cls(a.root,kind).length,cls(b.root,kind).length);
    assert.deepEqual(sorted(cls(a.root,'member-ref').map(e=>[attr(e,'data-member-ref'),e.textContent])),
      sorted(cls(b.root,'member-ref').map(e=>[attr(e,'data-member-ref'),e.textContent])));
  }
  const BASES=[[],['direct'],['effective'],['effective','direct']];
  const DOMAINS=['light','sensor','binary_sensor','climate','switch','media_player','camera','cover','fan','humidifier','constructor',null,'omitted'];
  function fixture(zoneId='fictive-iqa-zone',ordering=0){
    const scope={zone_id:zoneId,revision:'fictive-iqa-revision',snapshot_id:'fictive-iqa-snapshot'};
    const rows=[];
    for(const [di,domain] of DOMAINS.entries())for(const [bi,basis] of BASES.entries()){
      const ix=di*BASES.length+bi,member_id='member-'+String(99-ix).padStart(3,'0');
      const edomain=domain===null?'light':domain==='omitted'?'sensor':domain==='constructor'?'switch':domain;
      const entity_id=edomain+'.fictional_'+di+'_'+bi;
      const measured=domain==='sensor'||domain==='climate'||domain===null;
      const state=measured?(bi===0?null:bi===1?'unknown':'0'):
        bi===0?null:bi===1?'unknown':bi===2?'unavailable':'on';
      const unit=domain==='sensor'?'lx':domain==='climate'?'°C':domain===null?'lx':null;
      // Actually supplied same physical-device identity across two different
      // member domains; label alone elsewhere does not create device identity.
      const device_id=(di===0||di===1)&&bi===3?'same-explicit-device':null;
      rows.push({ix,di,bi,member_id,entity_id,domain,basis,state,unit,device_id});
    }
    const change=xs=>ordering===1?[...xs].reverse():ordering===2?[...xs.slice(17),...xs.slice(0,17)]:[...xs];
    const memberships=change(rows).map(r=>({member_id:r.member_id,entity_id:r.entity_id,basis:r.basis}));
    const definition={zone_id:scope.zone_id,revision:scope.revision,memberships,module_ids:['inspection'],assignments:[]};
    const snapshot={snapshot_id:scope.snapshot_id,records:change(rows).filter(r=>r.state!==null).map(r=>{
      const state=r.unit!==null&&r.bi===2?'-0.00':r.state;
      const entity={entity_id:r.entity_id,state};
      if(r.unit!==null)entity.attributes={unit_of_measurement:r.unit};
      return {snapshot_id:scope.snapshot_id,entity,...(r.unit===null||state==='unknown'||state==='unavailable'?{}:{numeric:r.bi===2?-0:0}),
        source_id:'fictive-supply-source-'+r.ix,reported_at:'2034-02-01T10:00:00Z'};})};
    const entity_metadata=change(rows).filter(r=>r.domain!=='omitted').map(r=>({
      snapshot_id:scope.snapshot_id,member_id:r.member_id,entity_id:r.entity_id,
      device_id:r.device_id,device_label:r.device_id===null?null:'Gemeinsames lokales Testgerät',
      domain:r.domain,device_class:r.domain==='sensor'?'illuminance':r.domain==='binary_sensor'?'motion':null,
      label:'Gleicher fiktiver Titel',aliases:['Testname '+r.ix],original_target:'opaque:fixture/'+r.ix,
      ...(r.domain==='camera'?{camera_preview:{preview_kind:r.bi===0?'unknown':'still',
        captured_at:r.bi===0?null:'2034-02-01T09:00:00Z',reported_at:'2034-02-01T09:01:00Z',fetched_at:null}}:{})}));
    const zone=host(definition,snapshot),projection=inventory({scope,zone_projection:zone,membership_aliases:definition.memberships,entity_metadata});
    return {scope,projection,zone,rows,definition,snapshot,entity_metadata};
  }
  function expectedGroups(p,root,declared){
    const meta=new Map(declared.map(r=>[r.member_id,r]));
    const all=cls(root,'member-group'),seen=new Set();
    const direct=[],sensors=[],other=new Map();
    for(const r of p.rows){
      const d=meta.get(r.member_id);assert.ok(d);
      if(d.domain==='light'&&d.basis.includes('direct'))direct.push(r.member_id);
      else if(d.domain==='sensor'||d.domain==='binary_sensor')sensors.push(r.member_id);
      else{const k=d.domain==='omitted'?null:d.domain;if(!other.has(k))other.set(k,[]);other.get(k).push(r.member_id);}
    }
    const expected=[];
    if(direct.length)expected.push(['direct-light','light',direct]);
    if(sensors.length)expected.push(['sensors',null,sensors]);
    for(const g of p.domain_groups){const ids=other.get(g.domain)||[];
      if(ids.length)expected.push([g.domain===null?'unclassified':'domain',g.domain,ids]);}
    assert.deepEqual(all.map(g=>[attr(g,'data-device-group-kind'),attr(g,'data-domain'),cls(g,'member-row').map(r=>attr(r,'data-member-id'))]),expected);
    for(const g of all){const ls=one(cls(g,'rows'));assert.equal(ls.tagName,'ul');
      for(const r of cls(g,'member-row')){assert.strictEqual(r.parentNode,ls);const mid=attr(r,'data-member-id');assert.ok(!seen.has(mid));seen.add(mid);groupChecks++;}}
    assert.equal(seen.size,p.rows.length);
  }
  test('I1 actual explicit 13 domain ×4 basis matrix, three producer input orderings; preserve row facts and exact call identity/order',()=>{
    for(let i=0;i<3;i++){const f=fixture('fictive-iqa-zone',i),p=f.projection;
      assert.equal(p.rows.length,52);
      const a=show(oldVisual,p),b=show(visual,p);parity(p,a,b);expectedGroups(p,b.root,f.rows);
      const unusual=one(cls(b.root,'member-group').filter(g=>attr(g,'data-domain')==='constructor'));
      assert.ok(unusual.textContent.includes('Weitere Geräte · constructor'));
      const unknown=one(cls(b.root,'member-group').filter(g=>attr(g,'data-device-group-kind')==='unclassified'));
      assert.equal(cls(unknown,'member-row').length,8);
      assert.equal(cls(b.root,'shared-local').length,1);
      assert.ok(cls(b.root,'shared-local')[0].textContent.includes('lokale Mitgliedsbezüge'));
    }
  });
  test('I2 separate actual second zone with one explicitly same device/entity; no global shared claim or inferred other zone',()=>{
    const a=fixture('fictive-iqa-zone-a'),p=a.projection;
    const target=a.rows.find(r=>r.device_id==='same-explicit-device');
    const scope={...a.scope,zone_id:'fictive-iqa-zone-b'};
    const definition={zone_id:scope.zone_id,revision:scope.revision,module_ids:['inspection'],assignments:[],
      memberships:a.definition.memberships.filter(m=>m.member_id===target.member_id)};
    const snapshot={snapshot_id:scope.snapshot_id,records:a.snapshot.records.filter(r=>r.entity.entity_id===target.entity_id)};
    const zone=host(definition,snapshot),q=inventory({scope,zone_projection:zone,membership_aliases:definition.memberships,
      entity_metadata:a.entity_metadata.filter(m=>m.member_id===target.member_id)});
    assert.equal(p.rows.find(r=>r.member_id===target.member_id).native.device_id,'same-explicit-device');
    assert.equal(q.rows[0].native.device_id,'same-explicit-device');
    const pa=show(oldVisual,p),pb=show(visual,p);parity(p,pa,pb);
    const qa=show(oldVisual,q),qb=show(visual,q);parity(q,qa,qb);
    assert.equal(cls(pb.root,'shared-local').length,1);assert.equal(cls(qb.root,'shared-local').length,0);
    assert.ok(!pb.root.textContent.includes('In mehreren Zonen genutzt'));assert.ok(!qb.root.textContent.includes('In mehreren Zonen genutzt'));
    assert.ok(pb.root.textContent.includes('kein Nachweis zusätzlicher Geräte oder anderer Zonen'));
  });
  test('I3 reordered but internally coherent supplied domain/index/row contrast retains every explicit row, original formatter order and local histories',()=>{
    const f=fixture(),base=f.projection;
    for(let i=1;i<=5;i++){
      const p=copy(base),n=i*7;
      p.rows=[...p.rows.slice(n),...p.rows.slice(0,n)];
      p.domain_groups.reverse();for(const d of p.domain_groups){d.classes.reverse();for(const c of d.classes)c.member_ids.reverse();}
      const a=show(oldVisual,p),b=show(visual,p);parity(p,a,b);expectedGroups(p,b.root,f.rows);
    }
    // Actual multiple histories on members scattered across the new groups.
    const ms=[f.rows.find(r=>r.domain==='sensor'&&r.bi===2),
      f.rows.find(r=>r.domain==='climate'&&r.bi===2),
      f.rows.find(r=>r.domain===null&&r.bi===0)];
    const scope={...f.scope,module_id:'inspection'},start=1800000000000000;
    const entries=ms.map((m,i)=>{
      const context={scope,member_id:m.member_id,reference_id:null,source_id:'fictive-recorder-'+i,unit:m.unit,time_basis:'unix_epoch_us'};
      const window={start_us:start,end_us:start+100};
      const span=(a,b,status)=>({context,start_us:start+a,end_us:start+b,status});
      const sample=(offset,status,value,id)=>({context,sample_id:id,timestamp_us:start+offset,status,value,unit:status==='recorded'?m.unit:null});
      const result=history({zone:f.zone,context,window,
        coverage:i===0?[span(0,100,'covered')]:[span(0,40,'covered'),span(40,70,'unknown'),span(70,100,'covered')],
        samples:i===0?[sample(10,'recorded',-0,'sole-sample')]:[sample(10,'recorded',0,'first'),sample(50,'unknown',null,'gap'),sample(100,'recorded',7,'last')],
        carry_in:null});
      return {member_id:m.member_id,request_id:'fixture-history-'+i,entry:{request_id:'fixture-history-'+i,scope,result}};
    });
    const old=show(oldVisual,base,entries),cur=show(visual,base,entries);
    parity(base,old,cur);assert.equal(cls(cur.root,'history').length,3);
    for(const e of entries){const card=row(cur.root,e.member_id),fig=one(cls(card,'history'));
      assert.strictEqual(fig.parentNode,card);assert.equal(attr(fig,'data-history-request-id'),e.request_id);}
    const mixed=entries.map((e,i)=>i===1?{...e,entry:{...e.entry,scope:{...scope,revision:'stale-revision'}}}:e);
    const oldBad=show(oldVisual,base,mixed),newBad=show(visual,base,mixed);parity(base,oldBad,newBad);
    assert.equal(cls(newBad.root,'history').length,0);
  });
  test('I4 distinct domain Group coverage/duplicate and locality corruptions denied before formatter in old and new exact source',()=>{
    const f=fixture(),p=f.projection;
    const mutations=[
      d=>{const g=d.domain_groups.find(g=>g.domain==='light');g.classes[0].member_ids.pop();},
      d=>{const g=d.domain_groups.find(g=>g.domain==='sensor');g.classes[0].member_ids.push(d.domain_groups.find(g=>g.domain==='climate').classes[0].member_ids[0]);},
      d=>{const g=d.domain_groups.find(g=>g.domain==='constructor');g.domain='toString';},
      d=>{const g=d.domain_groups.find(g=>g.domain==='binary_sensor');g.classes.push({...g.classes[0]});},
      d=>{d.device_groups[0].member_ids.push(d.unassigned_device_member_ids[0]);},
      d=>{d.unassigned_device_member_ids.push(d.device_groups[0].member_ids[0]);},
      d=>{let r=d.rows.find(x=>x.native?.domain==='light');r.membership.basis.push('not-declared');},
      d=>{const r=d.rows.find(x=>x.native?.domain==='sensor');r.native.snapshot_id='foreign';},
      d=>{d.rows[1].entity_id=d.rows[0].entity_id;},
      d=>{const r=d.rows.find(x=>x.report_status==='not_supplied');r.report_status='unknown';},
      d=>{const r=d.rows.find(x=>x.native?.domain==='camera');r.native.camera_preview.captured_at='invalid';}
    ];
    for(const mutate of mutations){const q=copy(p);mutate(q);
      for(const fn of [oldVisual,visual]){const a=show(fn,q);
        assert.equal(attr(a.root,'data-inventory-status'),'unavailable');assert.equal(a.calls.length,0);assert.equal(cls(a.root,'member-row').length,0);assert.equal(cls(a.root,'member-group').length,0);invalidChecks++;}}
    for(const invalidScope of [{...p.scope,revision:7},{...p.scope,snapshot_id:'stale'},{...p.scope,zone_id:'foreign'}]){
      for(const fn of [oldVisual,visual]){const a=show(fn,p,undefined,invalidScope);
        assert.equal(attr(a.root,'data-inventory-status'),'unavailable');assert.equal(a.calls.length,0);invalidChecks++;}}
    console.log('INDEPENDENT_ORACLE',JSON.stringify({rowChecks,groupChecks,formatterChecks,historyChecks,invalidChecks}));
  });
}
