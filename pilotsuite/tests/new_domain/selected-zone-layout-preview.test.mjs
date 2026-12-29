import test from 'node:test';
import assert from 'node:assert/strict';
export function registerSelectedZoneLayoutTests({preview,plan,appView}){
  assert.equal(appView.schema,'pilotsuite.passive-app-view/2');
  assert.equal(appView.nativeInventories.status,'provided');
  const [a,b]=appView.zoneViews;
  const scopeOf=v=>({zone_id:v.projection.zone_id,revision:v.projection.revision,snapshot_id:v.projection.snapshot_id});
  const sa=scopeOf(a),sb=scopeOf(b);
  const declaration=(role,kind,scope=sa,content=null)=>({role,kind,scope,content});
  const show=(surface,declarations,scope=sa)=>preview(appView,{surface,scope,declarations},{plan});
  const onlyPlan=result=>result.placements.map(({id,kind,collapsed})=>({id,kind,collapsed}));
  const stateBefore=v=>({parent:v.element.parentNode,text:v.element.textContent,children:v.element.children.slice()});
  function unchanged(v,before){
    assert.strictEqual(v.element.parentNode,before.parent);
    assert.equal(v.element.textContent,before.text);
    assert.deepEqual(v.element.children,before.children);
  }
  test('actual App selected detached view once, exact existing zone order independent of caller declaration order and selected scope',()=>{
    const beforeA=stateBefore(a),beforeB=stateBefore(b);
    const declarations=[
      declaration('measurements','unavailable'),
      declaration('presence','unavailable'),
      declaration('settings','content',sa,a.element),
      declaration('media','link'),
      declaration('not-an-existing-slot','content',sb,b.element)
    ];
    // These are fictional explicit placement declarations, not an actual
    // product assignment or proof of media availability/link target.
    const expected=['settings','media','presence','measurements'];
    for(const rows of [declarations,declarations.slice().reverse(),[...declarations.slice(2),...declarations.slice(0,2)]]){
      const out=show('zone',rows);
      assert.strictEqual(out.view,a);
      assert.deepEqual(out.scope,sa);
      assert.deepEqual(out.placements.map(p=>p.id),expected);
      assert.deepEqual(onlyPlan(out),plan('zone',rows));
      assert.strictEqual(out.placements.find(p=>p.id==='settings').content,a.element);
      assert.equal(out.placements.filter(p=>p.content===a.element).length,1);
      assert.ok(out.placements.every(p=>p.kind==='content'||p.content===null));
      assert.ok(out.placements.every(p=>p.collapsed===false));
      assert.ok(Object.isFrozen(out)&&Object.isFrozen(out.placements));
    }
    const selectedB=show('zone',[declaration('settings','content',sb,b.element)],sb);
    assert.strictEqual(selectedB.view,b);
    assert.strictEqual(selectedB.placements[0].content,b.element);
    unchanged(a,beforeA);unchanged(b,beforeB);
  });
  test('actual settings slots retain exact original order, duplicate/unknown claims suppressed before content binding',()=>{
    const rows=[
      declaration('rules','unavailable'),
      declaration('devices','link'),
      declaration('hero','content',sa,a.element),
      declaration('light','unavailable'),
      {role:'light'}, // an incomplete claim still makes the role ambiguous
      declaration('presence','unavailable'),
      declaration('presence','link'),
      declaration('made-up-slot','content',sb,b.element),
      declaration('manuals','unavailable'),
      declaration('media','not-a-kind'),
      null
    ];
    const before=stateBefore(a);
    for(const ds of [rows,rows.slice().reverse()]){
      const out=show('settings',ds);
      assert.deepEqual(out.placements.map(s=>s.id),['hero','devices','rules','manuals']);
      assert.deepEqual(onlyPlan(out),plan('settings',ds));
      assert.strictEqual(out.placements[0].content,a.element);
      assert.ok(!out.placements.some(p=>['light','presence','media','made-up-slot'].includes(p.id)));
    }
    assert.equal(show('settings',[]).placements.length,0);
    assert.equal(show('zone',[{role:'light',kind:'wrong'}]).placements.length,0);
    unchanged(a,before);
  });
  test('foreign selected view, cross-slot duplicate content, non-content content and missing current scope reject without moving the real DOM',()=>{
    const beforeA=stateBefore(a),beforeB=stateBefore(b);
    const wrongTypedRevision={...sa,revision:typeof sa.revision==='number'?String(sa.revision):0};
    const cases=[
      ()=>show('zone',[declaration('light','content',sa,a.element),declaration('settings','content',sa,a.element)]),
      ()=>show('settings',[declaration('devices','content',sa,b.element)]),
      ()=>show('zone',[declaration('settings','content',sb,a.element)]),
      ()=>show('zone',[declaration('settings','content',sa,null)]),
      ()=>show('zone',[declaration('settings','link',sa,a.element)]),
      ()=>show('zone',[declaration('settings','unavailable',sa,a.element)]),
      ()=>show('zone',[{role:'settings',kind:'content',content:a.element}]),
      ()=>show('zone',[],wrongTypedRevision),
      ()=>show('zone',[],{...sa,snapshot_id:'old-fixture-snapshot'}),
      ()=>show('zone',[],{...sa,zone_id:'unknown-fixture-zone'}),
      ()=>show('other-surface',[]),
      ()=>preview({...appView,zoneViews:[a,a,b]},{surface:'zone',scope:sa,declarations:[]},{plan})
    ];
    for(const call of cases)assert.throws(call,TypeError);
    unchanged(a,beforeA);unchanged(b,beforeB);
    console.log('actual selected-placement consistency negatives',cases.length);
  });
  test('additional opaque already detached fixture element supplied explicitly; one placement reference, no rendering or pane mutation',()=>{
    // Test-only detached ordinary content marker; not an actual device/House
    // renderer or product-availability assertion.
    const extra={parentNode:null,tagName:'section',textContent:'Fiktiver vorhandener Abschnitt'};
    const before=stateBefore(a);
    const rows=[declaration('hero','content',sa,a.element),
      declaration('devices','content',sa,extra),declaration('rules','unavailable')];
    const out=show('settings',rows);
    assert.deepEqual(onlyPlan(out),plan('settings',rows));
    assert.deepEqual(out.placements.map(p=>p.id),['hero','devices','rules']);
    assert.strictEqual(out.placements[0].content,a.element);
    assert.strictEqual(out.placements[1].content,extra);
    assert.equal(extra.parentNode,null);assert.ok(!Object.isFrozen(extra));
    assert.throws(()=>show('settings',[...rows,declaration('scenes','content',sa,extra)]),TypeError);
    unchanged(a,before);
  });
}
