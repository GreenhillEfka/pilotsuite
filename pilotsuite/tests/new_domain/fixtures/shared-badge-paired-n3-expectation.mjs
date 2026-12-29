import assert from 'node:assert/strict';

/* Test-only forward oracle for the two explicit paired N3 fixtures.
 * It never filters a current device row or node. The exact declared member
 * IDs must be present in both actual original projections and in the single
 * House membership relation. The legacy tree is extended by the specified
 * literal new badge, retaining every original field and child. */
export function expectedPairedSharedBadgeTree(legacy,appView,ids){
  assert.ok(Array.isArray(ids)&&ids.length===2&&new Set(ids).size===2);
  assert.equal(appView.zoneViews.length,2);
  const [selected,other]=appView.zoneViews.map(v=>v.projection);
  const snapshot=appView.snapshot_id;
  assert.equal(selected.snapshot_id,snapshot);assert.equal(other.snapshot_id,snapshot);
  assert.notEqual(selected.zone_id,other.zone_id);
  const house=appView.houseState;
  assert.equal(house.snapshot_id,snapshot);
  const shared=selected.memberships.filter(m=>other.memberships.some(n=>n.id===m.id)).map(m=>m.id);
  assert.deepEqual(new Set(shared),new Set(ids));
  for(const id of ids){
    const owned=house.members.filter(m=>m.id===id);assert.equal(owned.length,1);
    const m=owned[0];assert.equal(m.snapshot_id,snapshot);assert.equal(m.memberships.length,2);
    for(const z of [selected,other]){
      const matches=m.memberships.filter(link=>link.zone_id===z.zone_id);assert.equal(matches.length,1);
      const link=matches[0],local=z.memberships.filter(r=>r.id===id);assert.equal(local.length,1);
      assert.strictEqual(link.revision,z.revision);assert.deepEqual(link.basis,local[0].basis);
      assert.equal(link.report_supplied,z.members.some(r=>r.id===id));
    }
  }
  const done=new Set(),attr=(node,key)=>node[3].find(([k])=>k===key)?.[1];
  function visit(node){
    const [tag,klass,text,attributes,children]=node;
    assert.notEqual(klass,'ps-device-inventory__shared-zones','legacy has no new badge');
    let nextChildren=children.map(visit);
    const mid=attr(node,'data-member-id');
    if(klass==='ps-device-inventory__member-row'&&ids.includes(mid)){
      assert.ok(!done.has(mid));done.add(mid);
      const summaries=nextChildren.filter(n=>n[1]==='ps-device-inventory__member-summary');
      assert.equal(summaries.length,1);
      const summary=summaries[0],parts=summary[4];
      const status=parts.filter(n=>n[1]==='ps-device-inventory__report-status');
      assert.equal(status.length,1);assert.equal(status[0][0].toLowerCase(),'p');
      const badge=[status[0][0],'ps-device-inventory__shared-zones',
        'In mehreren Zonen genutzt · 2 ausdrücklich zugeordnete Zonen in dieser Ansicht; kein Nachweis aktueller Nutzung.',
        [['style','font-size:.86rem;margin:.05rem 0;overflow-wrap:anywhere'],['data-zone-membership-count','2']],[]];
      nextChildren=nextChildren.map(n=>n===summary?[...summary.slice(0,4),[...parts,badge]]:n);
    }
    return [tag,klass,text,attributes,nextChildren];
  }
  const expected=visit(legacy);assert.deepEqual(done,new Set(ids));return expected;
}
