import test from 'node:test';
import assert from 'node:assert/strict';

export function registerIndependentSelectedZoneLayout({preview,plan,provided,omitted}){
  assert.equal(provided.schema,'pilotsuite.passive-app-view/2');
  assert.equal(provided.nativeInventories.status,'provided');
  assert.equal(omitted.nativeInventories.status,'not_provided');
  const [a,b]=provided.zoneViews;
  assert.ok(a!==b&&a.element!==b.element);
  const scopeOf=v=>({zone_id:v.projection.zone_id,revision:v.projection.revision,snapshot_id:v.projection.snapshot_id});
  const sa=scopeOf(a),sb=scopeOf(b);
  const d=(role,kind,scope=sa,content=null)=>({role,kind,scope,content});
  const shape=out=>out.placements.map(({id,kind,collapsed})=>({id,kind,collapsed}));
  const order={
    zone:['hero','settings','subareas','exception','quick','media','activity','light','presence','climate','special','measurements'],
    settings:['hero','guide','light','presence','media','schedules','devices','announcements','scenes','shutdown','safety','apple','measurements','rules','manuals']
  };
  const make=(surface,selected,scope)=>order[surface].map((role,i)=>d(role,i===0?'content':i%2?'link':'unavailable',scope,i===0?selected.element:null)).reverse();
  const viewState=v=>({parent:v.element.parentNode,text:v.element.textContent,children:v.element.children.slice()});
  const unchanged=(v,state)=>{
    assert.equal(v.element.parentNode,state.parent);
    assert.equal(v.element.textContent,state.text);
    assert.deepEqual(v.element.children,state.children);
  };
  function invoke(app,surface,scope,declarations,{track=true}={}){
    let calls=0;
    const wrapped=(actualSurface,actualDeclarations)=>{
      calls++;
      assert.equal(actualSurface,surface);
      assert.strictEqual(actualDeclarations,declarations);
      return plan(actualSurface,actualDeclarations);
    };
    const out=preview(app,{surface,scope,declarations},{plan:track?wrapped:plan});
    if(track)assert.equal(calls,1);
    return out;
  }

  test('I1 full existing zone/settings roster, exact native order and explicit kinds independent of reversed caller order',()=>{
    for(const app of [provided,omitted]){
      for(const chosen of app.zoneViews){
        const scope=scopeOf(chosen);
        for(const surface of Object.keys(order)){
          const before=app.zoneViews.map(viewState),rows=make(surface,chosen,scope);
          const initial=rows.map(r=>({...r}));
          const result=invoke(app,surface,scope,rows);
          assert.equal(result.schema,'pilotsuite.passive-selected-zone-layout/1');
          assert.strictEqual(result.view,chosen);
          assert.deepEqual(result.scope,scope);
          assert.notStrictEqual(result.scope,scope);
          assert.deepEqual(result.placements.map(p=>p.id),order[surface]);
          assert.deepEqual(shape(result),plan(surface,rows));
          assert.ok(result.placements.every(p=>p.collapsed===false));
          assert.equal(result.placements.filter(p=>p.content===chosen.element).length,1);
          assert.strictEqual(result.placements[0].content,chosen.element);
          assert.ok(result.placements.slice(1).every(p=>p.content===null));
          assert.deepEqual(rows,initial);
          assert.ok(!Object.isFrozen(rows)&&!Object.isFrozen(scope));
          assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.scope)&&Object.isFrozen(result.placements)&&result.placements.every(Object.isFrozen));
          app.zoneViews.forEach((v,i)=>unchanged(v,before[i]));
        }
      }
    }
    console.log('I1 actual complete rosters',8,order.zone.length,order.settings.length);
  });

  test('I2 exact unchanged planner suppresses malformed/foreign duplicate claims without prefiltering',()=>{
    const before=[viewState(a),viewState(b)];
    const rows=[d('hero','content',sa,a.element),d('settings','unavailable'),{role:'settings'},
      d('media','link'),d('media','content',sb,b.element),d('light','unavailable'),d('presence','link'),
      d('measurements','not-a-kind'),d('invalid','content',sb,b.element),null];
    for(const ds of [rows,rows.slice().reverse()]){
      const out=invoke(provided,'zone',sa,ds);
      assert.deepEqual(shape(out),plan('zone',ds));
      assert.deepEqual(out.placements.map(p=>p.id),['hero','light','presence']);
      assert.deepEqual(out.placements.map(p=>p.kind),['content','unavailable','link']);
      assert.strictEqual(out.placements[0].content,a.element);
    }
    unchanged(a,before[0]);unchanged(b,before[1]);
  });

  test('I3 no automatic slot, availability or content inferred solely from actual module/native inventory',()=>{
    for(const app of [provided,omitted]){
      const chosen=app.zoneViews[0],scope=scopeOf(chosen),before=viewState(chosen);
      const empty=invoke(app,'zone',scope,[]);
      assert.strictEqual(empty.view,chosen);
      assert.deepEqual(empty.placements,[]);
      const providedKinds=[d('activity','unavailable',scope),d('media','link',scope)];
      const result=invoke(app,'zone',scope,providedKinds);
      assert.deepEqual(result.placements.map(p=>[p.id,p.kind,p.content]),[['media','link',null],['activity','unavailable',null]]);
      const allFields=result.placements.flatMap(Object.keys);
      assert.ok(!allFields.some(k=>['target','href','action','state','enabled'].includes(k)));
      unchanged(chosen,before);
    }
  });

  test('I4 one selected detached element, explicitly supplied opaque additional detached content, no split or DOM changes',()=>{
    // Existing App factory shim intentionally has no ownerDocument. Additional
    // explicit content is an inert opaque fixture, not a second actual view.
    const extra={parentNode:null,tagName:'section',textContent:'Fiktiver separater vorhandener Abschnitt'};
    const before=[viewState(a),viewState(b)],extraText=extra.textContent;
    const rows=[d('devices','content',sa,extra),d('hero','content',sa,a.element),d('rules','link')];
    const result=invoke(provided,'settings',sa,rows);
    assert.deepEqual(result.placements.map(p=>p.id),['hero','devices','rules']);
    assert.strictEqual(result.placements[0].content,a.element);
    assert.strictEqual(result.placements[1].content,extra);
    assert.notStrictEqual(result.placements[0].content,extra);
    assert.equal(extra.parentNode,null);
    assert.equal(extra.textContent,extraText);
    assert.ok(!Object.isFrozen(extra)&&!Object.isFrozen(a.element));
    unchanged(a,before[0]);unchanged(b,before[1]);
  });

  test('I5 reject invalid selected app scope before native planning; exact typed revision, duplicate/foreign and unavailable prior element',()=>{
    const before=[viewState(a),viewState(b)];
    let planCalls=0;
    const traced=(...args)=>{planCalls++;return plan(...args);};
    const mismatch={...sa,revision:typeof sa.revision==='number'?String(sa.revision):0};
    const cases=[
      [provided,{...sa,snapshot_id:'other-synthetic-snapshot'}],
      [provided,{...sa,zone_id:'unlisted-zone'}],
      [provided,mismatch],
      [{...provided,schema:'pilotsuite.passive-app-view/1'},sa],
      [{...provided,zoneViews:[a,a,b]},sa],
      [{...provided,zoneViews:[b]},sa],
      [{...provided,zoneViews:[{...a,element:{parentNode:{fixture:true}}},b]},sa],
      [{...provided,zoneViews:[{...a,element:null},b]},sa],
      [provided,{...sa,extra:'undeclared'}],
    ];
    for(const [app,scope] of cases){
      assert.throws(()=>preview(app,{surface:'zone',scope,declarations:[]},{plan:traced}),TypeError);
    }
    assert.equal(planCalls,0);
    unchanged(a,before[0]);unchanged(b,before[1]);
    console.log('I5 rejected pre-plan',cases.length);
  });

  test('I6 reject recognized slots with mismatched declarations or attached/duplicate/foreign content; no mutation',()=>{
    const before=[viewState(a),viewState(b)];
    const detached={parentNode:null,tagName:'section'};
    const holder={parentNode:null,children:[]};
    const attached={parentNode:holder,tagName:'section'};
    holder.children.push(attached);
    const wrongTyped={...sa,revision:typeof sa.revision==='number'?String(sa.revision):0};
    const cases=[
      [d('settings','content',sa,a.element),d('activity','content',sa,a.element)],
      [d('hero','content',sa,detached),d('light','content',sa,detached)],
      [d('hero','content',sa,b.element)],
      [d('hero','content',sb,a.element)],
      [d('hero','content',wrongTyped,a.element)],
      [d('hero','content',{...sa,snapshot_id:'old'},a.element)],
      [d('hero','content',sa,attached)],
      [d('hero','content',sa,undefined)],
      [d('hero','content',sa,null)],
      [d('hero','link',sa,a.element)],
      [d('hero','unavailable',sa,detached)],
      [{...d('hero','content',sa,a.element),extra:1}],
      [{role:'hero',kind:'content',scope:sa}],
    ];
    for(const declarations of cases)assert.throws(()=>preview(provided,{surface:'zone',scope:sa,declarations},{plan}),TypeError);
    assert.strictEqual(attached.parentNode,holder);
    assert.deepEqual(holder.children,[attached]);
    assert.equal(detached.parentNode,null);
    unchanged(a,before[0]);unchanged(b,before[1]);
    console.log('I6 rejected planned-slot rows',cases.length);
  });
}
