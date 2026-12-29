import test from "node:test";
import assert from "node:assert/strict";

const scope = () => ({zone_id:"zone-synthetic",revision:7,snapshot_id:"snapshot-synthetic",module_id:"module-synthetic"});
function baseline() {
  const s = scope();
  return {scope:s,module_role:"light",bindings:[
    {scope:{...s},binding_kind:"rule",rule_id:"binding-synthetic",rule_revision:5,label:"Bestehende Regel",
     parameters:[
      {parameter_id:"delay",label:"Nachlauf",kind:"duration",required:true,unit:"s",value:30},
      {parameter_id:"brightness",label:"Lux-Grenze",kind:"illuminance",required:false,unit:"lx",value:10},
      {parameter_id:"active",label:"Aktiv",kind:"boolean",required:true,value:true},
      {parameter_id:"reference",label:"Referenz",kind:"reference",required:false,value:"old-reference"},
      {parameter_id:"missing",label:"Optionale Dauer",kind:"duration",required:false,unit:"min"}
     ]},
    {scope:{...s},binding_kind:"helper",helper_id:"binding-synthetic",helper_revision:"2",label:"Bestehender Helfer",
     parameters:[
      {parameter_id:"delay",label:"Dauer",kind:"duration",required:true,unit:"h",value:1},
      {parameter_id:"optional",label:"Option",kind:"boolean",required:false,value:false}
     ]},
    {scope:{...s},binding_kind:"helper",helper_id:"unversioned-helper",label:"Helfer ohne Fassung",
     parameters:[{parameter_id:"reference",label:"Referenz",kind:"reference",required:false}]}
  ]};
}
const ruleEdit = (parameter_id, value, overrides={}) => ({
  scope:scope(),module_role:"light",binding_kind:"rule",rule_id:"binding-synthetic",rule_revision:5,
  parameter_id,operation:"set",value,...overrides
});
const helperEdit = (parameter_id, value, overrides={}) => ({
  scope:scope(),module_role:"light",binding_kind:"helper",helper_id:"binding-synthetic",helper_revision:"2",
  parameter_id,operation:"set",value,...overrides
});
const unversionedEdit = value => ({
  scope:scope(),module_role:"light",binding_kind:"helper",helper_id:"unversioned-helper",
  parameter_id:"reference",operation:"set",value
});
const unset = edit => {const {value,...rest}=edit; return {...rest,operation:"unset"};};
const field = (projection, i, key) => projection.bindings[i].parameters.find(row => row.parameter_id === key);
const freeze = x => {if (x && typeof x === "object") {Object.values(x).forEach(freeze);Object.freeze(x);}return x;};
const assertFrozen = x => {if(x && typeof x === "object") {assert.equal(Object.isFrozen(x),true);Object.values(x).forEach(assertFrozen);}};

export function registerModuleParameterDraftTests({projectModuleParameterDraft:draft,projectModuleParameters:project}) {
  const run = (current,changes=[]) => draft({current,changes});

  test("actual before/after projector, several declared parameters, rule/helper kinds separate",()=>{
    const current=baseline(), original=structuredClone(current);
    const changes=[ruleEdit("delay",0),ruleEdit("brightness",0),ruleEdit("active",false),
      ruleEdit("reference","reference-synthetic"),helperEdit("delay",2),unversionedEdit("separate-reference")];
    const expected=baseline();
    [0,0,false,"reference-synthetic"].forEach((value,i)=>expected.bindings[0].parameters[i].value=value);
    expected.bindings[1].parameters[0].value=2;
    expected.bindings[2].parameters[0].value="separate-reference";
    const result=run(current,changes);
    assert.deepEqual(result.before,project(current));
    assert.deepEqual(result.after,project(expected));
    assert.deepEqual(result.scope,scope());assert.equal(result.module_role,"light");
    assert.equal(result.status,"review");assert.equal(result.candidate_complete,true);
    assert.equal(result.statement_limit,"UNSAVED_LOCAL_DRAFT_ONLY");
    assert.equal(result.changes.length,6);
    assert.equal(result.changes.every(row=>row.changed===true),true);
    for(const [index,row] of result.changes.entries()){
      const bindingIndex=index<4?0:index===4?1:2;
      assert.equal(row.before,field(result.before,bindingIndex,row.parameter_id));
      assert.equal(row.after,field(result.after,bindingIndex,row.parameter_id));
    }
    assert.equal(field(result.after,0,"delay").unit,"s");
    assert.equal(field(result.after,0,"brightness").unit,"lx");
    assert.equal(field(result.after,1,"delay").unit,"h");
    assert.deepEqual(current,original);
  });

  test("optional clear is distinct from required clear, no value invented",()=>{
    const current=baseline();
    const optional=run(current,[unset(ruleEdit("brightness",0))]);
    assert.equal(optional.status,"review");
    assert.equal(field(optional.after,0,"brightness").status,"optional");
    assert.equal(Object.hasOwn(field(optional.after,0,"brightness"),"value"),false);
    assert.equal(optional.changes[0].changed,true);
    const required=run(current,[unset(ruleEdit("delay",0))]);
    assert.equal(required.status,"incomplete");assert.equal(required.candidate_complete,false);
    assert.equal(field(required.after,0,"delay").status,"fehlt");
    assert.equal(Object.hasOwn(field(required.after,0,"delay"),"value"),false);
    assert.equal(field(required.before,0,"delay").value,30);
  });

  test("declared optional/required gaps and invalid value can be supplied",()=>{
    const current=baseline();
    delete current.bindings[0].parameters[0].value;
    current.bindings[0].parameters[2].value="wrong-type";
    const initial=run(current);
    assert.equal(initial.status,"incomplete");
    const result=run(current,[ruleEdit("delay",42),ruleEdit("active",false),ruleEdit("missing",0)]);
    assert.equal(result.status,"review");
    assert.equal(result.changes[0].before.status,"fehlt");
    assert.equal(result.changes[1].before.reason,"INVALID_VALUE");
    assert.equal(result.changes[2].before.status,"optional");
    assert.equal(field(result.after,0,"missing").unit,"min");
    assert.equal(field(result.after,0,"missing").value,0);
    assert.equal(field(result.after,0,"active").value,false);
  });

  test("stateless discard and undo, exactly unchanged and absent stays absent",()=>{
    const current=baseline();
    const draftA=run(current,[ruleEdit("delay",0),ruleEdit("active",false)]);
    const draftB=run(current,[ruleEdit("delay",0)]);
    const undo=run(current);
    assert.equal(field(draftA.after,0,"active").value,false);
    assert.equal(field(draftB.after,0,"active").value,true);
    assert.equal(field(draftB.after,0,"delay").value,0);
    assert.equal(undo.status,"unchanged");assert.deepEqual(undo.before,undo.after);
    assert.deepEqual(undo.changes,[]);
    const nochange=run(current,[ruleEdit("delay",30),unset(ruleEdit("missing",0)),helperEdit("optional",false)]);
    assert.equal(nochange.status,"unchanged");
    assert.equal(nochange.changes.every(row=>row.changed===false),true);
  });

  test("exact signed zero and false without coercion",()=>{
    const current=baseline();
    current.bindings[0].parameters[0].value=-0;
    current.bindings[0].parameters[2].value=false;
    const same=run(current,[ruleEdit("delay",-0),ruleEdit("active",false)]);
    assert.equal(same.status,"unchanged");assert.ok(Object.is(field(same.after,0,"delay").value,-0));
    const other=run(current,[ruleEdit("delay",0)]);
    assert.equal(other.status,"review");
    assert.ok(Object.is(field(other.before,0,"delay").value,-0));
    assert.ok(Object.is(field(other.after,0,"delay").value,0));
    for (const [parameter,value] of [
      ["delay","0"],["delay",-1],["delay",Infinity],["delay",NaN],["delay",false],
      ["brightness","12"],["brightness",-0.1],["brightness",{}],
      ["active",0],["active","false"],["reference",false],["reference",""],
      ["reference"," padded "],["reference",undefined]
    ]){
      const result=run(current,[ruleEdit(parameter,value)]);
      const rejected=field(result.after,0,parameter);
      assert.equal(rejected.reason,"INVALID_VALUE",parameter);
      assert.equal(Object.hasOwn(rejected,"value"),false,parameter);
      assert.equal(result.changes[0].changed,null,parameter);
      assert.equal(result.status,"incomplete",parameter);
      assert.equal(result.candidate_complete,false,parameter);
    }
  });

  test("a second valid edit remains only a local candidate when one edit is invalid",()=>{
    const current=baseline();
    const result=run(current,[ruleEdit("delay","0"),ruleEdit("active",false)]);
    assert.equal(result.status,"incomplete");
    assert.equal(result.changes[0].changed,null);assert.equal(result.changes[1].changed,true);
    assert.equal(field(result.before,0,"active").value,true);
    assert.equal(field(result.after,0,"active").value,false);
    assert.equal(field(project(current),0,"active").value,true);
  });

  test("exact same scope and module role required, typed revisions preserved",()=>{
    const current=baseline();
    for(const other of [
      {zone_id:"other-zone"},{revision:"7"},{revision:8},{snapshot_id:"other-snapshot"},{module_id:"other-module"},
      {module_id:" module-synthetic "},{extra:"not-a-scope-field"}
    ]){
      assert.throws(()=>run(current,[ruleEdit("delay",0,{scope:{...scope(),...other}})]),/EDIT_SCOPE_MISMATCH:0/);
    }
    assert.throws(()=>run(current,[ruleEdit("delay",0,{module_role:"lux"})]),/EDIT_SCOPE_MISMATCH:0/);
    const s=scope();s.revision="7";
    const stringBaseline=baseline();stringBaseline.scope=s;
    stringBaseline.bindings.forEach(binding=>binding.scope={...s});
    assert.equal(run(stringBaseline,[ruleEdit("delay",0,{scope:s})]).scope.revision,"7");
    assert.throws(()=>run(stringBaseline,[ruleEdit("delay",0)]),/EDIT_SCOPE_MISMATCH:0/);
  });

  test("rule/helper kind and optional helper revision are exact identities",()=>{
    const current=baseline();
    for (const edit of [ruleEdit("delay",0,{rule_revision:"5"}),ruleEdit("delay",0,{rule_revision:6}),
      helperEdit("delay",0,{helper_revision:2}),{...unversionedEdit("x"),helper_revision:0}]) {
      assert.throws(()=>run(current,[edit]),/EDIT_BINDING_REVISION_MISMATCH:0/);
    }
    const {helper_revision,...missingRevision}=helperEdit("delay",0);
    assert.throws(()=>run(current,[missingRevision]),/EDIT_BINDING_REVISION_MISMATCH:0/);
    assert.throws(()=>run(current,[ruleEdit("delay",0,{rule_id:"foreign-rule"})]),/EDIT_BINDING_NOT_DECLARED:0/);
    assert.throws(()=>run(current,[helperEdit("delay",0,{helper_id:"foreign-helper"})]),/EDIT_BINDING_NOT_DECLARED:0/);
    assert.throws(()=>run(current,[ruleEdit("delay",0,{helper_id:"binding-synthetic"})]),/INVALID_EDIT_DESCRIPTOR:0/);
  });

  test("only declared fields and one edit per exact binding/parameter",()=>{
    const current=baseline();
    assert.throws(()=>run(current,[ruleEdit("new-field",1)]),/EDIT_PARAMETER_NOT_DECLARED:0/);
    assert.throws(()=>run(current,[ruleEdit("delay",1),ruleEdit("delay",2)]),/DUPLICATE_EDIT:1/);
    assert.throws(()=>run(current,[ruleEdit("delay",1),unset(ruleEdit("delay",2))]),/DUPLICATE_EDIT:1/);
    const result=run(current,[ruleEdit("delay",1),helperEdit("delay",2)]);
    assert.equal(result.changes.length,2);
    assert.equal(field(result.after,0,"delay").value,1);
    assert.equal(field(result.after,1,"delay").value,2);
    for (const extra of [{unit:"min"},{required:false},{label:"Other"},{kind:"reference"},{parameter_id:" delay "},
      {operation:"apply"},{operation:"unset"},{value:null}]) {
      assert.throws(()=>run(current,[ruleEdit("delay",1,extra)]),/INVALID_EDIT_DESCRIPTOR:0/);
    }
    const {value,...missingValue}=ruleEdit("delay",0);
    assert.throws(()=>run(current,[missingValue]),/INVALID_EDIT_DESCRIPTOR:0/);
  });

  test("invalid field definitions cannot be repaired by unrelated value edits",()=>{
    for(const modify of [
      row=>{row.unit="minutes";},
      row=>{row.required=null;},
      row=>{row.kind="missing-kind";},
      row=>{row.label="";}
    ]){
      const current=baseline();
      modify(current.bindings[0].parameters[0]);
      const before=project(current);
      assert.equal(field(before,0,"delay").status,"ungültig");
      assert.throws(()=>run(current,[ruleEdit("delay",0)]),/EDIT_PARAMETER_NOT_EDITABLE:0/);
      const other=run(current,[ruleEdit("active",false)]);
      assert.equal(other.status,"incomplete");
      assert.deepEqual(field(other.after,0,"delay"),field(before,0,"delay"));
    }
    const duplicate=baseline();
    duplicate.bindings[0].parameters.push({...duplicate.bindings[0].parameters[0]});
    assert.equal(field(project(duplicate),0,"delay").reason,"DUPLICATE_PARAMETER_ID");
    assert.throws(()=>run(duplicate,[ruleEdit("delay",0)]),/EDIT_PARAMETER_NOT_EDITABLE:0/);
    assert.equal(run(duplicate,[ruleEdit("active",false)]).status,"incomplete");
  });

  test("malformed baseline rejected rather than editing a partial ambiguous roster",()=>{
    for(const alter of [
      current=>current.bindings.push(structuredClone(current.bindings[0])),
      current=>current.bindings[0].scope.revision=8,
      current=>delete current.bindings[0].rule_revision,
      current=>delete current.bindings[0].parameters,
      current=>current.bindings[0].parameters[0].parameter_id="",
      current=>delete current.bindings,
      current=>current.module_role="unknown"
    ]){
      const current=baseline();alter(current);
      assert.ok(project(current).issues.length>0);
      assert.throws(()=>run(current,[ruleEdit("delay",0)]),/BASELINE_DECLARATION_INVALID/);
    }
  });

  test("structural problem rejects whole draft, including earlier legitimate edits",()=>{
    const current=freeze(baseline());
    const before=project(current);
    assert.throws(()=>run(current,[ruleEdit("delay",0),ruleEdit("foreign",5)]),/EDIT_PARAMETER_NOT_DECLARED:1/);
    assert.deepEqual(project(current),before);
    assert.equal(field(project(current),0,"delay").value,30);
    assert.throws(()=>run(current,Array(1)),/INVALID_EDIT:0/);
    assert.throws(()=>run(current,[null]),/INVALID_EDIT:0/);
    assert.throws(()=>run(current,null),/CHANGES_NOT_DECLARED/);
    assert.throws(()=>draft({current}),/INVALID_DRAFT_INPUT/);
  });

  test("declared empty roster and no parameters produce no synthetic fields",()=>{
    const empty={scope:scope(),module_role:"presence",bindings:[]};
    const result=run(empty);assert.deepEqual(result.before,project(empty));
    assert.deepEqual(result.after.bindings,[]);assert.equal(result.status,"unchanged");
    const current=baseline();current.bindings[0].parameters=[];
    assert.equal(run(current).status,"unchanged");
    assert.deepEqual(run(current).after.bindings[0].parameters,[]);
    assert.throws(()=>run(current,[ruleEdit("delay",0)]),/EDIT_PARAMETER_NOT_DECLARED:0/);
  });

  test("detached immutable draft; frozen declaration and edit records are never changed",()=>{
    const current=freeze(baseline());
    const edits=freeze([ruleEdit("active",false),ruleEdit("delay",-0),helperEdit("delay",5)]);
    const result=run(current,edits);
    assertFrozen(result);
    assert.notEqual(result.before, result.after);
    assert.notEqual(result.scope,current.scope);
    assert.equal(field(project(current),0,"active").value,true);
    assert.equal(edits[0].value,false);
    assert.throws(()=>{result.after.bindings[0].parameters[0].value=99;},TypeError);
    assert.deepEqual(project(current),result.before);
    const mutable=baseline();const pending=ruleEdit("delay",0);const snapshot=run(mutable,[pending]);
    mutable.bindings[0].parameters[0].value=100;pending.value=50;
    assert.equal(field(snapshot.before,0,"delay").value,30);
    assert.equal(field(snapshot.after,0,"delay").value,0);
  });
}
