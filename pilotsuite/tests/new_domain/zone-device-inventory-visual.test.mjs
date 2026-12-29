import assert from 'node:assert/strict';
import {test} from 'node:test';

/** Minimal inert DOM shim. It only records the DOM methods the passive renderer
 * uses. It is not a browser or an accessibility/layout proof. */
class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.className = '';
    this.children = [];
    this.attributes = new Map();
    this.ownText = '';
  }
  set textContent(value) {
    assert.equal(typeof value, 'string');
    this.ownText = value;
    this.children = [];
  }
  get textContent() {
    return this.ownText + this.children.map(child => child.textContent).join('');
  }
  setAttribute(name, value) {
    assert.equal(typeof value, 'string');
    assert.ok(!name.startsWith('on'));
    this.attributes.set(name, value);
  }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  append(...nodes) {
    assert.ok(nodes.every(node => node instanceof Element));
    this.children.push(...nodes);
  }
  set innerHTML(_) { throw new Error('Markup assignment is forbidden in this inert test.'); }
  addEventListener() { throw new Error('Event handlers are forbidden in this inert test.'); }
}
function inertDocument() {
  const created = [];
  const allowed = new Set(['section','article','h2','h3','h4','h5','p','dl','dt','dd','div','ul','li']);
  return {
    created,
    createElement(tag) {
      assert.ok(allowed.has(tag), 'Unexpected element: ' + tag);
      const element = new Element(tag);
      created.push(element);
      return element;
    }
  };
}
function walk(node){return [node,...node.children.flatMap(walk)];}
function withAttr(node,key,val){return walk(node).filter(x=>x.getAttribute(key)===val);}
function withClass(node,cls){return walk(node).filter(x=>x.className.split(' ').includes(cls));}
function exactlyOne(rows){assert.equal(rows.length,1);return rows[0];}
const clone=v=>JSON.parse(JSON.stringify(v));
const L='light-member-a',L2='light-member-b',C='climate-member',T='temperature-member',
  X='lux-member',U='uncategorized-member',N='no-report-member';
export const hostileLabel='<button data-note="literal">Gerät & Text</button>';
export const hostileTarget='opaque:<native-original>literal</native-original>';
export function registerDeviceInventoryVisualTests(render,makeInventory){
  const base=makeInventory('base'),scope=base.scope;
  let cases=0;
  function show(value=base,selected=scope){
    const doc=inertDocument(),before=JSON.stringify(value),calls=[];
    const section=render(doc,value,selected,{stockSnapshotText(report){
      calls.push(report);
      // Passive injected same formatter interface; exact numeric/zero and
      // State text remain the supplied report, never a renderer conversion.
      return 'FORMAT '+report.state+' · '+(report.numeric===null?'kein Zahlenwert':
        Object.is(report.numeric,-0)?'-0':String(report.numeric))+
        (report.brightnessPct===null?'':' · Stufe '+(Object.is(report.brightnessPct,-0)?'-0':String(report.brightnessPct)));
    }});
    assert.equal(JSON.stringify(value),before);
    assert.equal(section.tagName,'section');
    assert.equal(doc.created[0],section);
    assert.equal(section.getAttribute('aria-label'),'Geräte und Entitäten');
    assert.equal(walk(section).length,doc.created.length);
    assert.ok(doc.created.every(e=>walk(section).includes(e)));
    cases++;
    return {section,doc,calls};
  }
  function neutral(value,selected){
    const {section,calls}=show(value,selected);
    assert.equal(section.getAttribute('data-inventory-status'),'unavailable');
    assert.equal(calls.length,0);
    assert.equal(withClass(section,'ps-device-inventory__member-row').length,0);
    assert.ok(section.textContent.includes('Kein zugeordnetes Geräteinventar verfügbar.'));
  }
  test('actual Host→W02→DeviceInventory: one canonical local row, exact supplied formatter inputs once',()=>{
    const {section,calls}=show();
    assert.equal(section.getAttribute('data-inventory-status'),'supplied');
    const cards=withClass(section,'ps-device-inventory__member-row');
    assert.equal(cards.length,base.rows.length);assert.equal(cards.length,10);
    assert.deepEqual(cards.map(c=>c.getAttribute('data-member-id')),['light-member-a','light-member-b','lux-member','presence-report-example','presence-source-example','temperature-member','climate-member','portable-media-member','no-report-member','uncategorized-member']);
    const supplied=base.rows.filter(r=>r.report_status==='supplied').map(r=>r.report);
    assert.equal(calls.length,supplied.length);
    calls.forEach((r,i)=>assert.strictEqual(r,supplied[i]));
    for(const row of base.rows){
      const card=exactlyOne(withAttr(section,'data-member-id',row.member_id));
      assert.equal(card.getAttribute('data-report-status'),row.report_status);
      assert.equal(exactlyOne(withClass(card,'ps-device-inventory__entity-id')).textContent,'Entität: '+row.entity_id);
      assert.equal(exactlyOne(withClass(card,'ps-device-inventory__stable-member')).textContent,'Mitglied: '+row.member_id);
      assert.equal(withClass(card,'ps-device-inventory__report-value').length,row.report_status==='supplied'?1:0);
    }
    const l=exactlyOne(withAttr(section,'data-member-id',L));
    const l2=exactlyOne(withAttr(section,'data-member-id',L2));
    const lux=exactlyOne(withAttr(section,'data-member-id',X));
    const temp=exactlyOne(withAttr(section,'data-member-id',T));
    assert.equal(exactlyOne(withClass(l,'ps-device-inventory__report-value')).textContent,'FORMAT on · kein Zahlenwert · Stufe 0');
    assert.equal(exactlyOne(withClass(l2,'ps-device-inventory__report-value')).textContent,'FORMAT off · kein Zahlenwert · Stufe -0');
    assert.equal(exactlyOne(withClass(lux,'ps-device-inventory__report-value')).textContent,'FORMAT 0 · 0');
    assert.equal(exactlyOne(withClass(temp,'ps-device-inventory__report-value')).textContent,'FORMAT -0.00 · -0');
    assert.notEqual(exactlyOne(withClass(l,'ps-device-inventory__entity-id')).textContent,
      exactlyOne(withClass(l2,'ps-device-inventory__entity-id')).textContent);
  });

  test('actual unknown, unavailable and missing report never calls formatter or invents zero/device metadata',()=>{
    const provided=makeInventory('unavailable'),{section,calls}=show(provided,provided.scope);
    for(const [member,status,label] of [[U,'unknown','Meldung unbekannt'],[N,'not_supplied','Keine Meldung vorgelegt'],
        [C,'unavailable','Meldung nicht verfügbar']]){
      const row=exactlyOne(withAttr(section,'data-member-id',member));
      assert.equal(row.getAttribute('data-report-status'),status);
      assert.equal(exactlyOne(withClass(row,'ps-device-inventory__report-status')).textContent,label);
      assert.equal(withClass(row,'ps-device-inventory__report-value').length,0);
      assert.ok(!calls.includes(provided.rows.find(r=>r.member_id===member).report));
    }
    const unknown=exactlyOne(withAttr(section,'data-member-id',U));
    assert.ok(unknown.textContent.includes('Domäne: nicht angegeben'));
    assert.equal(withClass(unknown,'ps-device-inventory__report-value').length,0);
    const missing=exactlyOne(withAttr(section,'data-member-id',N));
    assert.ok(missing.textContent.includes('Keine Zusatzmetadaten vorgelegt.'));
    assert.ok(missing.textContent.includes('Original-Ziel (nur Referenz): nicht angegeben'));
    assert.ok(unknown.textContent.includes('Mitgliedschaft: nicht angegeben'));
    const absent=makeInventory('missing-all'),doc=inertDocument();
    const r=render(doc,absent,absent.scope);
    assert.equal(withClass(r,'ps-device-inventory__member-row').length,absent.rows.length);
    assert.equal(withClass(r,'ps-device-inventory__report-value').length,0);
    assert.ok(withClass(r,'ps-device-inventory__member-row').every(v=>v.getAttribute('data-report-status')==='not_supplied'));
  });

  test('local device groups, explicit categories and role groups are references only; shared not global inference',()=>{
    const {section}=show();
    const deviceBox=exactlyOne(withClass(section,'ps-device-inventory__devices'));
    const groups=withClass(deviceBox,'ps-device-inventory__device-group');
    assert.equal(groups.length,base.device_groups.length);
    groups.forEach((g,i)=>{
      assert.equal(exactlyOne(withClass(g,'ps-device-inventory__group-device-id')).textContent,'Geräte-ID: '+base.device_groups[i].device_id);
      assert.deepEqual(withClass(g,'ps-device-inventory__member-ref').map(r=>r.getAttribute('data-member-ref')),base.device_groups[i].member_ids);
    });
    const shared=exactlyOne(withClass(deviceBox,'ps-device-inventory__shared-local'));
    assert.ok(shared.textContent.includes('lokale Mitgliedsbezüge zu derselben ausdrücklich gelieferten Geräte-ID'));
    assert.ok(deviceBox.textContent.includes('lokale Mitglieder: 2'));
    const rowT=exactlyOne(withAttr(section,'data-member-id',T));
    assert.equal(exactlyOne(withClass(rowT,'ps-device-inventory__device-label')).textContent,'Gerätebezeichnung: nicht angegeben');
    const categoryBox=exactlyOne(withClass(section,'ps-device-inventory__categories'));
    assert.deepEqual(withClass(categoryBox,'ps-device-inventory__member-ref').map(r=>r.getAttribute('data-member-ref')).sort(),
      base.rows.map(r=>r.member_id));
    const roles=exactlyOne(withClass(section,'ps-device-inventory__roles'));
    const roleGroups=withClass(roles,'ps-device-inventory__role-group');
    assert.equal(roleGroups.length,base.role_groups.length);
    assert.equal(roleGroups.filter(r=>r.getAttribute('data-role')==='presence').length,1);
    const ambiguous=exactlyOne(roleGroups.filter(r=>r.getAttribute('data-binding-status')==='ambiguous'));
    assert.ok(ambiguous.textContent.includes('Mehrere deklarierte Bezüge, keine Auswahl'));
    assert.ok(ambiguous.textContent.includes('Ausgewählter Bezug: nicht angegeben'));
    assert.equal(withClass(ambiguous,'ps-device-inventory__declared-reference').length,2);
    assert.ok(roles.textContent.includes('Designiertes meldendes Mitglied: presence-report-example'));
    for(const g of [deviceBox,categoryBox,roles]){
      assert.equal(withClass(g,'ps-device-inventory__member-row').length,0);
      assert.equal(withClass(g,'ps-device-inventory__report-value').length,0);
    }
    assert.ok(section.textContent.includes('kein Nachweis zusätzlicher Geräte oder anderer Zonen'));
  });

  test('actual supplied hostile-looking labels, formatter text and original target are literal, no link/control',()=>{
    const value=makeInventory('hostile'),doc=inertDocument();
    const original=JSON.stringify(value),seen=[];
    const section=render(doc,value,value.scope,{stockSnapshotText(report){seen.push(report);return '<em>Wortlaut</em>'}});
    assert.equal(JSON.stringify(value),original);
    const l=exactlyOne(withAttr(section,'data-member-id',L));
    assert.equal(exactlyOne(withClass(l,'ps-device-inventory__member-title')).textContent,hostileLabel);
    assert.equal(exactlyOne(withClass(l,'ps-device-inventory__original-target')).textContent,'Original-Ziel (nur Referenz): '+hostileTarget);
    assert.equal(exactlyOne(withClass(l,'ps-device-inventory__report-value')).textContent,'<em>Wortlaut</em>');
    assert.ok(seen.every(r=>value.rows.some(row=>row.report_status==='supplied'&&row.report===r)));
    assert.ok(doc.created.every(node=>!['a','button','input','script','img','iframe','em'].includes(node.tagName)));
    assert.ok(doc.created.every(node=>node.getAttribute('href')===null&&node.getAttribute('onclick')===null));
  });

  test('actual empty inventory and actual no metadata remain neutral, not absence judgement',()=>{
    const empty=makeInventory('empty'),{section,calls}=show(empty,empty.scope);
    assert.equal(section.getAttribute('data-inventory-status'),'supplied');
    assert.equal(withClass(section,'ps-device-inventory__member-row').length,0);
    assert.equal(calls.length,0);
    assert.ok(section.textContent.includes('Keine lokalen Mitgliedseinträge vorgelegt.'));
    assert.equal(withClass(section,'ps-device-inventory__role-group').length,empty.role_groups.length);
    assert.ok(withClass(section,'ps-device-inventory__role-group').every(g=>g.getAttribute('data-binding-status')==='absent'));
    assert.equal(withClass(section,'ps-device-inventory__member-ref').length,0);
    const missing=makeInventory('no-metadata'),result=show(missing,missing.scope).section;
    assert.equal(withClass(result,'ps-device-inventory__member-row').length,missing.rows.length);
    assert.equal(withClass(result,'ps-device-inventory__device-group').length,0);
    assert.equal(withClass(result,'ps-device-inventory__native-unknown').length,missing.rows.length);
  });

  test('foreign or malformed scope, duplicate rows and false group references remain neutral',()=>{
    neutral(null,scope);neutral(base,null);
    for(const [k,v] of [['zone_id','elsewhere'],['revision','7'],['revision',8],['snapshot_id','old']]){
      neutral(base,{...scope,[k]:v});
      const p=clone(base);p.scope[k]=v;neutral(p,scope);
    }
    for(const change of [
      p=>p.schema='other',
      p=>p.rows.push(clone(p.rows[0])),
      p=>p.rows[1].entity_id=p.rows[0].entity_id,
      p=>p.rows[0].membership.id='foreign',
      p=>p.rows.find(r=>r.report_status==='supplied').report.snapshot_id='old',
      p=>p.rows.find(r=>r.report_status==='not_supplied').report_status='supplied',
      p=>p.rows.find(r=>r.report_status==='unknown').report_status='supplied',
      p=>p.rows.find(r=>r.native).native.entity_id='foreign',
      p=>p.domain_groups[0].classes[0].member_ids.push('foreign'),
      p=>p.domain_groups[0].classes[0].member_ids.push(p.domain_groups[0].classes[0].member_ids[0]),
      p=>p.domain_groups[0].domain='invented',
      p=>p.device_groups[0].member_ids.push(p.device_groups[1].member_ids[0]),
      p=>p.device_groups[0].label='invented device',
      p=>p.unassigned_device_member_ids.push(p.device_groups[0].member_ids[0]),
      p=>p.role_groups.push(clone(p.role_groups[0])),
      p=>p.role_groups[0].references[0].report_member_id='foreign',
      p=>p.role_groups.find(r=>r.binding.status==='ambiguous').binding.reference_id='chosen-by-guesser',
      p=>p.unassigned_role_member_ids.push(p.role_groups[0].member_ids[0]),
    ]){
      const p=clone(base);change(p);neutral(p,scope);
    }
    assert.throws(()=>render(inertDocument(),base,scope),TypeError);
    assert.throws(()=>render(inertDocument(),base,scope,{stockSnapshotText(){return 0}}),TypeError);
    assert.ok(cases>=25);console.log('Exact local device inventory visual cases:',cases);
  });
}
