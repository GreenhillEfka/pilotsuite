import test from 'node:test';
import assert from 'node:assert/strict';

export function registerSelectedZonePaneAssemblyTests({assemble,preview,plan,factory}){
  const scopeOf=view=>({zone_id:view.projection.zone_id,revision:view.projection.revision,snapshot_id:view.projection.snapshot_id});
  const declaration=(role,kind,scope,content=null)=>({role,kind,scope,content});
  const exactDOM=view=>({parent:view.element.parentNode,text:view.element.textContent,children:view.element.children.slice()});
  const unchanged=(view,state)=>{
    assert.strictEqual(view.element.parentNode,state.parent);
    assert.equal(view.element.textContent,state.text);
    assert.deepEqual(view.element.children,state.children);
  };
  const makeCtx=(native=true)=>{const app=factory({native}),[a,b]=app.zoneViews;
    assert.equal(app.schema,'pilotsuite.passive-app-view/2');
    assert.equal(app.nativeInventories.status,native?'provided':'not_provided');
    return {app,a,b,sa:scopeOf(a),sb:scopeOf(b),doc:a.element.ownerDocument};};
  const marker=(doc,label)=>{const e=doc.createElement('section');e.textContent=label;return e;};
  const call=(ctx,rows,surface='zone',scope=ctx.sa,document=ctx.doc)=>assemble(document,ctx.app,{surface,scope,declarations:rows},{plan});
  const counter=doc=>({created:doc.created.length,appendCalls:doc.appendCalls.length});
  const unchangedCounters=(doc,before)=>assert.deepEqual(counter(doc),before);
  const oldPane=doc=>{const pane=doc.createElement('section'),existing=marker(doc,'Vorhandene Ansicht');
    pane.append(existing);return {pane,existing};};
  const oldUnchanged=({pane,existing})=>{
    assert.strictEqual(pane.parentNode,null);assert.deepEqual(pane.children,[existing]);
    assert.strictEqual(existing.parentNode,pane);assert.equal(existing.textContent,'Vorhandene Ansicht');
  };
  const beforeComposition=(ctx)=>[exactDOM(ctx.a),exactDOM(ctx.b)];

  test('A1 actual AppV2 zone: one detached root, existing selected element and explicit content once in unchanged native slot order',()=>{
    const ctx=makeCtx(),{doc,sa,a,b}=ctx,old=oldPane(doc);
    const media=marker(doc,'Fiktiver vorhandener Medienabschnitt'),measures=marker(doc,'Fiktiver vorhandener Messwertabschnitt');
    const aBefore=exactDOM(a),bBefore=exactDOM(b),counts=counter(doc);
    const rows=[declaration('measurements','content',sa,measures),declaration('presence','unavailable',sa),
      declaration('media','content',sa,media),declaration('settings','content',sa,a.element),declaration('activity','link',sa)];
    const originalPlacement=preview(ctx.app,{surface:'zone',scope:sa,declarations:rows},{plan});
    const result=call(ctx,rows);
    assert.equal(result.schema,'pilotsuite.passive-selected-zone-pane/1');
    assert.strictEqual(result.preview.view,a);
    assert.deepEqual(result.preview.placements,originalPlacement.placements);
    assert.deepEqual(result.preview.placements.map(p=>p.id),['settings','media','activity','presence','measurements']);
    assert.strictEqual(result.element.ownerDocument,doc);assert.strictEqual(result.element.parentNode,null);
    assert.equal(result.element.nodeType,1);assert.equal(result.element.getAttribute('data-zone-id'),sa.zone_id);
    assert.equal(result.element.getAttribute('data-layout-surface'),'zone');
    assert.deepEqual(result.element.children,[a.element,media,measures]);
    assert.deepEqual(result.element.children.map(e=>e.parentNode),[result.element,result.element,result.element]);
    assert.deepEqual(doc.appendCalls.at(-1),{parent:result.element,nodes:[a.element,media,measures]});
    assert.equal(doc.created.length,counts.created+1);assert.equal(doc.appendCalls.length,counts.appendCalls+1);
    assert.equal(a.element.textContent,aBefore.text);assert.deepEqual(a.element.children,aBefore.children);
    assert.equal(media.textContent,'Fiktiver vorhandener Medienabschnitt');assert.equal(measures.textContent,'Fiktiver vorhandener Messwertabschnitt');
    assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.preview)&&!Object.isFrozen(a.element));
    oldUnchanged(old);unchanged(b,bBefore);
  });

  test('A2 actual AppV2 second zone/settings (native inventory omitted): exact typed scope, explicit availability and full content order',()=>{
    const ctx=makeCtx(false),{a,b,sb}=ctx,doc=b.element.ownerDocument,old=oldPane(doc);
    const guide=marker(doc,'Fiktiver Hinweis'),rules=marker(doc,'Fiktiver Regelabschnitt'),aBefore=exactDOM(a),bBefore=exactDOM(b);
    const rows=[declaration('rules','content',sb,rules),declaration('manuals','unavailable',sb),
      declaration('devices','link',sb),declaration('hero','content',sb,b.element),declaration('guide','content',sb,guide)];
    const input={surface:'settings',scope:sb,declarations:rows};
    let calls=0;
    const exactPlan=(surface,actualRows)=>{calls++;assert.equal(surface,'settings');assert.strictEqual(rows,actualRows);return plan(surface,actualRows);};
    const counts=counter(doc),result=assemble(doc,ctx.app,input,{plan:exactPlan});
    assert.equal(calls,1);assert.strictEqual(result.preview.view,b);
    assert.deepEqual(result.preview.scope,sb);
    assert.deepEqual(result.preview.placements.map(p=>[p.id,p.kind]),[['hero','content'],['guide','content'],['devices','link'],['rules','content'],['manuals','unavailable']]);
    assert.deepEqual(result.element.children,[b.element,guide,rules]);
    assert.equal(result.element.children.length,3);assert.equal(doc.created.length,counts.created+1);
    assert.equal(doc.appendCalls.length,counts.appendCalls+1);assert.equal(b.element.textContent,bBefore.text);
    assert.deepEqual(b.element.children,bBefore.children);unchanged(a,aBefore);oldUnchanged(old);
  });

  test('A3 omitted/unknown/duplicate prior claims are never made into sections, no slot or availability fallback',()=>{
    const ctx=makeCtx(),{a,b,sa,sb,doc}=ctx,extra=marker(doc,'Optionaler Abschnitt'),counts=counter(doc),beforeB=exactDOM(b);
    const rows=[declaration('hero','content',sa,a.element),declaration('media','content',sa,extra),
      {role:'media'},declaration('invalid-slot','content',sb,b.element),
      declaration('light','unavailable',sa),declaration('light','link',sa),declaration('presence','unavailable',sa)];
    const result=call(ctx,rows);
    assert.deepEqual(result.preview.placements.map(p=>[p.id,p.kind]),[['hero','content'],['presence','unavailable']]);
    assert.deepEqual(result.element.children,[a.element]);assert.strictEqual(extra.parentNode,null);
    assert.equal(doc.created.length,counts.created+1);assert.equal(doc.appendCalls.length,counts.appendCalls+1);
    unchanged(b,beforeB);
  });

  test('A4 missing, duplicated or suppressed selected element fails before any detached allocation or attachment',()=>{
    const ctx=makeCtx(),{a,b,sa,doc}=ctx,extra=marker(doc,'Optionaler Abschnitt'),old=oldPane(doc),before=beforeComposition(ctx),counts=counter(doc);
    const cases=[
      [],[declaration('media','content',sa,extra)],[declaration('hero','link',sa)],
      [declaration('hero','unavailable',sa)],
      [declaration('hero','content',sa,a.element),declaration('hero','link',sa)],
      [declaration('hero','content',sa,a.element),declaration('media','content',sa,a.element)],
      [declaration('not-a-slot','content',sa,a.element)],
    ];
    for(const rows of cases)assert.throws(()=>call(ctx,rows),TypeError);
    unchangedCounters(doc,counts);unchanged(a,before[0]);unchanged(b,before[1]);
    assert.equal(extra.parentNode,null);oldUnchanged(old);console.log('A4 rejected',cases.length);
  });

  test('A5 reject cross-document/non-element/attached/duplicate and foreign actual elements before any append or DOM creation',()=>{
    const ctx=makeCtx(),{a,b,sa,sb,doc}=ctx,old=oldPane(doc),valid=marker(doc,'Optional'),foreignDoc=b.element.ownerDocument;
    const external=marker(foreignDoc,'Andere Dokumentinstanz');
    const owned=doc.createElement('section'),attached=marker(doc,'Schon eingehängt');owned.append(attached);
    const forged={parentNode:null,ownerDocument:doc,nodeType:3};
    const before=beforeComposition(ctx),counts=counter(doc),foreignCounts=counter(foreignDoc);
    const selected=declaration('hero','content',sa,a.element);
    const cases=[
      [selected,declaration('media','content',sa,b.element)],
      [selected,declaration('media','content',sa,external)],
      [selected,declaration('media','content',sa,{parentNode:null})],
      [selected,declaration('media','content',sa,forged)],
      [selected,declaration('media','content',sa,attached)],
      [selected,declaration('media','content',sa,valid),declaration('activity','content',sa,valid)],
      [selected,declaration('media','content',sb,valid)],
      [selected,declaration('media','link',sa,valid)]
    ];
    for(const rows of cases)assert.throws(()=>call(ctx,rows),TypeError);
    assert.throws(()=>call(ctx,[selected],'zone',sa,foreignDoc),TypeError);
    unchangedCounters(doc,counts);unchangedCounters(foreignDoc,foreignCounts);
    unchanged(a,before[0]);unchanged(b,before[1]);oldUnchanged(old);
    assert.equal(valid.parentNode,null);assert.equal(external.parentNode,null);
    assert.strictEqual(attached.parentNode,owned);assert.deepEqual(owned.children,[attached]);
    console.log('A5 rejected',cases.length+1);
  });

  test('A6 wrong selected snapshot/revision/surface and repeated already assembled content fail without second allocation/replacement',()=>{
    const ctx=makeCtx(),{a,b,sa,doc}=ctx,old=oldPane(doc),before=beforeComposition(ctx),counts=counter(doc);
    const rows=[declaration('hero','content',sa,a.element)];
    const wrongTyped={...sa,revision:typeof sa.revision==='number'?String(sa.revision):0};
    for(const scope of [wrongTyped,{...sa,snapshot_id:'wrong-fixture-snapshot'},{...sa,zone_id:'not-declared'}])
      assert.throws(()=>call(ctx,rows,'zone',scope),TypeError);
    assert.throws(()=>call(ctx,rows,'overview'),TypeError);
    assert.throws(()=>assemble(null,ctx.app,{surface:'zone',scope:sa,declarations:rows},{plan}),TypeError);
    unchangedCounters(doc,counts);unchanged(a,before[0]);unchanged(b,before[1]);oldUnchanged(old);
    const result=call(ctx,rows),after=counter(doc);
    assert.deepEqual(result.element.children,[a.element]);
    assert.throws(()=>call(ctx,rows),TypeError);unchangedCounters(doc,after);
    assert.deepEqual(result.element.children,[a.element]);assert.strictEqual(a.element.parentNode,result.element);
    assert.strictEqual(result.element.parentNode,null);unchanged(b,before[1]);oldUnchanged(old);
    console.log('A6 rejected',6);
  });

  test('A7 malformed injected creation cannot masquerade as fresh detached root, does not move previously detached content',()=>{
    const ctx=makeCtx(),{a,b,sa,doc}=ctx,old=oldPane(doc),counts=counter(doc),before=beforeComposition(ctx);
    const originalCreate=doc.createElement;
    const rows=[declaration('hero','content',sa,a.element)];
    try{
      doc.createElement=()=>a.element; // not fresh; would be its own content
      assert.throws(()=>call(ctx,rows),TypeError);
      doc.createElement=()=>old.existing; // already attached old pane child
      assert.throws(()=>call(ctx,rows),TypeError);
    }finally{doc.createElement=originalCreate;}
    unchangedCounters(doc,counts);
    unchanged(a,before[0]);unchanged(b,before[1]);oldUnchanged(old);
    console.log('A7 rejected',2);
  });

  test('A8 stale rendered identity inside the current selected view refuses attachment before creating or moving elements',()=>{
    const fields=['data-zone-id','data-revision','data-revision-type','data-snapshot-id'];
    for(const field of fields){
      const ctx=makeCtx(false),{a,b,sa,doc}=ctx,old=oldPane(doc);
      const marker={'data-zone-id':sa.zone_id,'data-revision':String(sa.revision),
        'data-revision-type':typeof sa.revision,'data-snapshot-id':sa.snapshot_id};
      assert.equal(a.element.getAttribute(field),marker[field]);
      const stale=field==='data-revision-type'?(marker[field]==='number'?'string':'number'):
        field==='data-revision'?String(Number(marker[field])+1):marker[field]+'-stale-fixture';
      assert.notEqual(stale,marker[field]);
      a.element.setAttribute(field,stale);
      const before=beforeComposition(ctx),counts=counter(doc);
      try{
        assert.throws(()=>call(ctx,[declaration('hero','content',sa,a.element)]),
          /Selected rendered zone context does not match the declared scope/);
        unchangedCounters(doc,counts);unchanged(a,before[0]);unchanged(b,before[1]);oldUnchanged(old);
        assert.equal(a.element.getAttribute(field),stale);
      }finally{a.element.setAttribute(field,marker[field]);}
      assert.equal(a.element.getAttribute(field),marker[field]);
    }
  });
}
