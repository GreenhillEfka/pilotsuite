/**
 * Targeted ordinary display-label checks. Actual admitted synthetic App and
 * Brain scene use previously qualified pure projectors. No candidate caller,
 * network, host or real GPU/browser. Existing inert GL protocol fixture only.
 */
export function registerOwnerZoneLabelQualificationTests({test,assert,brain,oldBrain,house,oldHouse,mesh,bridge,compose,app,projectZone,makeGL}){
  class Element {
    constructor(tag,doc){this.tagName=tag.toUpperCase();this.ownerDocument=doc;this.children=[];
      this.parentNode=null;this.className='';this.attrs=new Map();this.listeners=new Map();this.ownText='';
      this.nodeType=1;this.width=640;this.height=420;this.disabled=false;}
    set textContent(v){this.ownText=String(v);for(const n of this.children)n.parentNode=null;this.children=[];}
    get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
    get childNodes(){return this.children;}
    append(...nodes){for(const n of nodes){assert.equal(n.parentNode,null);n.parentNode=this;this.children.push(n);}}
    setAttribute(k,v){this.attrs.set(k,String(v));}
    getAttribute(k){return this.attrs.get(k)??null;}
    addEventListener(k,f){const list=this.listeners.get(k)??new Set();list.add(f);this.listeners.set(k,list);}
    removeEventListener(k,f){this.listeners.get(k)?.delete(f);}
    fire(k,event={}){if(k==='click'&&this.disabled)return;for(const f of [...(this.listeners.get(k)??[])])f(event);}
    focus(){this.ownerDocument.activeElement=this;}
    getContext(kind,options){this.ownerDocument.contextCalls.push({kind,options});return this.ownerDocument.gl;}
    getBoundingClientRect(){return {left:0,top:0,width:640,height:420};}
  }
  function documentFixture(withGL=false){
    return {gl:withGL?makeGL(assert):null,contextCalls:[],activeElement:null,
      defaultView:{devicePixelRatio:1,matchMedia:()=>({matches:true})},
      createElement(tag){return new Element(tag,this);}};
  }
  const flatten=el=>[el,...el.children.flatMap(flatten)];
  const byClass=(el,cls)=>flatten(el).filter(n=>n.className===cls);
  const tree=el=>({tag:el.tagName,cls:el.className,text:el.ownText,attrs:[...el.attrs],children:el.children.map(tree)});
  const SNAP='fictional-label-only',A='zone-fictive-a',B='zone-fictive-b';
  const scope=(zone_id,revision)=>({zone_id,revision,snapshot_id:SNAP});
  const scopes=[scope(A,7),scope(B,'7')];
  const stockSnapshotText=r=>r.state;
  const zoneViews=scopes.map(s=>{
    const proj=projectZone({...s,memberships:[{id:'sensor.shared-fixture',basis:['direct']}],
      members:[{id:'sensor.shared-fixture',snapshot_id:SNAP,state:'unknown'}],
      modules:[{zone_id:s.zone_id,revision:s.revision,module_id:'fictive-module'}],assignments:[]});
    return compose(documentFixture(),proj,{}, {stockSnapshotText});
  });
  const appView=app({snapshot_id:SNAP,zoneViews});
  const layout={snapshot_id:SNAP,zones:scopes.map((s,i)=>({scope:s,geometry:mesh.slots[i].geometry}))};
  const scene=bridge(appView,layout);
  const headings=h=>byClass(h,'ps-house-overview__zone').map(z=>({id:z.getAttribute('data-zone-id'),
    text:z.children.find(n=>n.tagName==='H3')?.textContent}));
  const membershipTexts=h=>byClass(h,'ps-house-overview__memberships').flatMap(n=>n.children.map(c=>c.textContent));
  const buttons=b=>byClass(b.element,'ps-brain-3d__button').filter(n=>n.getAttribute('data-shape-id'));
  const checkFallback=(options,expectedA=A,expectedB=B)=>{
    const h=house(documentFixture(),appView,{stockSnapshotText,...options});
    assert.deepEqual(headings(h),[{id:A,text:'Zone '+expectedA},{id:B,text:'Zone '+expectedB}]);
    const memberships=membershipTexts(h);
    assert.ok(memberships.some(t=>t.startsWith(expectedA+' · ')));assert.ok(memberships.some(t=>t.startsWith(expectedB+' · ')));
    const d=documentFixture(true),b=brain(d,scene,{selectedScope:scopes[0],reducedMotion:true,...options});
    assert.equal(b.status,'rendered');assert.deepEqual(buttons(b).map(n=>n.textContent),[expectedA,expectedB]);
    assert.ok(b.element.textContent.includes('Aktuelle Auswahl: '+expectedA+'.'));
    b.dispose();
  };
  test('Owner label formatter is resolved once per admitted zone before GL, literal names never replace zone identity',()=>{
    const hd=documentFixture(),houseCalls=new Map();
    const names=id=>{
      const n=(houseCalls.get(id)??0)+1;houseCalls.set(id,n);
      return id===A?'Leseraum '+n:'Anderer Raum '+n;
    };
    const h=house(hd,appView,{stockSnapshotText,formatZone:names});
    assert.deepEqual([...houseCalls],[[A,1],[B,1]]);
    assert.deepEqual(headings(h),[{id:A,text:'Zone Leseraum 1'},{id:B,text:'Zone Anderer Raum 1'}]);
    assert.ok(membershipTexts(h).some(t=>t.startsWith('Leseraum 1 · ')));
    assert.ok(membershipTexts(h).some(t=>t.startsWith('Anderer Raum 1 · ')));
    const bd=documentFixture(true),brainCalls=new Map(),intents=[];
    const b=brain(bd,scene,{selectedScope:scopes[0],reducedMotion:true,onIntent:i=>intents.push(i),
      formatZone:id=>{
        assert.equal(bd.contextCalls.length,0);
        const n=(brainCalls.get(id)??0)+1;brainCalls.set(id,n);
        return id===A?'Leseraum '+n:'Anderer Raum '+n;
      }});
    assert.equal(b.status,'rendered');assert.deepEqual([...brainCalls],[[A,1],[B,1]]);
    assert.deepEqual(buttons(b).map(n=>n.textContent),['Leseraum 1','Anderer Raum 1']);
    const second=buttons(b)[1];second.fire('click');
    assert.equal(intents.length,1);assert.strictEqual(intents[0].scope,scene.zones[1].scope);
    assert.equal(intents[0].shape_id,mesh.slots[1].shape_id);
    assert.ok(b.element.textContent.includes('Aktuelle Auswahl: Leseraum 1. Räumliche Inspektion: Anderer Raum 1.'));
    const back=byClass(b.element,'ps-brain-3d__controls')[0].children[0];back.fire('click');
    assert.equal(intents.length,1);assert.deepEqual([...brainCalls],[[A,1],[B,1]]);b.dispose();
    // Prior exact owner source demonstrates repeated callbacks for one zone.
    const calls=new Map();oldHouse(documentFixture(),appView,{stockSnapshotText,formatZone:id=>{
      calls.set(id,(calls.get(id)??0)+1);return id;
    }});
    assert.ok([...calls.values()].every(n=>n>1));
  });
  test('Owner display-label optional invalid or throwing values always fall back to the exact admitted ID',()=>{
    const invalid=[null,17,()=>undefined,()=>'',()=> ' \t ',()=>false,()=>Symbol('x'),()=>({toString(){throw Error('not text');}})];
    for(const formatZone of invalid)checkFallback({formatZone});
    checkFallback({formatZone:id=>{if(id===B)throw Error('fictive label');return '  Literal A  ';}},'  Literal A  ',B);
    // Own accessors are not explicit formatter values and must not run.
    let getters=0;const houseOpts={stockSnapshotText},brainOpts={selectedScope:scopes[0],reducedMotion:true};
    for(const o of [houseOpts,brainOpts])Object.defineProperty(o,'formatZone',{get(){getters++;throw Error('getter');},enumerable:true});
    const h=house(documentFixture(),appView,houseOpts);
    assert.deepEqual(headings(h),[{id:A,text:'Zone '+A},{id:B,text:'Zone '+B}]);
    const b=brain(documentFixture(true),scene,brainOpts);
    assert.equal(b.status,'rendered');assert.deepEqual(buttons(b).map(n=>n.textContent),[A,B]);b.dispose();
    assert.equal(getters,0);
    // Prior exact owner Brain throws only after it has allocated its GL mock.
    const d=documentFixture(true);
    assert.throws(()=>oldBrain(d,scene,{reducedMotion:true,formatZone:()=>{throw Error('fictive formatter failure');}}),/fictive formatter failure/);
    assert.equal(d.contextCalls.length,1);assert.ok(d.gl.buffers.size>0);assert.equal(d.gl.deleted.length,0);
  });
  test('Omitted label formatter preserves exact owner default tree and inert GL data, no additional controls',()=>{
    const h=house(documentFixture(),appView,{stockSnapshotText});
    const oldH=oldHouse(documentFixture(),appView,{stockSnapshotText});
    assert.deepEqual(tree(h),tree(oldH));
    const d=documentFixture(true),o=documentFixture(true);
    const b=brain(d,scene,{selectedScope:scopes[0],reducedMotion:true});
    const prior=oldBrain(o,scene,{selectedScope:scopes[0],reducedMotion:true});
    assert.equal(b.status,'rendered');assert.equal(prior.status,'rendered');
    assert.deepEqual(tree(b.element),tree(prior.element));assert.deepEqual(d.gl.draws,o.gl.draws);
    b.dispose();prior.dispose();
    // A selected actual zone with missing geometry is still only a label on
    // the current selection caption, not an additional selectable shape.
    const partial=bridge(appView,{snapshot_id:SNAP,zones:[layout.zones[0]]});
    const calls=[],q=brain(documentFixture(true),partial,{selectedScope:scopes[1],reducedMotion:true,formatZone:id=>{calls.push(id);return 'Name '+id;}});
    assert.deepEqual(calls,[A,B]);assert.equal(buttons(q).length,1);
    assert.ok(q.element.textContent.includes('Aktuelle Auswahl: Name '+B+'.'));q.dispose();
  });
}
