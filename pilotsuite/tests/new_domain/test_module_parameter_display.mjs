import { test } from "node:test";
import assert from "node:assert/strict";

export function registerModuleParameterTests(project) {
  const sc = {zone_id:"zone-a",revision:0,snapshot_id:"snapshot-a",module_id:"module-a"};
  const field = (parameter_id, kind, required, value, unit) => ({
    parameter_id, label:parameter_id, kind, required,
    ...(value === undefined ? {} : {value}), ...(unit === undefined ? {} : {unit})
  });
  const rule = (parameters, extra={}) => ({
    scope:{...sc},binding_kind:"rule",rule_id:"rule-a",rule_revision:"v1",label:"Existing rule",parameters,...extra
  });
  const helper = (parameters, extra={}) => ({
    scope:{...sc},binding_kind:"helper",helper_id:"helper-a",label:"Existing Helper",parameters,...extra
  });
  const input = (module_role, bindings, scope={...sc}) => ({scope,module_role,bindings});
  const run = value => {
    const before = structuredClone(value);
    const out = project(value);
    assert.deepEqual(value,before,"input unchanged");
    return out;
  };
  const rows = out => out.bindings[0].parameters;
  const statuses = out => rows(out).map(r=>[r.parameter_id,r.status,r.reason]);
  test("shared exact scope; existing individual fields only; duration zero retained", () => {
    const out = run(input("presence",[rule([field("nachlauf","duration",true,0,"min")])]));
    assert.deepEqual(out.scope,sc);
    assert.equal(out.module_role,"presence");
    assert.deepEqual(out.issues,[]);
    assert.deepEqual(out.bindings,[{binding_kind:"rule",rule_id:"rule-a",label:"Existing rule",rule_revision:"v1",
      parameters:[{parameter_id:"nachlauf",label:"nachlauf",kind:"duration",required:true,unit:"min",
        status:"konfiguriert",reason:"CONFIGURED_VALUE",value:0}]}]);
    assert.equal(Object.hasOwn(out.bindings[0],"scope"),false);
  });
  test("light actual Lux threshold zero and optional reference; no hidden fields", () => {
    const out=run(input("light",[rule([field("lux","illuminance",true,0,"lx"),field("bezug","reference",false)])]));
    assert.deepEqual(statuses(out),[["lux","konfiguriert","CONFIGURED_VALUE"],["bezug","optional","OPTIONAL_VALUE_NOT_SET"]]);
    assert.equal(rows(out)[0].value,0);
    assert.equal(Object.hasOwn(rows(out)[1],"value"),false);
    assert.equal(rows(out).length,2);
  });
  test("lux module may have no declared existing binding, no invented rows or coverage", () => {
    const out=run(input("lux",[]));
    assert.deepEqual(out,{scope:sc,module_role:"lux",bindings:[],issues:[]});
    assert.equal(Object.hasOwn(out,"coverage"),false);
  });
  test("helper binding explicitly supplied, optional revision preserved only when supplied", () => {
    const first=run(input("lux",[helper([field("reference","reference",true,"ref 12")])]));
    assert.deepEqual(first.bindings[0],{binding_kind:"helper",helper_id:"helper-a",label:"Existing Helper",
      parameters:[{parameter_id:"reference",label:"reference",kind:"reference",required:true,unit:null,status:"konfiguriert",reason:"CONFIGURED_VALUE",value:"ref 12"}]});
    const second=run(input("presence",[helper([],{helper_revision:0})]));
    assert.equal(second.bindings[0].helper_revision,0);
  });
  test("required missing and optional absent/null distinct; no invented numeric default", () => {
    const out=run(input("presence",[rule([
      field("r1","duration",true,undefined,"s"),field("r2","duration",true,null,"s"),
      field("o1","reference",false),field("o2","boolean",false,null)])]));
    assert.deepEqual(statuses(out),[["r1","fehlt","REQUIRED_VALUE_MISSING"],["r2","fehlt","REQUIRED_VALUE_MISSING"],
      ["o1","optional","OPTIONAL_VALUE_NOT_SET"],["o2","optional","OPTIONAL_VALUE_NOT_SET"]]);
    assert(rows(out).every(r=>!Object.hasOwn(r,"value")));
  });
  test("invalid values (negative, string, nonfinite) never displayed or coerced", () => {
    const out=project(input("light",[rule([
      field("negative","duration",true,-1,"s"),field("string","duration",true,"0","s"),
      field("nan","illuminance",true,NaN,"lx"),field("infinity","illuminance",true,Infinity,"lx"),
      field("empty","reference",false,""),field("wrong-bool","boolean",true,0)])]));
    assert(rows(out).every(r=>r.status==="ungültig"&&r.reason==="INVALID_VALUE"&&!Object.hasOwn(r,"value")));
  });
  test("invalid units remain invalid, never converted", () => {
    const out=run(input("light",[rule([
      field("bad-lux","illuminance",true,12,"lux"),field("missing-unit","duration",true,5),
      field("bad-duration","duration",true,3,"sec"),field("ref-unit","reference",false,"ref-a","lx"),
      field("bool-unit","boolean",false,false,"s")])]));
    assert(rows(out).every(r=>r.status==="ungültig"&&r.reason==="INVALID_UNIT"&&!Object.hasOwn(r,"value")));
  });
  test("required flag absent or nonboolean, unknown kind and invalid label not guessed", () => {
    const out=run(input("presence",[rule([
      {parameter_id:"a",label:"A",kind:"duration",value:5,unit:"s"},
      {parameter_id:"b",label:"B",kind:"duration",required:"false",value:0,unit:"s"},
      field("c","text",true,"raw"),
      {...field("d","reference",true,"id"),label:" "}])]));
    assert(rows(out).every(r=>r.status==="ungültig"&&r.reason==="INVALID_PARAMETER_DESCRIPTOR"&&!Object.hasOwn(r,"value")));
    assert.equal(rows(out)[0].required,null);
  });
  test("same declared module scope exact revision type; foreign zone/snapshot/module rejected", () => {
    for(const foreign of [{...sc,zone_id:"zone-b"},{...sc,revision:"0"},{...sc,snapshot_id:"snap-b"},{...sc,module_id:"module-b"}]){
      const out=run(input("light",[rule([field("lux","illuminance",true,0,"lx")],{scope:foreign})]));
      assert.deepEqual(out.bindings,[]);
      assert.deepEqual(out.issues,[{code:"BINDING_SCOPE_MISMATCH",binding_index:0,parameter_index:null}]);
    }
  });
  test("root scope exact keys, opaque IDs and supported module role", () => {
    for(const bad of [{...sc,zone_id:" zone-a"},{...sc,revision:-1},{...sc,revision:0.5},{...sc,revision:" "},
      {...sc,module_id:""},{...sc,extra:"x"}]){
      assert.equal(run(input("presence",[rule([])],bad)).scope,null);
    }
    const unsupported=run(input("other",[rule([])]));
    assert.equal(unsupported.module_role,null);
    assert.deepEqual(unsupported.bindings,[]);
    const spaced={...sc,zone_id:"zone a",module_id:"opaque module"};
    assert.deepEqual(run(input("presence",[],spaced)).scope,spaced);
  });
  test("duplicate rule identity across differing revisions never selected", () => {
    const out=run(input("light",[rule([field("a","duration",true,5,"s")]),rule([],{rule_revision:2})]));
    assert.deepEqual(out.bindings,[]);
    assert.deepEqual(out.issues.map(x=>x.code),["DUPLICATE_BINDING_REFERENCE","DUPLICATE_BINDING_REFERENCE"]);
  });
  test("malformed duplicate same-scope identity also makes valid copy ambiguous", () => {
    const out=run(input("light",[rule([field("a","duration",true,5,"s")]),rule([],{rule_revision:null})]));
    assert.deepEqual(out.bindings,[]);
    assert.deepEqual(out.issues.map(x=>x.code),["INVALID_BINDING_REVISION","DUPLICATE_BINDING_REFERENCE"]);
  });
  test("rule and explicit Helper identity kinds kept separate, no derived Helper", () => {
    const out=run(input("light",[rule([field("same","duration",true,5,"s")],{rule_id:"opaque-ident"}),
      helper([field("same","reference",true,"ref")],{helper_id:"opaque-ident"})]));
    assert.equal(out.bindings.length,2);
    assert.equal(out.bindings[0].parameters[0].value,5);
    assert.equal(out.bindings[1].parameters[0].value,"ref");
    const noHelper=run(input("light",[rule([],{member_id:"member-a"})]));
    assert.equal(noHelper.bindings.length,1);
    assert.equal(Object.hasOwn(noHelper.bindings[0],"helper_id"),false);
    const conflict=run(input("light",[rule([],{helper_id:"unknown"})]));
    assert.deepEqual(conflict.bindings,[]);
    assert.equal(conflict.issues[0].code,"INVALID_BINDING_REFERENCE");
  });
  test("same parameter id repeated within binding gives one invalid, never select value", () => {
    const out=run(input("presence",[rule([field("same","duration",true,5,"s"),field("same","duration",true,0,"s"),
      field("own","boolean",true,false)])]));
    assert.deepEqual(statuses(out),[["same","ungültig","DUPLICATE_PARAMETER_ID"],["own","konfiguriert","CONFIGURED_VALUE"]]);
    assert.equal(Object.hasOwn(rows(out)[0],"value"),false);
    assert.equal(rows(out)[1].value,false);
  });
  test("missing binding/parameter roster not interpreted as functional gap or required fields", () => {
    const out=run(input("presence",undefined));
    assert.deepEqual(out.bindings,[]);assert.equal(out.issues[0].code,"BINDINGS_NOT_DECLARED");
    const group=run(input("presence",[rule(undefined)]));
    assert.deepEqual(group.bindings[0].parameters,[]);
    assert.equal(group.issues[0].code,"PARAMETERS_NOT_DECLARED");
  });
  test("exact values false, fraction, reference and negative-zero retained", () => {
    const out=run(input("light",[helper([field("bool","boolean",true,false),field("frac","duration",true,0.5,"min"),
      field("ref","reference",false,"identity-ABC"),field("zero","illuminance",true,-0,"lx")])]));
    assert.deepEqual(rows(out).map(x=>x.value),[false,0.5,"identity-ABC",-0]);
    assert.equal(Object.is(rows(out)[3].value,-0),true);
  });
  test("optional malformed value not reclassified absence", () => {
    const out=run(input("light",[rule([field("opt","reference",false," "),field("opt-num","illuminance",false,"12","lx")])]));
    assert(rows(out).every(r=>r.status==="ungültig"&&r.reason==="INVALID_VALUE"));
  });
  test("foreign-scope duplicate does not overwrite same-scope declaration", () => {
    const out=run(input("light",[rule([field("x","illuminance",true,0,"lx")]),rule([],{scope:{...sc,zone_id:"zone-b"}})]));
    assert.equal(out.bindings.length,1);
    assert.equal(rows(out)[0].value,0);
    assert.equal(out.issues[0].code,"BINDING_SCOPE_MISMATCH");
  });
  test("invalid binding identity, kind or explicit helper revision no guessed reference", () => {
    for (const binding of [helper([],{helper_revision:null}),helper([],{helper_id:" "}),rule([],{rule_id:""}),
      {...rule([]),binding_kind:"other"}]){
      const out=run(input("presence",[binding]));assert.deepEqual(out.bindings,[]);assert.equal(out.issues.length,1);
    }
  });
  test("non-data accessor not executed; no accidental value", () => {
    let calls=0;
    const f={parameter_id:"x",label:"X",kind:"duration",required:true,unit:"s"};
    Object.defineProperty(f,"value",{enumerable:true,get(){calls++;return 5;}});
    const out=project(input("presence",[rule([f])]));
    assert.equal(calls,0);
    assert.equal(rows(out)[0].status,"ungültig");
    assert.equal(Object.hasOwn(rows(out)[0],"value"),false);
  });
  test("sparse/malformed parameter rows do not create display fields", () => {
    const values=[field("good","duration",true,0,"s"),,null,{label:"No ID"},field("also","boolean",true,true)];
    const out=run(input("presence",[rule(values)]));
    assert.deepEqual(rows(out).map(x=>x.parameter_id),["good","also"]);
    assert.deepEqual(out.issues.map(x=>x.code),Array(3).fill("INVALID_PARAMETER_ID"));
  });
}
