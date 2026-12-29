/* Actual V12 Host -> W02 -> Inventory comparison for the design successor.
 * All inputs are fictional; detached DOM/CSS declarations, not browser/layout proof.
 * Existing V12 visual source is the exact semantic comparator, not a second UI.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const P='ps-device-inventory__';
const OMIT=Symbol('omitted');
const SVG='http://www.w3.org/2000/svg';
class Element{
  constructor(tagName,document,namespaceURI=null){this.tagName=tagName;this.ownerDocument=document;this.namespaceURI=namespaceURI;this.parentNode=null;this.className='';this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){assert.equal(typeof value,'string');this.ownText=value;this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.strictEqual(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){assert.equal(typeof value,'string');assert.ok(!name.startsWith('on'));this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  set innerHTML(_){assert.fail('No markup assignment');}
  addEventListener(){assert.fail('No event handlers');}
}
function doc(){
  const allowed=new Set(['section','div','ul','li','h3','h4','h5','p','figure','figcaption']);
  const document={created:[],createElement(tag){assert.ok(allowed.has(tag),'unexpected passive element '+tag);const e=new Element(tag,this);this.created.push(e);return e;},
    createElementNS(namespace,tag){assert.equal(namespace,SVG);assert.ok(['svg','polyline','circle'].includes(tag));const e=new Element(tag,this,namespace);this.created.push(e);return e;}};
  return document;
}
const walk=n=>[n,...n.children.flatMap(walk)];
const cls=(n,k)=>walk(n).filter(x=>x.className.split(' ').includes(k)||(x.getAttribute('class')??'').split(' ').includes(k));
const one=(xs,label)=>{assert.equal(xs.length,1,label);return xs[0];};
const row=(root,mid)=>one(walk(root).filter(x=>x.getAttribute('data-member-id')===mid),mid);
const attr=(n,k)=>n.getAttribute(k);
const memberOrder=root=>cls(root,P+'member-row').map(n=>attr(n,'data-member-id'));
const groupRows=root=>cls(root,P+'member-group').map(g=>({kind:attr(g,'data-device-group-kind'),domain:attr(g,'data-domain'),label:attr(g,'aria-label'),ids:memberOrder(g)}));
const serial=n=>({tag:n.tagName,ns:n.namespaceURI,cls:n.className,text:n.ownText,attributes:[...n.attributes],children:n.children.map(serial)});
const semanticLeaf=n=>({tag:n.tagName,ns:n.namespaceURI,cls:n.className,text:n.ownText,attributes:[...n.attributes].filter(([k])=>k!=='style')});
const leafMultiset=n=>walk(n).filter(x=>!x.children.length).map(x=>JSON.stringify(semanticLeaf(x))).sort();
const semanticTree=n=>({...semanticLeaf(n),children:n.children.map(semanticTree)});
const oldShare='Mehrere lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID.';
const newShare='Mehrere Entitäten desselben Geräts: lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID.';
function oldShareText(n){const copy=semanticTree(n);function visit(x){if(x.cls===P+'shared-local'){assert.equal(x.text,newShare);x.text=oldShare;}x.children.forEach(visit);}visit(copy);return copy;}

export function registerDevicePresentationTests({oldVisual,visual,host,inventory,history,make}){
  function show(fn,p,bindings=OMIT){
    const d=doc(),calls=[],before=JSON.stringify(p);
    const options={stockSnapshotText(report){assert.ok(p.rows.some(x=>x.report===report&&x.report_status==='supplied'));calls.push(report);return 'Original '+report.state+' · '+(report.numeric===null?'kein Zahlenwert':Object.is(report.numeric,-0)?'-0':String(report.numeric))}};
    if(bindings!==OMIT)options.historyBindings=bindings;
    const root=fn(d,p,p.scope,options);
    assert.equal(JSON.stringify(p),before);assert.equal(root.parentNode,null);
    assert.equal(walk(root).length,d.created.length);assert.equal(new Set(walk(root)).size,d.created.length);
    assert.ok(d.created.every(n=>n.getAttribute('href')===null&&n.getAttribute('onclick')===null));
    return {root,calls};
  }
  function sameMemberSemantics(prior,next,p){
    assert.equal(attr(next.root,'data-inventory-status'),attr(prior.root,'data-inventory-status'));
    assert.equal(memberOrder(next.root).length,p.rows.length);
    assert.deepEqual(memberOrder(next.root).sort(),p.rows.map(r=>r.member_id).sort());
    assert.equal(next.calls.length,prior.calls.length);
    const expected=p.rows.filter(r=>r.report_status==='supplied').map(r=>r.report);
    assert.equal(expected.length,next.calls.length);
    expected.forEach((v,i)=>{assert.strictEqual(prior.calls[i],v);assert.strictEqual(next.calls[i],v);});
    p.rows.forEach(r=>{
      const a=row(prior.root,r.member_id),b=row(next.root,r.member_id);
      assert.equal(attr(a,'data-report-status'),attr(b,'data-report-status'));
      assert.deepEqual(leafMultiset(b),leafMultiset(a));
      const summary=one(cls(b,P+'member-summary'),'exact summary'),metadata=one(cls(b,P+'member-metadata'),'exact metadata');
      assert.strictEqual(b.children[0],summary);assert.strictEqual(b.children[1],metadata);
      assert.equal(summary.children[0].className,P+'member-title');
      assert.equal(cls(summary,P+'report-value').length,r.report_status==='supplied'?1:0);
      assert.match(metadata.getAttribute('style'),/flex-wrap:wrap/);
    });
    for(const k of ['devices','categories','roles']){
      const a=cls(prior.root,P+k),b=cls(next.root,P+k);assert.equal(a.length,b.length);
      if(a.length){assert.equal(a.length,1);assert.deepEqual(k==='devices'?oldShareText(b[0]):semanticTree(b[0]),semanticTree(a[0]));}
      b.forEach(g=>{assert.equal(cls(g,P+'member-row').length,0);assert.equal(cls(g,P+'report-value').length,0);});
    }
  }
  function additional(){
    const scope={zone_id:'fictive-zone-presentation',revision:4,snapshot_id:'fictive-presentation-snapshot'};
    const rows=[
      ['a-effective-light','light.fictive_effective',['effective'],'light',null,'on'],
      ['b-direct-sensor','sensor.fictive_lux',['direct'],'sensor','illuminance','0'],
      ['c-direct-light','light.fictive_direct',['direct'],'light',null,'off'],
      ['d-mixed-light','light.fictive_mixed',['effective','direct'],'light',null,'on'],
      ['e-no-domain','light.misleading_prefix',['direct'],null,null,'unknown'],
      ['f-media','media_player.fictive_portable',['direct'],'media_player','speaker','paused'],
      ['g-camera','camera.fictive_preview',['direct'],'camera',null,'idle'],
      ['h-no-metadata','binary_sensor.misleading_prefix',['effective'],null,null,null]
    ];
    const definition={zone_id:scope.zone_id,revision:scope.revision,module_ids:['display'],assignments:[],
      memberships:rows.map(([member_id,entity_id,basis])=>({member_id,entity_id,basis}))};
    const snapshot={snapshot_id:scope.snapshot_id,records:rows.filter(r=>r[5]!==null).map(([m,entity_id,b,d,c,state])=>({
      snapshot_id:scope.snapshot_id,entity:{entity_id,state,...(m==='b-direct-sensor'?{attributes:{unit_of_measurement:'lx'}}:{})},
      ...(m==='b-direct-sensor'?{numeric:0}:{}),...(m==='c-direct-light'?{brightnessPct:0}:{}),
      source_id:'fictive-native-report-source',reported_at:'2030-01-03T08:30:00Z'}))};
    const entity_metadata=rows.filter(r=>r[0]!=='h-no-metadata').map(([member_id,entity_id,basis,domain,device_class])=>({
      snapshot_id:scope.snapshot_id,member_id,entity_id,device_id:['a-effective-light','d-mixed-light'].includes(member_id)?'same-local-device':null,
      device_label:['a-effective-light','d-mixed-light'].includes(member_id)?'Lokale Leuchte':null,
      domain,device_class,label:member_id==='e-no-domain'?'Sieht wie Licht aus':member_id,aliases:[],
      original_target:member_id==='g-camera'?'literal:existing-original-camera':null,
      ...(member_id==='g-camera'?{camera_preview:{preview_kind:'still',captured_at:null,
        reported_at:'2030-01-03T08:30:00Z',fetched_at:'2030-01-03T08:31:00Z'}}:{})
    }));
    const zone=host(definition,snapshot);
    const p=inventory({scope,zone_projection:zone,membership_aliases:definition.memberships,entity_metadata});
    return {scope,p,zone};
  }
  test('D1 design groups canonical existing member rows; explicit lighting before compact sensors',()=>{
    const p=make('base'),old=show(oldVisual,p),next=show(visual,p);
    sameMemberSemantics(old,next,p);
    assert.deepEqual(groupRows(next.root),[
      {kind:'direct-light',domain:'light',label:'Direkt zugeordnete Beleuchtung',ids:['light-member-a','light-member-b']},
      {kind:'sensors',domain:null,label:'Sensoren und Binärsensoren',ids:['lux-member','presence-report-example','presence-source-example','temperature-member']},
      {kind:'domain',domain:'climate',label:'Klima',ids:['climate-member']},
      {kind:'domain',domain:'media_player',label:'Medien',ids:['portable-media-member']},
      {kind:'unclassified',domain:null,label:'Keine Domäne angegeben',ids:['no-report-member','uncategorized-member']}
    ]);
    const sensors=one(cls(next.root,P+'member-group').filter(g=>attr(g,'data-device-group-kind')==='sensors'));
    const list=one(cls(sensors,P+'rows'));assert.match(attr(list,'style'),/display:grid/);
    assert.doesNotMatch(attr(list,'style'),/grid-template-columns/);
    assert.ok(cls(sensors,P+'member-row').every(r=>attr(r,'style').includes('border-bottom:')));
    assert.equal(one(cls(row(next.root,'lux-member'),P+'report-value')).textContent,'Original 0 · 0');
    assert.equal(one(cls(row(next.root,'temperature-member'),P+'report-value')).textContent,'Original -0.00 · -0');
    assert.equal(one(cls(next.root,P+'shared-local')).textContent,newShare);
    assert.ok(!next.root.textContent.includes('In mehreren Zonen genutzt'),'local group alone cannot prove cross-zone sharing');
  });
  test('D2 unavailable, hostile literal, missing reports, empty and missing metadata preserve every State/ref semantic',()=>{
    for(const variant of ['unavailable','hostile','missing-all','empty','no-metadata']){
      const p=make(variant),old=show(oldVisual,p),next=show(visual,p);
      sameMemberSemantics(old,next,p);
      if(variant==='no-metadata')assert.deepEqual(groupRows(next.root),[{kind:'unclassified',domain:null,label:'Keine Domäne angegeben',ids:p.rows.map(r=>r.member_id)}]);
      if(variant==='empty')assert.equal(groupRows(next.root).length,0);
      if(variant==='missing-all')assert.equal(next.calls.length,0);
    }
  });
  test('D3 actual direct, effective and mixed light only by explicit metadata; no prefix guessing, same local device reference',()=>{
    const {p}=additional(),old=show(oldVisual,p),next=show(visual,p);sameMemberSemantics(old,next,p);
    assert.deepEqual(groupRows(next.root),[
      {kind:'direct-light',domain:'light',label:'Direkt zugeordnete Beleuchtung',ids:['c-direct-light','d-mixed-light']},
      {kind:'sensors',domain:null,label:'Sensoren und Binärsensoren',ids:['b-direct-sensor']},
      {kind:'domain',domain:'camera',label:'Kameras',ids:['g-camera']},
      {kind:'domain',domain:'light',label:'Weitere Leuchten',ids:['a-effective-light']},
      {kind:'domain',domain:'media_player',label:'Medien',ids:['f-media']},
      {kind:'unclassified',domain:null,label:'Keine Domäne angegeben',ids:['e-no-domain','h-no-metadata']}
    ]);
    const shared=one(cls(next.root,P+'shared-local'));
    assert.match(shared.textContent,/Mehrere Entitäten desselben Geräts/);
    assert.equal(one(cls(row(next.root,'g-camera'),P+'camera-captured-at')).textContent,'Aufnahmezeit: unbekannt');
    assert.equal(one(cls(row(next.root,'g-camera'),P+'original-target')).textContent,'Original-Ziel (nur Referenz): literal:existing-original-camera');
    assert.equal(cls(row(next.root,'e-no-domain'),P+'report-value').length,0);
    assert.equal(cls(row(next.root,'h-no-metadata'),P+'report-value').length,0);
  });
  test('D4 actual History projection, gaps and latest true zero stay exact same bottom figure; current report and camera distinct',()=>{
    const {scope,p,zone}=additional();
    const moduleScope={...scope,module_id:'display'};
    const context={scope:moduleScope,member_id:'b-direct-sensor',reference_id:null,source_id:'fictive-history-source',unit:'lx',time_basis:'unix_epoch_us'};
    const start=1800000000000000,end=start+100;
    const span=(a,b,status)=>({context:structuredClone(context),start_us:start+a,end_us:start+b,status});
    const sample=(sample_id,offset,value,status='recorded',unit='lx')=>({context:structuredClone(context),sample_id,timestamp_us:start+offset,status,value,unit});
    const result=history({zone,context,window:{start_us:start,end_us:end},coverage:[span(0,20,'covered'),span(20,60,'unknown'),span(60,100,'covered')],
      samples:[sample('one',0,4),sample('gap',40,null,'missing',null),sample('last',100,0)],carry_in:null});
    const entry={request_id:'history-fictive-presentation',scope:moduleScope,result};
    const bindings=[{member_id:'b-direct-sensor',request_id:entry.request_id,entry}];
    const old=show(oldVisual,p,bindings),next=show(visual,p,bindings);sameMemberSemantics(old,next,p);
    const a=one(cls(old.root,P+'history')),b=one(cls(next.root,P+'history'));
    assert.deepEqual(serial(b),serial(a));
    const r=row(next.root,'b-direct-sensor');assert.strictEqual(r.children.at(-1),b);
    assert.equal(attr(b,'data-history-status'),'recorded_with_gaps');
    assert.equal(one(cls(b,P+'history-latest-value')).textContent,'Letzter aufgezeichneter Messpunkt: 0 lx');
    assert.equal(cls(b,P+'history-segment').length,0);
    assert.equal(one(cls(r,P+'report-value')).textContent,'Original 0 · 0');
    assert.equal(one(cls(row(next.root,'g-camera'),P+'camera-captured-at')).textContent,'Aufnahmezeit: unbekannt');
    assert.deepEqual(serial(show(visual,p,[{...bindings[0],request_id:'wrong'}]).root),serial(show(visual,p).root));
  });
  test('D5 same malformed scope, report status and group denials still neutral before any formatter or card',()=>{
    const p=make('base');
    for(const value of [
      {...p,scope:{...p.scope,revision:'foreign'}},
      {...p,rows:[...p.rows,p.rows[0]]},
      {...p,rows:p.rows.map((r,i)=>i===0?{...r,report_status:'supplied',report:null}:r)},
      {...p,domain_groups:p.domain_groups.slice(1)},
      {...p,role_groups:p.role_groups.filter(x=>x.role!=='presence')},
    ]){
      const d=doc();let calls=0;
      const root=visual(d,value,p.scope,{stockSnapshotText(){calls++;return 'never'}});
      assert.equal(attr(root,'data-inventory-status'),'unavailable');assert.equal(calls,0);
      assert.equal(cls(root,P+'member-row').length,0);assert.equal(cls(root,P+'member-group').length,0);
    }
  });
}
