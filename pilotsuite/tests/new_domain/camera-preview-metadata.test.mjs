import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';

/* Ordinary synthetic existing Host/Inventory/Visual chain. No image, URL,
 * device action, network, provider or real camera data is needed. */
const C='camera.synthetic_passive', A='registry:synthetic-native-anchor';
const reportTime='2030-01-01T10:01:00Z';
const captured='2030-01-01T09:00:00.123456789Z';
const reported='2030-01-01T09:01:00Z';
const fetched='2030-01-01T09:02:00Z';
const known={preview_kind:'still',captured_at:captured,reported_at:reported,fetched_at:fetched};
const unknown={preview_kind:'unknown',captured_at:null,reported_at:null,fetched_at:null};
const OMIT=Symbol('omit optional declaration');

class E {
  constructor(tag){this.tagName=tag;this.className='';this.children=[];this.attrs=new Map();this.ownText='';}
  set textContent(v){assert.equal(typeof v,'string');this.ownText=v;}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  setAttribute(k,v){assert.equal(typeof v,'string');assert.ok(!k.startsWith('on'));this.attrs.set(k,v);}
  getAttribute(k){return this.attrs.get(k)??null;}
  append(...nodes){for(const node of nodes){assert.ok(node instanceof E);this.children.push(node);}}
  set innerHTML(_){assert.fail('expected literal text');}
  addEventListener(){assert.fail('ordinary passive row only');}
}
function nodes(e){return [e,...e.children.flatMap(nodes)];}
function one(root,cls){
  const found=nodes(root).filter(n=>n.className===cls);
  assert.equal(found.length,1,cls);return found[0];
}
function serial(e){
  return [e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(serial)];
}
function view(render,inv,scope){
  const reports=[];
  const element=render({createElement:t=>new E(t)},inv,scope,{stockSnapshotText:r=>{
    reports.push(r);return 'Fiktive Meldung: '+r.state;
  }});
  return {element,reports};
}
function cameraCard(element){
  const found=nodes(element).filter(n=>n.attrs.get('data-member-id')===C);
  assert.equal(found.length,1,'one existing local camera row');return found[0];
}
function nativeMetadata(scope,member_id,domain){
  return {snapshot_id:scope.snapshot_id,member_id,entity_id:member_id,device_id:null,
    device_label:null,domain,device_class:null,label:'Fiktives Mitglied',aliases:['Fiktiver Alias'],original_target:null};
}
function prepare(host,fixture,{state='idle',preview=OMIT,camera=true,missing=false,anchor=false}={}){
  const d=structuredClone(fixture.definition),s=structuredClone(fixture.snapshot);
  if(camera){
    d.memberships.push({member_id:C,entity_id:C,basis:['direct']});
    if(!missing)s.records.push({snapshot_id:s.snapshot_id,entity:{entity_id:C,state,attributes:{}},
      source_id:'fictive-camera-report',reported_at:reportTime});
  }
  if(anchor){
    d.presence_anchor_alias={member_id:A,entity_id:'binary_sensor.synthetic_native_anchor'};
    s.presence_anchor_record={snapshot_id:s.snapshot_id,entity:{entity_id:'binary_sensor.synthetic_native_anchor',state:'on'}};
  }
  const zone=host(d,s),scope={zone_id:zone.zone_id,revision:zone.revision,snapshot_id:zone.snapshot_id};
  const metadata=[nativeMetadata(scope,'light.reading','light')];
  if(camera){
    const c=nativeMetadata(scope,C,'camera');
    if(preview!==OMIT)c.camera_preview=structuredClone(preview);
    metadata.push(c);
  }
  return {scope,zone,metadata,input:{zone_projection:zone,scope,membership_aliases:d.memberships,entity_metadata:metadata}};
}

export function registerCameraPreviewMetadataTests({host,inventory,visual,fixture}){
  test('explicit still metadata uses the single existing camera row and distinct supplied times',()=>{
    for(const state of ['idle','streaming','unknown','unavailable',null]){
      const prepared=prepare(host,fixture,{state,preview:known});
      const before=structuredClone(prepared.input),result=inventory(prepared.input);
      const row=result.rows.find(r=>r.member_id===C);
      const original=prepared.zone.members.find(r=>r.id===C);
      assert.strictEqual(row.report,original);
      assert.deepEqual(row.native.camera_preview,known);
      assert.ok(Object.isFrozen(row.native.camera_preview));
      assert.ok(!Object.isFrozen(prepared.metadata.at(-1).camera_preview));
      const {element,reports}=view(visual,result,prepared.scope),card=cameraCard(element);
      assert.equal(one(card,'ps-device-inventory__camera-preview-kind').textContent,'Vorschauart: Standbild gemeldet');
      assert.equal(one(card,'ps-device-inventory__camera-captured-at').textContent,'Aufnahmezeit: '+captured+' (gemeldet)');
      assert.equal(one(card,'ps-device-inventory__camera-reported-at').textContent,'Zeit der Vorschau-Meldung: '+reported+' (gemeldet)');
      assert.equal(one(card,'ps-device-inventory__camera-fetched-at').textContent,'Abrufzeit laut Metadaten: '+fetched);
      const status=state===null||state==='unknown'?'unknown':state==='unavailable'?'unavailable':'supplied';
      assert.equal(card.attrs.get('data-report-status'),status);
      assert.equal(reports.filter(r=>r===original).length,status==='supplied'?1:0);
      assert.ok(!card.textContent.includes(reportTime));
      assert.ok(nodes(card).every(n=>!['img','video','iframe','button','a'].includes(n.tagName)));
      assert.ok(card.textContent.includes('kein Nachweis des Bildinhalts oder seiner Aktualität.'));
      assert.deepEqual(prepared.input,before);
    }
  });
  test('explicit missing capture is not substituted by preview report/fetch or State report time',()=>{
    for(const preview of [{...known,captured_at:null},{...unknown,reported_at:reported,fetched_at:fetched},unknown]){
      const p=prepare(host,fixture,{state:'streaming',preview});
      const {element}=view(visual,inventory(p.input),p.scope),card=cameraCard(element);
      assert.equal(one(card,'ps-device-inventory__camera-captured-at').textContent,'Aufnahmezeit: unbekannt');
      assert.equal(one(card,'ps-device-inventory__camera-preview-kind').textContent,
        'Vorschauart: '+(preview.preview_kind==='still'?'Standbild gemeldet':'unbekannt'));
      assert.equal(nodes(card).filter(n=>n.className==='ps-device-inventory__camera-reported-at').length,preview.reported_at===null?0:1);
      assert.equal(nodes(card).filter(n=>n.className==='ps-device-inventory__camera-fetched-at').length,preview.fetched_at===null?0:1);
      assert.equal(one(card,'ps-device-inventory__report-value').textContent,'Fiktive Meldung: streaming');
      assert.ok(!card.textContent.includes(reportTime));
    }
    const p=prepare(host,fixture,{missing:true,preview:known,anchor:true});
    const result=inventory(p.input), row=result.rows.find(r=>r.member_id===C);
    assert.equal(row.report,null);assert.equal(row.report_status,'not_supplied');
    assert.ok(!result.rows.some(r=>r.member_id===A));
    const {element,reports}=view(visual,result,p.scope),card=cameraCard(element);
    assert.equal(card.attrs.get('data-report-status'),'not_supplied');
    assert.equal(one(card,'ps-device-inventory__camera-preview-kind').textContent,'Vorschauart: Standbild gemeldet');
    assert.ok(!nodes(card).some(n=>n.className==='ps-device-inventory__report-value'));
    assert.ok(reports.every(r=>r.id!==C));
  });
  test('closed optional preview shape rejects malformed declarations or wrong local identity',()=>{
    const bad=[null,undefined,{}, {...known,preview_kind:'video'}, {...known,preview_kind:'other'},
      {...known,capture_extra:true}, {...unknown,captured_at:captured}, {...known,captured_at:123},
      {...known,captured_at:'2030-02-29T10:00:00Z'}, {...known,captured_at:'2030-01-01T24:00:00Z'},
      {...known,captured_at:'2030-01-01T10:00:00+01:00'}, {...known,captured_at:'2030-01-01T10:00:00.1234567890Z'},
      {...known,reported_at:'non-time'}, {...known,fetched_at:'2030-04-31T10:00:00Z'},
      {...known,fetched_at:'2030-01-01T10:00:60Z'}];
    for(const preview of bad){
      const p=prepare(host,fixture);
      p.metadata.at(-1).camera_preview=preview;
      assert.throws(()=>inventory(p.input),TypeError);
    }
    const good=prepare(host,fixture,{preview:{...known,captured_at:'2032-02-29T10:00:00Z'}});
    assert.equal(inventory(good.input).rows.find(r=>r.member_id===C).native.camera_preview.captured_at,'2032-02-29T10:00:00Z');
    for(const patch of [{domain:'light'},{domain:null},{snapshot_id:'foreign'},
      {member_id:'light.reading'},{entity_id:'camera.other'}]){
      const p=prepare(host,fixture,{preview:known});Object.assign(p.metadata.at(-1),patch);
      assert.throws(()=>inventory(p.input),TypeError);
    }
    const wrongEntity=prepare(host,fixture,{camera:false});
    Object.assign(wrongEntity.metadata[0],{domain:'camera',camera_preview:known});
    assert.throws(()=>inventory(wrongEntity.input),TypeError);
  });
  test('malformed passed-through preview remains neutral before ordinary row rendering',()=>{
    const p=prepare(host,fixture,{preview:known}),actual=inventory(p.input);
    for(const preview of [null,{...unknown,captured_at:captured},{...known,captured_at:'invalid'},
      {...known,foreign:true}]){
      const fake=structuredClone(actual);fake.rows.find(r=>r.member_id===C).native.camera_preview=preview;
      const {element,reports}=view(visual,fake,p.scope);
      assert.equal(element.attrs.get('data-inventory-status'),'unavailable');
      assert.equal(reports.length,0);
      assert.ok(!nodes(element).some(n=>n.className==='ps-device-inventory__member-row'));
    }
    const noCamera=prepare(host,fixture,{camera:false}),fake=structuredClone(inventory(noCamera.input));
    fake.rows.find(r=>r.member_id==='light.reading').native.camera_preview=known;
    const {element,reports}=view(visual,fake,noCamera.scope);
    assert.equal(element.attrs.get('data-inventory-status'),'unavailable');
    assert.equal(reports.length,0);
  });
}

export function registerCameraPreviewLegacyEquivalence({host,inventory,visual,oldInventory,oldVisual,fixture}){
  test('absent optional preview preserves actual old DTO and literal DOM exactly',()=>{
    for(const camera of [false,true])for(const state of ['idle','unknown','unavailable',null])for(const anchor of [false,true]){
      const p=prepare(host,fixture,{camera,state,anchor});
      const before=oldInventory(p.input),after=inventory(p.input);
      assert.equal(JSON.stringify(after),JSON.stringify(before));
      assert.deepEqual(after,before);
      const a=view(oldVisual,before,p.scope), b=view(visual,after,p.scope);
      assert.deepEqual(serial(a.element),serial(legacyDeviceAppearance(b.element,a.element)));
      assert.equal(a.reports.length,b.reports.length);
      for(let j=0;j<a.reports.length;j++)assert.strictEqual(a.reports[j],b.reports[j]);
      assert.ok(!nodes(b.element).some(n=>n.className.startsWith('ps-device-inventory__camera-')));
    }
  });
}
