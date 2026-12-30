import test from "node:test";
import assert from "node:assert/strict";

/** Detached injected DOM fixture. This is not a browser or an actual router. */
class Element {
  constructor(document,tagName){
    this.ownerDocument=document;this.tagName=tagName;this.nodeType=1;this.parentNode=null;
    this.className="";this.children=[];this.attributes=new Map();this.ownText="";this.replacements=[];
  }
  set textContent(value){assert.equal(typeof value,"string");for(const child of this.children)child.parentNode=null;this.children=[];this.ownText=value;}
  get textContent(){return this.ownText+this.children.map(node=>node.textContent).join("");}
  setAttribute(name,value){assert.equal(typeof value,"string");this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  append(...nodes){
    for(const node of nodes){
      assert.ok(node instanceof Element&&node.ownerDocument===this.ownerDocument);
      assert.equal(node.parentNode,null);assert.notEqual(node,this);
      node.parentNode=this;this.children.push(node);
    }
  }
  replaceChildren(...nodes){
    assert.equal(nodes.length,1);
    for(const node of nodes){assert.ok(node instanceof Element&&node.ownerDocument===this.ownerDocument);assert.equal(node.parentNode,null);}
    this.replacements.push([...nodes]);
    for(const node of this.children)node.parentNode=null;
    this.children=[];this.ownText="";
    this.append(...nodes);
  }
  focus(){this.ownerDocument.focusCalls++;throw new Error("Lifecycle must not focus elements");}
}
function fixtureDocument(){
  const document={created:[],focusCalls:0,activeElement:null,
    createElement(tag){const node=new Element(document,tag);this.created.push(node);return node;},
  };
  return document;
}
function fixturePane(document){
  const host=document.createElement("div"),left=document.createElement("section"),
    pane=document.createElement("section"),right=document.createElement("section"),previous=document.createElement("p");
  left.textContent="Fiktiver Nachbar";right.textContent="Fiktiver anderer Nachbar";
  previous.textContent="Unveränderte vorherige Ansicht";
  pane.append(previous);host.append(left,pane,right);document.activeElement=left;
  return {document,host,left,pane,right,previous};
}
function walk(node){return [node,...node.children.flatMap(walk)];}
function assertSiblings(f){assert.deepEqual(f.host.children,[f.left,f.pane,f.right]);assert.equal(f.host.replacements.length,0);assert.equal(f.left.replacements.length,0);assert.equal(f.right.replacements.length,0);}
function freeze(x){if(x&&typeof x==="object"&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x);}return x;}
const viewId="zone-module-detail";
function selection(input,module_id="lighting",view_id=viewId){
  return {view_id,zone_id:input.definition.zone_id,revision:input.definition.revision,
    snapshot_id:input.snapshot.snapshot_id,module_id};
}
const scopeOf=({view_id,...scope})=>scope;
const ruleId="fictive-previous-rule",ruleRevision=5;
function companions(context,w08){
  const scope=scopeOf(context);
  return {
    ruleInputs:[{scope:{...scope},rules:[{scope:{...scope},rule_id:ruleId,rule_revision:ruleRevision,
      label:"Fiktive bestehende Regel",nodes:[{node_id:"node-fictive",kind:"condition",label:"Fiktive Bedingung",member_id:null}],edges:[]}],
      evidence:[],coverage:null,proposals:[]}],
    parameterInputs:[{scope:{...scope},module_role:"light",bindings:[{scope:{...scope},binding_kind:"rule",
      rule_id:ruleId,rule_revision:ruleRevision,label:"Fiktiver deklarierter Parameter",
      parameters:[{parameter_id:"delay",label:"Nachlauf",kind:"duration",required:true,unit:"s",value:0}]}]}],
    learningProjections:[{scope:{...scope},expectedProposalId:w08.proposalId,result:w08.full}]
  };
}
function fresh(initial,{snapshot_id="snapshot-1",zone_id=initial.definition.zone_id,revision=initial.definition.revision,lux=18}={}){
  const next=structuredClone(initial);
  next.definition.zone_id=zone_id;next.definition.revision=revision;
  next.snapshot.snapshot_id=snapshot_id;
  for(const record of next.snapshot.records){
    record.snapshot_id=snapshot_id;
    if(record.entity.entity_id==="sensor.reading_lux"){
      record.entity.state=String(lux);record.numeric=lux;
    }
  }
  return next;
}
const choose=(controller,generation,context)=>controller.select({generation,context});
const send=(controller,generation,context,input)=>controller.deliver({generation,context,input});
function prepare(create){
  const f=fixturePane(fixtureDocument()),calls=[];
  let formatterHook=null;
  const controller=create(f.pane,{view_id:viewId,stockSnapshotText(member){
    calls.push(member);
    if(formatterHook)formatterHook(member);
    return member.numeric===null?"Meldung "+member.state:String(member.numeric)+(member.unit?" "+member.unit:"");
  }});
  return {...f,controller,calls,onFormat(hook){formatterHook=hook;}};
}
function snapshotPane(f){
  return {child:f.pane.children[0],replacements:f.pane.replacements.length,created:f.document.created.length,
    calls:f.calls.length,focus:f.document.activeElement,focusCalls:f.document.focusCalls};
}
function preserved(f,before,{detachedAllowed=false}={}){
  assert.equal(f.pane.children.length,1);assert.equal(f.pane.children[0],before.child);
  assert.equal(before.child.parentNode,f.pane);assert.equal(f.pane.replacements.length,before.replacements);
  assert.equal(f.document.activeElement,before.focus);assert.equal(f.document.focusCalls,before.focusCalls);
  if(!detachedAllowed){assert.equal(f.document.created.length,before.created);assert.equal(f.calls.length,before.calls);}
  assertSiblings(f);
}
function mounted(f,answer,context){
  assert.equal(answer.status,"mounted");assert.ok(Object.isFrozen(answer));
  const result=answer.result;
  assert.equal(result.element.parentNode,f.pane);assert.equal(result.element.ownerDocument,f.document);
  assert.equal(f.pane.children[0],result.element);assert.equal(result.projection.zone_id,context.zone_id);
  assert.equal(result.projection.revision,context.revision);assert.equal(result.projection.snapshot_id,context.snapshot_id);
  assert.ok(result.moduleViews.some(row=>row.scope.module_id===context.module_id));
  assert.equal(f.document.focusCalls,0);assertSiblings(f);return result;
}
function originalMount(f,host,w08){
  const context=selection(host);
  choose(f.controller,1,context);
  const input={...host,...companions(context,w08)};
  const result=mounted(f,send(f.controller,1,context,input),context);
  return {context,input,result};
}

export function registerZoneModuleViewLifecycleTests({createZoneModuleViewLifecycle:create,
  hostFixture,w08Fixture}) {
  const host=freeze(hostFixture),w08=freeze(w08Fixture);

  test("actual initial shared pane mount, prior pane untouched at selection, W08 and canonical report identities",()=>{
    const f=prepare(create),context=selection(host),input=freeze({...host,...companions(context,w08)});
    const start=snapshotPane(f),before=JSON.stringify(input);
    assert.deepEqual(choose(f.controller,0,context),{status:"selected",generation:0});preserved(f,start);
    const result=mounted(f,send(f.controller,0,context,input),context);
    assert.deepEqual(result.projection,w08.zone);
    assert.equal(result.moduleViews.find(row=>row.scope.module_id==="lighting").learningResult,w08.full);
    assert.equal(result.moduleViews.find(row=>row.scope.module_id==="lighting").ruleProjection,result.ruleProjections[0]);
    assert.ok(f.calls.every(member=>result.projection.members.includes(member)));
    assert.equal(walk(result.element).filter(node=>node.getAttribute("data-role")==="presence").length,1);
    assert.ok(result.element.textContent.includes("0 lx"));
    assert.equal(f.previous.parentNode,null);
    assert.equal(f.pane.replacements.length,1);assert.equal(JSON.stringify(input),before);
  });

  test("duplicate delivery and unchanged explicit selection never remount or refocus",()=>{
    const f=prepare(create),{context,input,result}=originalMount(f,host,w08);
    f.document.activeElement=result.element;
    const before=snapshotPane(f);
    assert.equal(choose(f.controller,1,context).status,"unchanged");
    assert.equal(send(f.controller,1,context,input).status,"ignored-duplicate");
    // A duplicate need not re-interpret a changed or malformed payload.
    assert.equal(send(f.controller,1,context,null).status,"ignored-duplicate");
    preserved(f,before);
  });

  test("same active selection fresh explicitly issued generation and opaque earlier-looking snapshot",()=>{
    const f=prepare(create),{context,input,result}=originalMount(f,host,w08);
    const next=freeze(fresh(host,{snapshot_id:"snapshot-1",lux:18})),nextContext=selection(next);
    const nextInput=freeze({...next,...companions(nextContext,w08)});
    assert.equal(context.module_id,nextContext.module_id);
    assert.equal(context.view_id,nextContext.view_id);
    assert.equal(context.zone_id,nextContext.zone_id);
    assert.equal(context.revision,nextContext.revision);
    assert.ok(nextContext.snapshot_id.localeCompare(context.snapshot_id)<0,"opaque token appears earlier; not an ordering rule");
    const before=snapshotPane(f);
    assert.equal(send(f.controller,2,nextContext,nextInput).status,"ignored-stale","future delivery cannot select");
    assert.equal(choose(f.controller,2,nextContext).status,"selected");preserved(f,before);
    assert.equal(send(f.controller,1,context,input).status,"ignored-stale");
    assert.equal(send(f.controller,2,context,input).status,"ignored-context");preserved(f,before);
    const newResult=mounted(f,send(f.controller,2,nextContext,nextInput),nextContext);
    assert.equal(f.pane.replacements.length,2);
    assert.equal(result.element.parentNode,null);
    assert.ok(newResult.element.textContent.includes("18 lx"));
    assert.equal(newResult.moduleViews.find(row=>row.scope.module_id==="lighting").learningResult,null);
    const newBefore=snapshotPane(f);
    assert.equal(send(f.controller,2,nextContext,nextInput).status,"ignored-duplicate");
    preserved(f,newBefore);
  });

  test("different zone/module/view or snapshot/revision deliveries cannot change active pane or focus",()=>{
    const f=prepare(create),{context,input,result}=originalMount(f,host,w08);
    const target=fresh(host,{snapshot_id:"current-opaque-token",zone_id:"zone-second-fictive",revision:"revision-second"});
    const nextContext=selection(target,"overview"),nextInput={...target};
    const before=snapshotPane(f);f.document.activeElement=result.element;before.focus=result.element;
    choose(f.controller,2,nextContext);
    for(const other of [
      {...nextContext,view_id:"other-view"},{...nextContext,zone_id:context.zone_id},
      {...nextContext,module_id:"lighting"},{...nextContext,snapshot_id:context.snapshot_id},
      {...nextContext,revision:context.revision}
    ]){
      assert.equal(send(f.controller,2,other,input).status,"ignored-context");
      preserved(f,before);
    }
    assert.equal(send(f.controller,1,context,input).status,"ignored-stale");preserved(f,before);
    const now=mounted(f,send(f.controller,2,nextContext,nextInput),nextContext);
    assert.equal(now.projection.zone_id,"zone-second-fictive");assert.equal(f.pane.replacements.length,2);
  });

  test("explicit leave and another view are inactive; no delivery selects or clears pane",()=>{
    const f=prepare(create),{context,input,result}=originalMount(f,host,w08);
    f.document.activeElement=result.element;
    const before=snapshotPane(f),other={...context,view_id:"other-existing-view"};
    assert.equal(choose(f.controller,2,other).status,"inactive");
    assert.equal(send(f.controller,2,other,input).status,"ignored-inactive");
    assert.equal(send(f.controller,1,context,input).status,"ignored-stale");
    preserved(f,before);
    assert.equal(choose(f.controller,3,null).status,"inactive");
    assert.equal(send(f.controller,3,context,input).status,"ignored-inactive");
    assert.equal(send(f.controller,4,context,input).status,"ignored-stale");
    assert.equal(choose(f.controller,1,context).status,"ignored-stale");
    preserved(f,before);
    assert.equal(choose(f.controller,4,context).status,"selected");
    assert.equal(send(f.controller,4,context,input).status,"mounted");assert.equal(f.pane.replacements.length,2);
  });

  test("current mismatched explicit host identities do not invoke the actual pane mount",()=>{
    const f=prepare(create),{result}=originalMount(f,host,w08);
    f.document.activeElement=result.element;
    const next=fresh(host,{snapshot_id:"next",revision:8}),context=selection(next);
    choose(f.controller,2,context);const before=snapshotPane(f);
    const alter=[
      input=>input.definition.zone_id="other-zone",
      input=>input.definition.revision="8",
      input=>input.definition.revision=7,
      input=>input.snapshot.snapshot_id="other-snapshot",
      input=>input.definition.module_ids=["overview"],
      input=>input.definition.module_ids.push("lighting")
    ];
    for(const change of alter){
      const input=structuredClone(next);change(input);
      assert.throws(()=>send(f.controller,2,context,input),/CURRENT_(MOUNT_IDENTITY_MISMATCH|MODULE_NOT_DECLARED_ONCE)/);
      preserved(f,before);
    }
    const result2=mounted(f,send(f.controller,2,context,next),context);
    assert.equal(result2.projection.snapshot_id,"next");assert.equal(f.pane.replacements.length,2);
  });

  test("actual Mount V2/Host/Composer errors preserve previous pane and do not consume current generation",()=>{
    const f=prepare(create),{result}=originalMount(f,host,w08);
    f.document.activeElement=result.element;
    const next=fresh(host,{snapshot_id:"next",revision:8}),context=selection(next);
    choose(f.controller,2,context);const before=snapshotPane(f);
    const invalid=[
      {...next,learningProjection:[]},
      {...next,snapshot:{...next.snapshot,records:[...next.snapshot.records,next.snapshot.records[0]]}},
      {...next,snapshot:{...next.snapshot,records:next.snapshot.records.map((r,i)=>i===0?{...r,snapshot_id:"foreign"}:r)}},
      {...next,...companions({...context,revision:7},w08)}
    ];
    for(const input of invalid){assert.throws(()=>send(f.controller,2,context,input),TypeError);preserved(f,before);}
    const answer=send(f.controller,2,context,{...next,...companions(context,w08)});
    assert.equal(answer.status,"mounted");assert.equal(answer.result.moduleViews.find(row=>row.scope.module_id==="lighting").learningResult,null);
    assert.equal(f.pane.replacements.length,2);
  });

  test("formatter error in actual detached composition preserves previous pane; same generation can retry",()=>{
    const f=prepare(create),{result}=originalMount(f,host,w08);
    f.document.activeElement=result.element;
    const next=fresh(host,{snapshot_id:"next"}),context=selection(next);
    choose(f.controller,2,context);const before=snapshotPane(f);
    const fault=new Error("Fiktiver Formatierungsfehler");f.onFormat(()=>{throw fault;});
    assert.throws(()=>send(f.controller,2,context,next),e=>e===fault);
    preserved(f,before,{detachedAllowed:true});
    f.onFormat(null);
    assert.equal(send(f.controller,2,context,next).status,"mounted");assert.equal(f.pane.replacements.length,2);
  });

  test("same generation conflicting selection fails, monotonic generation only and detached caller context",()=>{
    const f=prepare(create),context=selection(host),copy={...context},initial=snapshotPane(f);
    assert.equal(choose(f.controller,10,copy).status,"selected");
    copy.zone_id="mutated-caller";copy.revision="mutated";
    assert.throws(()=>choose(f.controller,10,copy),/GENERATION_CONTEXT_CONFLICT/);
    assert.equal(choose(f.controller,9,copy).status,"ignored-stale");
    assert.equal(send(f.controller,11,context,host).status,"ignored-stale");
    assert.equal(send(f.controller,10,copy,host).status,"ignored-context");
    preserved(f,initial);
    assert.equal(send(f.controller,10,context,host).status,"mounted");assert.equal(f.pane.replacements.length,1);
    assert.equal(choose(f.controller,10,context).status,"unchanged");
  });

  test("malformed envelope/context/identity data rejects before actual mount",()=>{
    const f=prepare(create),context=selection(host),before=snapshotPane(f);
    for(const generation of [-1,1.5,NaN,Infinity,"1",Number.MAX_SAFE_INTEGER+1]){
      assert.throws(()=>choose(f.controller,generation,context),/INVALID_SELECTION_ENVELOPE/);
      assert.throws(()=>send(f.controller,generation,context,host),/INVALID_DELIVERY_ENVELOPE/);
    }
    for(const other of [
      {...context,view_id:" "},{...context,zone_id:" zone"},{...context,revision:null},
      {...context,snapshot_id:""},{...context,module_id:" module"},{...context,extra:true}
    ])assert.throws(()=>choose(f.controller,1,other),/INVALID_SELECTION_CONTEXT/);
    assert.throws(()=>f.controller.select({generation:1,context,extra:1}),/INVALID_SELECTION_ENVELOPE/);
    assert.throws(()=>f.controller.select({generation:1}),/INVALID_SELECTION_ENVELOPE/);
    assert.equal(send(f.controller,1,context,host).status,"ignored-stale");
    choose(f.controller,1,context);
    assert.throws(()=>f.controller.deliver({generation:1,context,input:host,extra:true}),/INVALID_DELIVERY_ENVELOPE/);
    const dynamic={...host.definition};Object.defineProperty(dynamic,"zone_id",{enumerable:true,get(){return context.zone_id;}});
    assert.throws(()=>send(f.controller,1,context,{...host,definition:dynamic}),/EXPECTED_DECLARED_DATA_FIELD/);
    assert.throws(()=>send(f.controller,1,context,{}),/EXPECTED_DECLARED_DATA_FIELD/);
    assert.throws(()=>send(f.controller,1,context,null),/INVALID_CURRENT_MOUNT_INPUT/);
    preserved(f,before);
    assert.equal(send(f.controller,1,context,host).status,"mounted");
  });

  test("reentrant caller callback cannot change selection during actual synchronous mount",()=>{
    const f=prepare(create),context=selection(host),next=selection(fresh(host,{snapshot_id:"future"}));
    choose(f.controller,1,context);const before=snapshotPane(f);
    f.onFormat(()=>choose(f.controller,2,next));
    assert.throws(()=>send(f.controller,1,context,host),/VIEW_DELIVERY_IN_PROGRESS/);
    preserved(f,before,{detachedAllowed:true});
    f.onFormat(()=>{assert.throws(()=>send(f.controller,2,next,host),/VIEW_DELIVERY_IN_PROGRESS/);});
    assert.equal(send(f.controller,1,context,host).status,"mounted");assert.equal(f.pane.replacements.length,1);
    f.onFormat(null);
    const after=snapshotPane(f);
    assert.equal(send(f.controller,2,next,host).status,"ignored-stale");preserved(f,after);
  });

  test("separate existing pane instances have no common selection or navigation state",()=>{
    const document=fixtureDocument(),f1=fixturePane(document),f2=fixturePane(document);
    const c1=create(f1.pane,{view_id:viewId,stockSnapshotText:member=>member.state});
    const c2=create(f2.pane,{view_id:"other-view",stockSnapshotText:member=>member.state});
    const s1=selection(host),s2=selection(host,"lighting","other-view");
    choose(c1,1,s1);choose(c2,2,s2);
    assert.equal(send(c1,1,s1,host).status,"mounted");
    assert.equal(f2.pane.children[0],f2.previous);assert.equal(f2.pane.replacements.length,0);
    assert.equal(send(c2,2,s2,host).status,"mounted");
    assert.equal(f1.pane.replacements.length,1);assert.equal(f2.pane.replacements.length,1);
    assert.equal(document.focusCalls,0);
  });
}
