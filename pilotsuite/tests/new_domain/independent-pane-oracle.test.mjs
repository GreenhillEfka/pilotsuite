import assert from 'node:assert/strict';
import test from 'node:test';
export function checkAssembly({assemble,preview,plan,factory}){
 const roster={zone:['hero','settings','subareas','exception','quick','media','activity','light','presence','climate','special','measurements'],settings:['hero','guide','light','presence','media','schedules','devices','announcements','scenes','shutdown','safety','apple','measurements','rules','manuals']};
 const scope=v=>({zone_id:v.projection.zone_id,revision:v.projection.revision,snapshot_id:v.projection.snapshot_id});
 const setup=(selected,native)=>{const app=factory({native}),view=app.zoneViews[selected],other=app.zoneViews[1-selected],doc=view.element.ownerDocument,s=scope(view);assert.ok(view.element!==other.element);return {app,view,other,doc,s}};
 const make=(doc,label)=>{const el=doc.createElement('section');el.textContent=label;return el};
 const row=(role,kind,s,content=null)=>({role,kind,scope:s,content});
 const snapshot=doc=>[doc.created.length,doc.appendCalls.length];
 const take=element=>({parent:element.parentNode,children:element.children.slice(),text:element.textContent});
 const same=(element,before)=>{assert.equal(element.parentNode,before.parent);assert.deepEqual(element.children,before.children);assert.equal(element.textContent,before.text)};
 const run=(c,surface,rows,s=c.s,doc=c.doc)=>assemble(doc,c.app,{surface,scope:s,declarations:rows},{plan});
 test('current actual AppV2: all 108 selected explicit slot placements on both surfaces/zones/native inventory states',()=>{
   let cases=0;
   for(const selected of [0,1])for(const native of [false,true])for(const [surface,slots] of Object.entries(roster))for(let index=0;index<slots.length;index++){
    const c=setup(selected,native),{app,view,other,doc,s}=c;
    assert.equal(app.nativeInventories.status,native?'provided':'not_provided');
    const old=make(doc,'old pane'),oldChild=make(doc,'old retained');old.append(oldChild);
    const oldState=take(old),otherState=take(other.element),selectedState=take(view.element),items=new Map();
    const rows=slots.map((role,i)=>{
      if(i===index){items.set(role,view.element);return row(role,'content',s,view.element)}
      const k=['content','link','unavailable'][(i+index)%3];
      if(k!=='content')return row(role,k,s);
      const content=make(doc,'Explicit content '+role);items.set(role,content);return row(role,k,s,content);
    });
    // Deliberately reverse input, and keep a foreign-scope unknown declaration.
    rows.reverse();rows.push(row('not-an-existing-slot','content',scope(other),other.element));
    const at=snapshot(doc),expectedPreview=preview(app,{surface,scope:s,declarations:rows},{plan}),expected=slots.filter(role=>items.has(role)).map(role=>items.get(role));
    const got=run(c,surface,rows);
    assert.equal(got.schema,'pilotsuite.passive-selected-zone-pane/1');
    assert.equal(got.preview.view,view);assert.deepEqual(got.preview.placements,expectedPreview.placements);
    assert.deepEqual(got.preview.placements.map(p=>p.id),slots);
    assert.equal(got.element.ownerDocument,doc);assert.equal(got.element.parentNode,null);
    assert.deepEqual(got.element.children,expected);assert.ok(expected.every(el=>el.parentNode===got.element));
    assert.deepEqual(snapshot(doc),[at[0]+1,at[1]+1]);
    assert.deepEqual(doc.appendCalls.at(-1),{parent:got.element,nodes:expected});
    assert.equal(got.element.getAttribute('data-zone-id'),s.zone_id);assert.equal(got.element.getAttribute('data-layout-surface'),surface);
    assert.deepEqual(view.element.children,selectedState.children);assert.equal(view.element.textContent,selectedState.text);
    same(other.element,otherState);same(old,oldState);assert.equal(oldChild.parentNode,old);
    assert.ok(Object.isFrozen(got)&&!Object.isFrozen(view.element));
    const after=snapshot(doc);assert.throws(()=>run(c,surface,rows),TypeError);assert.deepEqual(snapshot(doc),after);
    cases++;
   }
   assert.equal(cases,108);
 });
 test('exact unchanged native plan suppresses ambiguous known slots independent of declaration order, never adds automatic content (16)',()=>{
  let cases=0;
  for(const selected of [0,1])for(const surface of ['zone','settings'])for(const reverse of [false,true])for(const malformed of [false,true]){
   const c=setup(selected,true),{view,other,doc,s}=c;
   const content=make(doc,'Unconsumed explicit auxiliary'),extra=make(doc,'Unconsumed duplicate');
   const rows=[row('hero','content',s,view.element),row('light','content',s,content),
    malformed?{role:'light'}:row('light','content',s,extra),row('presence','unavailable',s)];
   if(reverse)rows.reverse();const before=snapshot(doc),state=take(other.element);
   const out=run(c,surface,rows);assert.deepEqual(out.preview.placements.map(p=>[p.id,p.kind]),[['hero','content'],['presence','unavailable']]);
   assert.deepEqual(out.element.children,[view.element]);assert.equal(content.parentNode,null);assert.equal(extra.parentNode,null);
   assert.deepEqual(snapshot(doc),[before[0]+1,before[1]+1]);same(other.element,state);cases++;
  }assert.equal(cases,16);
 });
 test('declared scope and DOM custody negative matrix both selected zones, exact pre-attachment state (28)',()=>{
  let cases=0;
  for(const selected of [0,1])for(const surface of ['zone','settings']){
   const c=setup(selected,false),{view,other,doc,s}=c;
   const extra=make(doc,'Aux'),old=make(doc,'Old'),attached=make(doc,'Attached');old.append(attached);
   // All previous content remains exactly as it was.
   const own=row('hero','content',s,view.element);
   const foreignDoc=other.element.ownerDocument,cross=make(foreignDoc,'Cross');
   const before=snapshot(doc),otherBefore=snapshot(foreignDoc),vState=take(view.element),oState=take(other.element),oldState=take(old);
   const typed={...s,revision:typeof s.revision==='number'?String(s.revision):0};
   const casesHere=[
    ()=>run(c,surface,[own,row('presence','content',s,other.element)]),
    ()=>run(c,surface,[own,row('light','content',s,cross)]),
    ()=>run(c,surface,[own,row('media','content',s,attached)]),
    ()=>run(c,surface,[own,row('light','content',s,extra),row('media','content',s,extra)]),
    ()=>run(c,surface,[own,row('light','content',typed,extra)]),
    ()=>run(c,surface,[row('hero','content',s,view.element),row('hero','unavailable',s)]),
    ()=>run(c,surface,[own],{...s,snapshot_id:'old'})
   ];
   for(const f of casesHere){assert.throws(f,TypeError);assert.deepEqual(snapshot(doc),before);assert.deepEqual(snapshot(foreignDoc),otherBefore);same(view.element,vState);same(other.element,oState);same(old,oldState);assert.equal(extra.parentNode,null);assert.equal(cross.parentNode,null);cases++}
  }assert.equal(cases,28);
 });
}
