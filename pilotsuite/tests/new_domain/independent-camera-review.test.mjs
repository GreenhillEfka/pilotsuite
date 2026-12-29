import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';

/* All data are fictional already supplied ordinary report/metadata objects. */
export function registerIndependentCameraReview({prepareStock,host,inventory,visual,oldInventory,oldVisual,
    prepareDevice,prepareOldDevice,fixture}){
  const MEMBER='fictional-camera-member',ENTITY='camera.synthetic_passive_review',ANCHOR_MEMBER='fictional-anchor-report';
  const GENERIC='2030-01-01T10:01:00Z',CAPTURE='2000-02-29T11:00:00.123456789Z',
    REPORT='2030-01-01T09:00:00Z',FETCH='2030-01-01T10:00:00Z';
  const own=(o,k)=>Object.hasOwn(o,k);
  const known={preview_kind:'still',captured_at:CAPTURE,reported_at:REPORT,fetched_at:FETCH};
  const unknown={preview_kind:'unknown',captured_at:null,reported_at:REPORT,fetched_at:null};
  const walk=e=>[e,...e.children.flatMap(walk)];
  function doc(){
    class Node {
      constructor(tag,owner){this.tagName=tag;this.className='';this.ownerDocument=owner;this.nodeType=1;this.parentNode=null;this.children=[];this.attrs=new Map();this.ownText='';}
      set textContent(value){assert.equal(typeof value,'string');this.ownText=value;}
      get textContent(){return this.ownText+this.children.map(e=>e.textContent).join('');}
      setAttribute(k,v){assert.equal(typeof v,'string');this.attrs.set(k,v);}
      getAttribute(k){return this.attrs.get(k)??null;}
      append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);assert.strictEqual(node.ownerDocument,this.ownerDocument);node.parentNode=this;this.children.push(node);}}
    }
    const created=[];
    const d={created,createElement(tag){const n=new Node(tag,d);created.push(n);return n;}};
    return d;
  }
  const serial=e=>[e.tagName,e.className,[...e.attrs],e.ownText,e.children.map(serial)];
  const cameraCard=root=>{
    const candidates=walk(root).filter(e=>e.getAttribute('data-member-id')===MEMBER);
    assert.equal(candidates.length,1);return candidates[0];
  };
  const labels=(root,cls)=>walk(root).filter(e=>e.className===cls).map(e=>e.textContent);
  function context({state='idle',missing=false,anchor=false,preview,includeCamera=true}={}){
    const definition=structuredClone(fixture.definition),snapshot=structuredClone(fixture.snapshot);
    const anchorId='binary_sensor.synthetic_root_anchor',tag='synthetic_native_label';
    definition.memberships=definition.memberships.map(m=>({...m,basis:['direct']}));
    if(includeCamera){
      definition.memberships.push({member_id:MEMBER,entity_id:ENTITY,basis:['direct']});
      if(!missing)snapshot.records.push({snapshot_id:snapshot.snapshot_id,entity:{entity_id:ENTITY,state,
        attributes:{friendly_name:'fictional-unused-caption'},last_updated:'unused-update-token'},reported_at:GENERIC,source_id:'synthetic-source'});
    }
    const scope={zone_id:definition.zone_id,revision:definition.revision,snapshot_id:snapshot.snapshot_id};
    const selectedScope={anchor:anchorId,tag,...scope};
    const members=definition.memberships.map(m=>{
      const r=snapshot.records.find(row=>row.entity.entity_id===m.entity_id),stock={id:m.entity_id,name:'Fiktives Mitglied'};
      if(r){stock.state=r.entity.state;if(own(r.entity.attributes??{},'unit_of_measurement'))stock.unit=r.entity.attributes.unit_of_measurement;
        for(const key of ['numeric','brightnessPct'])if(own(r,key))stock[key]=r[key];}
      return stock;
    });
    const stock_zone={id:anchorId,tag,name:'Fiktive Zone',presence:'on',members};
    const stockInput={stock_projection:{status:'current',zones:[stock_zone],selected:{anchor:anchorId,tag}},
      scope:selectedScope,member_aliases:definition.memberships,module_ids:definition.module_ids,assignments:definition.assignments,
      native_observations:{scope:selectedScope,records:snapshot.records.map(record=>({member_id:definition.memberships.find(m=>m.entity_id===record.entity.entity_id).member_id,record}))}};
    const preparation=prepareStock(stockInput);assert.equal(preparation.status,'prepared');
    const d=anchor?{...preparation.definition,presence_anchor_alias:{member_id:ANCHOR_MEMBER,entity_id:anchorId}}:preparation.definition;
    const s=anchor?{...preparation.snapshot,presence_anchor_record:{snapshot_id:scope.snapshot_id,entity:{entity_id:anchorId,state:'off'},reported_at:'2030-01-01T12:00:00Z'}}:preparation.snapshot;
    const projection=host(d,s);
    const metadata=(member_id,entity_id,domain)=>({snapshot_id:scope.snapshot_id,member_id,entity_id,
      device_id:'fictional-device-identity',device_label:'Fiktives Gerät',domain,device_class:null,label:'Fiktives Mitglied',aliases:[],original_target:null});
    const rows=[metadata('light.reading','light.reading','light')];
    if(includeCamera)rows.push({...metadata(MEMBER,ENTITY,'camera'),...(preview===undefined?{}:{camera_preview:structuredClone(preview)})});
    const inventoryInput={scope,zone_projection:projection,membership_aliases:preparation.definition.memberships,entity_metadata:rows};
    const deviceInput={scope,stock_preparation:preparation,zone_projection:projection,entity_metadata:rows};
    return {scope,members,preparation,projection,inventoryInput,deviceInput};
  }
  function selectedDevices(ctx,which=prepareDevice){
    const document=doc(),calls=[];
    const result=which(document,ctx.deviceInput,{stockSnapshotText(member){
      assert.ok(ctx.members.includes(member));calls.push(member);return 'Original '+member.id+' '+String(member.state);
    }});
    return {document,calls,result};
  }
  function detachedInventory(ctx,input=ctx.inventoryInput){
    const result=inventory(input),document=doc(),calls=[];
    const element=visual(document,result,ctx.scope,{stockSnapshotText(report){
      calls.push(report);assert.strictEqual(report,ctx.projection.members.find(r=>r.id===report.id));return 'Meldung '+report.state;
    }});
    return {result,element,calls};
  }

  test('I1 actual V8 shared Stock/Host/DeviceContent no-option old exact card/report and source-time comparison, with no camera, missing report and separate anchor',()=>{
    for(const args of [{anchor:false},{anchor:true},{state:'unknown',anchor:true},{missing:true,anchor:true},{includeCamera:false,anchor:true}]){
      const ctx=context(args),old=oldInventory(ctx.inventoryInput),actual=inventory(ctx.inventoryInput);
      assert.equal(JSON.stringify(actual),JSON.stringify(old));assert.deepEqual(actual,old);
      const oldDevice=selectedDevices(ctx,prepareOldDevice),current=selectedDevices(ctx);
      assert.equal(oldDevice.result?.role,'devices');assert.equal(current.result?.role,'devices');
      assert.deepEqual(serial(legacyDeviceAppearance(current.result.content,oldDevice.result.content)),serial(oldDevice.result.content));
      assert.deepEqual(current.calls,oldDevice.calls);
      assert.equal(current.result.content.parentNode,null);
      assert.ok(walk(current.result.content).every(e=>e.getAttribute('data-member-id')!==ANCHOR_MEMBER));
      assert.equal(walk(current.result.content).filter(e=>e.className==='ps-device-inventory__camera-preview-kind').length,0);
    }
  });

  test('I2 exact same existing camera card through actual current Stock/Host→DeviceContent; explicit independent times, no extra member, no substitute State time or formatter',()=>{
    const cases=[
      {state:'idle',preview:known},
      {state:'off',preview:{...known,captured_at:'2030-01-02T10:00:00Z',reported_at:'2030-01-01T08:00:00Z'}},
      {state:'unknown',preview:{...known,captured_at:null}},
      {state:'unavailable',preview:unknown},
      {missing:true,preview:known},
    ];
    for(const entry of cases){
      const ctx=context({...entry,anchor:true}),before=JSON.stringify(ctx.deviceInput),p=entry.preview;
      assert.throws(()=>oldInventory(ctx.inventoryInput),TypeError);assert.equal(selectedDevices(ctx,prepareOldDevice).result,null);
      const direct=detachedInventory(ctx),camera=direct.result.rows.find(r=>r.member_id===MEMBER);
      assert.strictEqual(camera.membership,ctx.projection.memberships.find(m=>m.id===MEMBER));
      assert.strictEqual(camera.report,ctx.projection.members.find(m=>m.id===MEMBER)??null);
      assert.deepEqual(camera.native.camera_preview,p);
      assert.ok(Object.isFrozen(camera.native.camera_preview));assert.notStrictEqual(camera.native.camera_preview,ctx.inventoryInput.entity_metadata[1].camera_preview);
      if(camera.report)assert.equal(camera.report.reported_at,GENERIC);
      const routed=selectedDevices(ctx);assert.equal(routed.result?.role,'devices');assert.equal(routed.result.content.parentNode,null);
      const root=routed.result.content,row=cameraCard(root);
      assert.equal(walk(root).filter(e=>e.className==='ps-device-inventory__member-row').length,ctx.members.length);
      assert.equal(walk(root).filter(e=>e.getAttribute('data-member-id')===ANCHOR_MEMBER).length,0);
      assert.deepEqual(labels(row,'ps-device-inventory__camera-preview-kind'),[p.preview_kind==='still'?'Vorschauart: Standbild gemeldet':'Vorschauart: unbekannt']);
      assert.deepEqual(labels(row,'ps-device-inventory__camera-captured-at'),[p.captured_at===null?'Aufnahmezeit: unbekannt':'Aufnahmezeit: '+p.captured_at+' (gemeldet)']);
      assert.deepEqual(labels(row,'ps-device-inventory__camera-reported-at'),p.reported_at===null?[]:['Zeit der Vorschau-Meldung: '+p.reported_at+' (gemeldet)']);
      assert.deepEqual(labels(row,'ps-device-inventory__camera-fetched-at'),p.fetched_at===null?[]:['Abrufzeit laut Metadaten: '+p.fetched_at]);
      assert.match(labels(row,'ps-device-inventory__camera-preview-limit')[0],/kein Nachweis/);
      const expectedCalls=camera.report_status==='supplied'?1:0;
      assert.equal(routed.calls.filter(m=>m.id===ENTITY).length,expectedCalls);
      assert.ok(walk(root).every(e=>!['img','video','audio','iframe','button','a'].includes(e.tagName)));
      assert.equal(JSON.stringify(ctx.deviceInput),before);
    }
  });

  test('I3 candidate preview UTC calendar/fraction boundaries remain literal, malformed data never accepted; distinct times not ordered or inferred',()=>{
    const valid=['0001-01-01T00:00:00Z','2000-02-29T23:59:59Z','2024-02-29T00:00:00.1Z',
      '2030-12-31T23:59:59.000000001Z','9999-12-31T23:59:59.999999999Z'];
    const bad=['1900-02-29T01:00:00Z','2100-02-29T01:00:00Z','2023-02-29T00:00:00Z',
      '2024-02-30T00:00:00Z','2030-04-31T00:00:00Z','2030-00-01T00:00:00Z',
      '2030-01-00T00:00:00Z','2030-01-01T24:00:00Z','2030-01-01T00:60:00Z','2030-01-01T00:00:60Z',
      '2030-01-01T00:00:00.1234567890Z','2030-01-01T00:00:00.Z','2030-01-01T00:00:00z',
      '2030-01-01T00:00:00+00:00','2030-01-01T00:00:00','2030-01-01T00:00:00Z\n',
      ' 2030-01-01T00:00:00Z',123,undefined];
    for(const key of ['captured_at','reported_at','fetched_at']){
      for(const value of valid){
        const preview={...known,[key]:value},ctx=context({preview}),
          row=inventory(ctx.inventoryInput).rows.find(r=>r.member_id===MEMBER);
        assert.equal(row.native.camera_preview[key],value);
      }
      for(const value of bad){
        const preview={...known,[key]:value},ctx=context({preview});
        assert.throws(()=>inventory(ctx.inventoryInput),TypeError);
        const held=selectedDevices(ctx);assert.equal(held.result,null);assert.deepEqual(held.calls,[]);
      }
    }
    const ctx=context({preview:{...unknown,captured_at:CAPTURE}});
    assert.throws(()=>inventory(ctx.inventoryInput),TypeError);
    console.log('I3 literal UTC contrasts',valid.length*3,bad.length*3+1);
  });

  test('I4 foreign scope/snapshot/member/entity, wrong explicitly supplied domain, duplicate metadata and malformed preview stay pre-formatter neutral',()=>{
    const edits=[
      x=>{x[1].snapshot_id='foreign-snapshot';},x=>{x[1].member_id='foreign-member';},
      x=>{x[1].entity_id='camera.foreign_entity';},x=>{x[1].domain='light';},
      x=>{x[0]={...x[0],domain:'camera',camera_preview:known};},
      x=>{x.push(x[1]);},x=>{x[1].camera_preview={...known,unused:'extra'};},
      x=>{x[1].camera_preview={preview_kind:'still',captured_at:CAPTURE,reported_at:REPORT};},
      x=>{x[1].camera_preview=null;},x=>{x[1].camera_preview={...known,preview_kind:'video'};}
    ];
    for(const edit of edits){const ctx=context({preview:known});edit(ctx.inventoryInput.entity_metadata);
      assert.throws(()=>inventory(ctx.inventoryInput),TypeError);
      const held=selectedDevices(ctx);assert.equal(held.result,null);assert.deepEqual(held.calls,[]);}
    const ctx=context({preview:known}),changed={...ctx.scope,revision:String(ctx.scope.revision)},result=inventory(ctx.inventoryInput),document=doc(),calls=[];
    const neutral=visual(document,result,changed,{stockSnapshotText(r){calls.push(r);return r.state;}});
    assert.equal(neutral.getAttribute('data-inventory-status'),'unavailable');assert.deepEqual(calls,[]);
    const malformed=prepareDevice(doc(),{...ctx.deviceInput,scope:changed},{stockSnapshotText(){assert.fail('no formatter');}});
    assert.equal(malformed,null);
  });

  test('I5 mutated camera preview result rejected by existing visual before formatter or any card, ordinary metadata no inferred camera data',()=>{
    const ctx=context({preview:known}),p=inventory(ctx.inventoryInput);
    const edits=[n=>({...n,camera_preview:{...known,captured_at:'not-time'}}),
      n=>({...n,camera_preview:{...unknown,captured_at:CAPTURE}}),
      n=>({...n,camera_preview:{...known,reported_at:undefined}}),
      n=>({...n,camera_preview:undefined}),n=>({...n,domain:null})];
    for(const edit of edits){
      const altered={...p,rows:p.rows.map(r=>r.member_id===MEMBER?{...r,native:edit(r.native)}:r)};
      const calls=[],element=visual(doc(),altered,ctx.scope,{stockSnapshotText(r){calls.push(r);return r.state;}});
      assert.equal(element.getAttribute('data-inventory-status'),'unavailable');assert.deepEqual(calls,[]);
      assert.equal(walk(element).filter(e=>e.className==='ps-device-inventory__member-row').length,0);
    }
    const noPreview=context({missing:false,state:'idle'}),out=detachedInventory(noPreview),row=cameraCard(out.element);
    assert.equal(own(out.result.rows.find(r=>r.member_id===MEMBER).native,'camera_preview'),false);
    assert.deepEqual(labels(row,'ps-device-inventory__camera-captured-at'),[]);
  });
}
