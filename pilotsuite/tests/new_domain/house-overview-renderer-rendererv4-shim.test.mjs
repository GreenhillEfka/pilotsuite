import test from 'node:test';
import assert from 'node:assert/strict';

export function registerHouseOverviewTests({compose,app,render}){
  const A='zone-fictive-a',B='zone-fictive-b',SNAP='snapshot-overview',
    P='member-presence-report',M='member-presence-input',X='member-shared-lux',L='member-shared-light',
    T='member-other-reading',U='member-unknown-reading',RULE='automation.declared-example',REV='rule-r1';
  // Only the exact fixed style on its exact new ordinary ModuleDetail class.
  // The previous RuleFlow attribute policy remains unchanged; do not allow
  // arbitrary attributes, arbitrary styles, handlers, or innerHTML.
  const modulePresentationStyles=new Map([
    ["ps-module-detail","display:grid;gap:.65rem;min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box"],
    ["ps-module-detail__role","min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box"],
    ["ps-module-detail__reported-value","font-size:1.15rem;font-weight:700;overflow-wrap:anywhere"],
    ["ps-module-detail__disclosure","min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box;border:1px solid var(--divider-color,#8886);border-radius:.5rem;padding:.15rem .55rem"],
    ["ps-module-detail__disclosure-title","min-height:44px;box-sizing:border-box;padding:.6rem 0;cursor:pointer;font-weight:600;overflow-wrap:anywhere"],
    ["ps-module-detail__fields","display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.6rem;min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box"],
    ["ps-module-detail__area-reference","min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box"],
    ["ps-module-detail__module","display:grid;gap:.55rem;min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box"],
    ["ps-module-detail__role-grid","display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.6rem;min-width:0;max-width:100%;overflow-wrap:anywhere;box-sizing:border-box"]
  ]);
  class E{
    constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.className='';this.parentNode=null;
      this.children=[];this.attrs={};this.text='';}
    set textContent(v){assert.equal(typeof v,'string');for(const n of this.children)n.parentNode=null;this.children=[];this.text=v;}
    get textContent(){return this.text+this.children.map(n=>n.textContent).join('');}
    setAttribute(k,v){assert.equal(typeof v,'string');assert(k==='aria-label'||k.startsWith('data-')||((k==='style'||k==='aria-hidden')&&this.className.startsWith('ps-rule-flow'))||(k==='style'&&modulePresentationStyles.has(this.className)&&modulePresentationStyles.get(this.className)===v));this.attrs[k]=v;}
    getAttribute(k){return Object.hasOwn(this.attrs,k)?this.attrs[k]:null;}
    append(...items){for(const x of items){assert(x instanceof E);assert.equal(x.parentNode,null);x.parentNode=this;this.children.push(x);}}
    set innerHTML(_){throw Error('No markup');}
    addEventListener(){throw Error('No action');}
  }
  const doc=()=>({created:[],createElement(tag){assert(['section','article','div','h2','h3','h4','h5','h6','p','dl','dt','dd','ul','li','span','details','summary'].includes(tag));
    const n=new E(this,tag);this.created.push(n);return n;},querySelector(){throw Error('No lookup');}});
  const walk=n=>[n,...n.children.flatMap(walk)];
  const attr=(n,k,v)=>walk(n).filter(x=>x.attrs[k]===v);
  const cls=(n,s)=>walk(n).filter(x=>x.className.split(' ').includes('ps-house-overview__'+s));
  const one=rows=>{assert.equal(rows.length,1);return rows[0];};
  const field=(n,label)=>one(walk(n).filter(x=>x.tagName==='div'&&x.children.length===2&&x.children[0].tagName==='dt'&&x.children[0].textContent===label)).children[1].textContent;
  const card=(n,id)=>one(cls(n,'zone').filter(x=>x.attrs['data-zone-id']===id));
  const member=(n,id)=>one(attr(n,'data-member-id',id));
  const role=(n,module,which)=>one(attr(one(attr(n,'data-module-id',module)),'data-role',which));
  const raw=(zone_id=A,revision=7,options={})=>{
    const sc=module_id=>({zone_id,revision,snapshot_id:SNAP,module_id}),base={zone_id,revision};
    const m=(id,state,extra={})=>({id,snapshot_id:SNAP,state,...extra});
    const assign=(module_id,role,reference_id,member_ids,report_member_id)=>({...base,module_id,role,reference_id,member_ids,report_member_id});
    const memberships=[{id:P,basis:['direct']},{id:M,basis:['effective']},{id:X,basis:['direct','effective']},{id:L,basis:[]}];
    const members=[m(P,options.presence??'off'),m(M,'on'),m(X,'0.0',{numeric:0,unit:'lx',source_id:options.luxSource||'supplied-source'}),
      m(L,options.light??'on',{brightnessPct:options.light==='off'?0:20})];
    // Other admitted members exist only in the first zone. No role is inferred
    // from their name, and a typed unknown is not a numeric zero.
    if(zone_id===A){memberships.push({id:T,basis:['direct']},{id:U,basis:['direct']});
      members.push(m(T,'21.5',{numeric:21.5,unit:'°C'}),m(U,'unknown',{numeric:0,unit:'lx'}));}
    const zoneSnapshot={...base,snapshot_id:SNAP,memberships,
      members:members.filter(m=>!(options.missingPresence&&m.id===P)&&!(options.missingLux&&m.id===X)),
      modules:[{...base,module_id:'light'},{...base,module_id:'overview'}],
      assignments:[assign(null,'presence','ref-presence',[M],P),assign('light','light','ref-light',[L],L),
        assign('overview','light','ref-light',[L],L),assign('light','lux','ref-lux',[X],X)]};
    const scope=sc('light');
    const ruleInputs=options.graph?[{scope,rules:[{scope,rule_id:RULE,rule_revision:REV,label:'Graph descriptor',
      nodes:[{node_id:'entry',kind:'trigger',label:'Declared entry',member_id:P},
      {node_id:'target',kind:'action',label:'Declared target',member_id:L}],
      edges:[{edge_id:'edge',from_node_id:'entry',to_node_id:'target',label:null}]}],
      evidence:[{scope,rule_id:RULE,rule_revision:REV,target_kind:'edge',target_id:'edge',
        state:'active_evidenced',evidence_id:'RAW_TEST_EVIDENCE_MARKER',run_id:'RAW_TEST_RUN_MARKER',
        observed_at:'fictive-tick',reason:null}],coverage:null,proposals:[]}]:[];
    return {zoneSnapshot,ruleInputs};
  };
  function zone(id=A,rev=7,options={}){
    const d=doc(),calls=[],input=raw(id,rev,options);
    const v=compose(d,input,{stockSnapshotText(member){calls.push(member);return member.numeric===null?String(member.state):String(member.numeric)+' '+member.unit;}});
    return {view:v,doc:d,calls};
  }
  const scope=v=>({zone_id:v.view.projection.zone_id,revision:v.view.projection.revision,snapshot_id:SNAP});
  const scopeModule=v=>v.view.moduleViews.find(m=>m.scope.module_id==='light').scope;
  const base=(zones,extra={})=>({snapshot_id:SNAP,zoneViews:zones.map(v=>v.view),...extra});
  const scene={snapshot_id:SNAP,kind:'scene',native_id:'scene.declared-example',native_revision:null,
    label:null,aliases:['Literal scene alias'],reported_state:'on',last_activation_at:'fictive-last-activation',
    original_target:'opaque:existing-scene-target'};
  const automation={snapshot_id:SNAP,kind:'automation',native_id:RULE,native_revision:REV,
    label:'  Regel <b>Nord</b>  ',aliases:['Alias <i>literal</i>'],reported_state:'on',enabled:false,
    original_target:'opaque:existing-automation-target'};
  function inventory(v,withGraph=true){
    const s=scope(v);
    return {request_id:'inventory-'+s.zone_id,scope:s,
      records:[scene,automation,{...scene,native_id:'scene.not-associated',label:'RAW_TEST_UNASSOCIATED_MARKER'}],
      associations:[{scope:s,kind:'scene',native_id:scene.native_id},{scope:s,kind:'automation',native_id:RULE},
        {scope:s,kind:'scene',native_id:'scene.metadata-not-supplied'}],
      rule_links:withGraph?[{scope:scopeModule(v),native_id:RULE,native_revision:REV}]:[]};
  }
  function show(a,zones=[]){
    const before=zones.map(v=>({created:v.doc.created.length,calls:v.calls.length,text:v.view.element.textContent,element:v.view.element}));
    const d=doc(),calls=[];
    const fm=m=>{
      const expected=a.houseState.members.find(x=>x.id===m.id)?.report.value;
      assert.strictEqual(m,expected,'formatter receives only exact provided global member report');
      assert(!calls.includes(m),'global member formatted more than once');calls.push(m);
      return m.numeric===null?String(m.state):String(m.numeric)+' '+m.unit;
    };
    const r=render(d,a,{stockSnapshotText:fm});
    assert.equal(r.parentNode,null);assert.strictEqual(r.ownerDocument,d);
    for(let i=0;i<zones.length;i++){const v=zones[i],b=before[i];assert.equal(v.doc.created.length,b.created);
      assert.equal(v.calls.length,b.calls);assert.equal(v.view.element.textContent,b.text);
      assert.strictEqual(v.view.element,b.element);assert.equal(v.view.element.parentNode,null);}
    return {r,d,calls};
  }
  test('H1 actual AppV2 one global member per identity, count-only local/global memberships, reported presence and true zero',()=>{
    const a=zone(A,7),b=zone(B,'definition-b'),x=app(base([a,b])),{r,calls}=show(x,[a,b]);
    assert.equal(field(r,'Deklarierte Zonen'),'2');
    assert.equal(field(r,'Eindeutige Mitglieder'),'6');
    assert.equal(field(r,'In mehreren Zonen zugeordnete Mitglieder'),'4');
    const ca=card(r,A),cb=card(r,B);
    assert(one(walk(ca).filter(n=>n.tagName==='h3')).textContent==='Zone '+A);
    assert.equal(field(ca,'Deklarierte Mitglieder dieser Zone'),'6');
    assert.equal(field(cb,'Deklarierte Mitglieder dieser Zone'),'4');
    assert.equal(field(ca,'Davon in mehreren Zonen zugeordnet'),'4');
    assert.equal(field(cb,'Davon in mehreren Zonen zugeordnet'),'4');
    assert.equal(field(ca,'Anwesenheitsmeldung im Überblick'),'Keine Anwesenheit gemeldet (Aus)');
    assert.equal(field(cb,'Anwesenheitsmeldung im Überblick'),'Keine Anwesenheit gemeldet (Aus)');
    assert.equal(cls(r,'member').length,6);
    assert.equal(one(cls(member(r,X),'member-value')).textContent,'0 lx');
    assert.equal(one(cls(member(r,T),'member-value')).textContent,'21.5 °C');
    assert.equal(one(cls(member(r,U),'member-value')).textContent,'Unbekannt');
    assert(!calls.some(m=>m.id===U));assert.equal(calls.filter(m=>m.id===X).length,1);
    assert.equal(one(cls(role(ca,'light','lux'),'role-value')).textContent,'0 lx');
    assert.equal(one(cls(role(cb,'light','lux'),'role-value')).textContent,'0 lx');
    assert.equal(field(r,'Native Inventarangaben'),'Nicht bereitgestellt');
  });
  test('H2 local report absent while shared global zero/off exists; zone card cannot borrow, unknown and conflict remain explicit',()=>{
    const a=zone(A,7),b=zone(B,'definition-b',{missingPresence:true,missingLux:true,light:'off'});
    const {r,calls}=show(app(base([a,b])),[a,b]);const ca=card(r,A),cb=card(r,B);
    assert.equal(field(ca,'Anwesenheitsmeldung im Überblick'),'Keine Anwesenheit gemeldet (Aus)');
    assert.equal(field(cb,'Anwesenheitsmeldung im Überblick'),'Keine eindeutige Anwesenheitsmeldung');
    assert.equal(one(cls(member(r,X),'member-value')).textContent,'0 lx');
    assert.equal(role(cb,'light','lux').attrs['data-role-status'],'unavailable');
    assert.equal(cls(role(cb,'light','lux'),'role-value').length,0);
    assert.equal(member(r,L).attrs['data-report-status'],'conflicting_reports');
    assert.equal(cls(member(r,L),'member-value').length,0);assert(!calls.some(m=>m.id===L));
    assert.equal(one(cls(role(ca,'light','light'),'role-value')).textContent,'Widersprüchliche gemeinsame Meldungen');
    assert.equal(one(cls(role(cb,'light','light'),'role-value')).textContent,'Widersprüchliche gemeinsame Meldungen');
  });
  test('H3 same member conflicts in presence and typed reading stay neutral globally, local presence report separately labelled',()=>{
    const a=zone(A,7),b=zone(B,'definition-b',{presence:'on',luxSource:'different-supplied-source'});
    const {r,calls}=show(app(base([b,a])),[b,a]);
    for(const id of [A,B]){
      const c=card(r,id);assert.equal(field(c,'Anwesenheitsmeldung im Überblick'),'Keine eindeutige Anwesenheitsmeldung');
      assert.equal(field(c,'Gemeinsamer Meldebezug'),'Widersprüchliche Meldungen');
      assert.equal(one(cls(role(c,'light','lux'),'role-value')).textContent,'Widersprüchliche gemeinsame Meldungen');
    }
    assert.equal(field(card(r,A),'Lokal bereitgestellte Meldung (nicht eindeutig im Überblick)'),'Keine Anwesenheit gemeldet (Aus)');
    assert.equal(field(card(r,B),'Lokal bereitgestellte Meldung (nicht eindeutig im Überblick)'),'Anwesenheit gemeldet (Ein)');
    assert(!calls.some(m=>m.id===P||m.id===X));
  });
  test('H4 actual scene/automation inventory separate from native enabled/report and explicitly linked graph evidence',()=>{
    const a=zone(A,7,{graph:true}),b=zone(B,'definition-b');
    const ia=inventory(a,true),ib=inventory(b,false);
    const x=app(base([a,b],{nativeInventoryRequests:[ia,ib]})),{r}=show(x,[a,b]);
    const ca=card(r,A),cb=card(r,B);
    const auto=one(attr(ca,'data-native-id',RULE)),other=one(attr(cb,'data-native-id',RULE));
    assert.equal(one(cls(auto,'native-title')).textContent,automation.label);
    assert.equal(field(auto,'Gemeldeter Zustand'),'on');
    assert.equal(field(auto,'Aktivierungseinstellung (angegeben)'),'Deaktiviert');
    assert.equal(field(auto,'Originalbezug (angegeben)'),automation.original_target);
    const link=one(cls(auto,'graph-link'));
    assert.equal(field(link,'Regelkennung'),RULE);
    assert.equal(field(link,'Knoten (Teilbezüge)'),'0 aktuell belegt · 2 unbekannt');
    assert.equal(field(link,'Kanten (Teilbezüge)'),'1 aktuell belegt · 0 unbekannt');
    assert.equal(cls(other,'graph-link').length,0);
    assert(other.textContent.includes('Kein expliziter Regelgraphbezug bereitgestellt'));
    const sceneRow=one(attr(ca,'data-native-id',scene.native_id));
    assert.equal(one(cls(sceneRow,'native-title')).textContent,scene.native_id);
    assert.equal(field(sceneRow,'Gemeldeter Zustand'),'on');
    assert.equal(field(sceneRow,'Gemeldete letzte Szenenaktivierung'),scene.last_activation_at);
    assert(sceneRow.textContent.includes('kein aktueller Zustand oder Wirkungsbeleg'));
    assert(one(cls(ca,'unresolved')).textContent.includes('scene.metadata-not-supplied'));
    assert(!r.textContent.includes('RAW_TEST_UNASSOCIATED_MARKER'));
    assert(!r.textContent.includes('RAW_TEST_EVIDENCE_MARKER'));
    assert(!r.textContent.includes('RAW_TEST_RUN_MARKER'));
    assert(walk(r).every(n=>!['a','b','i','button','input','form','script'].includes(n.tagName)));
    assert(walk(r).every(n=>!Object.hasOwn(n.attrs,'href')&&!Object.hasOwn(n.attrs,'onclick')));
    assert.equal(field(r,'Native Inventarangaben'),'Für ausgewählte Zonen bereitgestellt');
  });
  test('H5 optional inventory omitted vs explicit empty vs supplied empty and unresolved counts, no false inventory claim',()=>{
    const a=zone(A,7);
    const omitted=show(app(base([a])),[a]).r;
    assert.equal(field(omitted,'Native Inventarangaben'),'Nicht bereitgestellt');
    assert(one(cls(card(omitted,A),'native-inventory')).textContent.includes('Keine native Inventarliste für diese Zone übergeben'));
    const empty=show(app(base([a],{nativeInventoryRequests:[]})),[a]).r;
    assert.equal(field(empty,'Native Inventarangaben'),'Ausdrücklich keine Inventaranfrage');
    const provided=show(app(base([a],{nativeInventoryRequests:[{request_id:'empty-zone-inventory',scope:scope(a),records:[],associations:[],rule_links:[]}]})),[a]).r;
    assert.equal(field(provided,'Native Inventarangaben'),'Für ausgewählte Zonen bereitgestellt');
    const inv=one(cls(card(provided,A),'native-inventory'));
    assert(inv.textContent.includes('Keine entsprechenden nativen Datensätze in der bereitgestellten Zuordnungsliste'));
    assert(!inv.textContent.includes('Keine native Inventarliste für diese Zone übergeben'));
  });
  test('H6 actual zero-zone App snapshot and exact context/duplicate declarations guard; no formatter or DOM on bad context',()=>{
    const x=app(base([])),empty=show(x);assert.deepEqual(empty.calls,[]);
    assert.equal(field(empty.r,'Deklarierte Zonen'),'0');
    assert.equal(field(empty.r,'Eindeutige Mitglieder'),'0');
    assert(empty.r.textContent.includes('Keine Zonen in der bereitgestellten Ansicht'));
    assert(empty.r.textContent.includes('Keine Mitgliedschaften bereitgestellt'));
    const a=zone(A,7),actual=app(base([a]));
    for(const wrong of [{...actual,schema:'pilotsuite.passive-app-view/1'},
      {...actual,houseState:{...actual.houseState,snapshot_id:'other'}},
      {...actual,houseState:{...actual.houseState,members:[...actual.houseState.members,actual.houseState.members[0]]}},
      {...actual,zoneViews:[]}]){
      const d=doc();let called=0;
      assert.throws(()=>render(d,wrong,{stockSnapshotText(){called++;return 'never';}}),TypeError);
      assert.equal(called,0);assert.equal(d.created.length,0);
    }
  });
  test('H7 exact same original app output remains untouched, no remount, and native null/unknown metadata honest',()=>{
    const a=zone(A,7);
    const r1={...automation,label:'Mixed literal',reported_state:'unavailable',enabled:null,original_target:null,native_revision:null};
    const r2={...scene,label:'',reported_state:null,last_activation_at:null,original_target:null};
    const x=app(base([a],{nativeInventoryRequests:[{request_id:'neutral-inventory',scope:scope(a),records:[r1,r2],
      associations:[{scope:scope(a),kind:'automation',native_id:RULE},{scope:scope(a),kind:'scene',native_id:scene.native_id}],
      rule_links:[]}]}));
    const before=JSON.stringify(x.houseState),nativeBefore=JSON.stringify(x.nativeInventories);
    const o1=show(x,[a]).r,o2=show(x,[a]).r;
    assert.notEqual(o1,o2);assert.equal(o1.textContent,o2.textContent);
    const au=one(attr(o1,'data-native-id',RULE)),sc=one(attr(o1,'data-native-id',scene.native_id));
    assert.equal(field(au,'Gemeldeter Zustand'),'Nicht verfügbar');
    assert.equal(field(au,'Aktivierungseinstellung (angegeben)'),'Nicht bereitgestellt');
    assert.equal(field(sc,'Gemeldeter Zustand'),'Nicht bereitgestellt');
    assert.equal(field(sc,'Gemeldete letzte Szenenaktivierung'),'Nicht bereitgestellt');
    assert(!au.textContent.includes('Originalbezug'));assert(!sc.textContent.includes('Originalbezug'));
    assert.equal(JSON.stringify(x.houseState),before);assert.equal(JSON.stringify(x.nativeInventories),nativeBefore);
    assert.strictEqual(x.zoneViews[0],a.view);assert.equal(a.view.element.parentNode,null);
  });
}
