import test from 'node:test';
import assert from 'node:assert/strict';

/* Actual current composed App, exact passive geometry design facts and
 * ordinarily supplied synthetic layout. No new native membership or actions. */
export function registerSemanticDesignClaimTests({scene,oldScene,provided,makeLayout,geometryFor,projectW02,compose,app,inertDocument}){
  const prefix='ps-brain-13-v1:', A=provided.zoneViews[0].projection.zone_id,B=provided.zoneViews[1].projection.zone_id;
  const aID=prefix+'L-front-upper',bID=prefix+'R-front-upper',cID=prefix+'C-crown';
  const geometryA=geometryFor(aID),geometryB=geometryFor(bID),geometryC=geometryFor(cID);
  const scopeC={zone_id:'zone-fictional-crown',revision:-0,snapshot_id:provided.snapshot_id};
  const W02=projectW02({...scopeC,memberships:[],members:[],modules:[],assignments:[]});
  const third=compose(inertDocument(),W02,{}, {stockSnapshotText(){throw Error('No report exists');}});
  const three=app({snapshot_id:provided.snapshot_id,zoneViews:[...provided.zoneViews,third]});
  const zone=(s,id)=>s.zones.find(z=>z.scope.zone_id===id);
  function fresh(){
    const layout=makeLayout();
    layout.zones[0].geometry=geometryA;layout.zones[1].geometry=geometryB;
    layout.zones.push({scope:{...scopeC},geometry:geometryC});
    return layout;
  }
  function neutral(z){assert.equal(z.geometry_status,'invalid_geometry');assert.equal(z.geometry,null)}
  function verifyOther(sceneResult,layout){
    assert.strictEqual(sceneResult.members,three.houseState.members);
    for(const z of sceneResult.zones){
      const source=three.zoneViews.find(v=>v.projection.zone_id===z.scope.zone_id);
      const declared=layout.zones.find(l=>l.scope.zone_id===z.scope.zone_id);
      assert.strictEqual(z.zone,three.houseState.zones.find(x=>x.zone_id===z.scope.zone_id));
      for(const module of z.modules){
        const m=source.moduleViews.find(x=>x.scope.module_id===module.scope.module_id);
        assert.strictEqual(module.scope,m.scope);assert.strictEqual(module.ruleProjection,m.ruleProjection);
      }
      for(const p of z.placements){
        assert.strictEqual(p.position,declared?.placements?.find(x=>x.member_id===p.member_id)?.position??null);
        assert.strictEqual(p.originalRoute,declared?.originalRoutes?.find(x=>x.member_id===p.member_id)?.descriptor??null);
      }
    }
  }

  test('new semantic duplicate visual slot claims all neutral irrespective of raw malformed geometry or order; unrelated valid third slot and original projections retained',()=>{
    let n=0;
    for(const make of [
      ()=>geometryA,()=>structuredClone(geometryA),
      ()=>({shape_id:aID}),
      ()=>({...structuredClone(geometryA),center:[0,0]}),
      ()=>({...structuredClone(geometryA),bounds:null}),
      ()=>({...structuredClone(geometryA),unexpected:'not valid geometry'})
    ])for(const reverse of [false,true])for(const swap of [false,true]){
      const layout=fresh();
      const modified=make();
      layout.zones[0].geometry=swap?modified:geometryA;
      layout.zones[1].geometry=swap?geometryA:modified;
      if(reverse)layout.zones.reverse();
      const before=JSON.stringify(layout),result=scene(three,layout);
      neutral(zone(result,A));neutral(zone(result,B));
      assert.strictEqual(zone(result,scopeC.zone_id).geometry,geometryC);
      assert.equal(zone(result,scopeC.zone_id).geometry_status,'supplied');
      verifyOther(result,layout);assert.equal(JSON.stringify(layout),before);n++;
    }
    assert.equal(n,24);
    console.log('actual three-zone semantic duplicate/raw-invalid crossed cases',n);
  });

  test('unique new design, unrelated malformed data, missing and legacy shared generic metadata preserve prior exact dispositions/references',()=>{
    let n=0;
    const valid=fresh(),old=oldScene(three,valid),now=scene(three,valid);
    assert.deepEqual(now,old);
    assert.strictEqual(zone(now,A).geometry,geometryA);assert.strictEqual(zone(now,B).geometry,geometryB);
    assert.strictEqual(zone(now,scopeC.zone_id).geometry,geometryC);verifyOther(now,valid);
    for(const bad of [
      null,undefined,{}, {shape_id:' '},{shape_id:aID+' '},{shape_id:bID,center:[0,0]},
      {shape_id:'legacy-id',center:[0,0]},
      {shape_id:prefix,center:[0,0]},
    ]){
      const layout=fresh();if(bad===undefined)delete layout.zones[1].geometry;else layout.zones[1].geometry=bad;
      const before=oldScene(three,layout),result=scene(three,layout);
      assert.deepEqual(result,before);
      assert.strictEqual(zone(result,A).geometry,geometryA);
      assert.strictEqual(zone(result,scopeC.zone_id).geometry,geometryC);
      verifyOther(result,layout);n++;
    }
    const l=makeLayout();l.zones[1].geometry=l.zones[0].geometry;
    const prior=oldScene(provided,l),changed=scene(provided,l);
    assert.deepEqual(changed,prior);
    assert.strictEqual(zone(changed,A).geometry,l.zones[0].geometry);
    assert.strictEqual(zone(changed,B).geometry,l.zones[0].geometry);
    // Geometry-like inherited/accessor claims are not own supplied data. The
    // malformed remainder is neutral and must not suppress the actual slot.
    const explicit=fresh(),malformed={center:[0,0],bounds:null};
    Object.defineProperty(malformed,'shape_id',{enumerable:true,get(){return aID}});
    explicit.zones[1].geometry=malformed;
    const result=scene(three,explicit);assert.strictEqual(zone(result,A).geometry,geometryA);
    neutral(zone(result,B));assert.strictEqual(zone(result,scopeC.zone_id).geometry,geometryC);
    console.log('actual unchanged distinct/missing/malformed/legacy variants',n+3);
  });

  test('original foreign/duplicate scope rejection and typed revision equality remain unchanged; invalid scope cannot produce a competing shape result',()=>{
    assert.ok(Object.is(W02.revision,-0));
    const valid=fresh();valid.zones[2].scope.revision=0;
    assert.deepEqual(scene(three,valid),oldScene(three,valid));
    assert.strictEqual(zone(scene(three,valid),scopeC.zone_id).geometry,geometryC);
    for(const alter of [
      l=>l.zones[0].scope.zone_id='foreign-scene-zone',
      l=>l.zones[0].scope.revision=String(l.zones[0].scope.revision),
      l=>l.zones[0].scope.snapshot_id='foreign-snapshot',
      l=>l.zones[2].scope.revision='0',
      l=>l.zones.push({...l.zones[0]}),
      l=>l.snapshot_id='foreign-snapshot'
    ]){
      const invalid=fresh();invalid.zones[0].geometry=geometryB;alter(invalid);
      assert.throws(()=>oldScene(three,invalid),TypeError);assert.throws(()=>scene(three,invalid),TypeError);
      assert.strictEqual(zone(scene(three,fresh()),B).geometry,geometryB);
    }
    console.log('6 original foreign/mixed scope denials; admitted numeric signed zero unchanged; numeric/string revision mismatch rejects');
  });
}
