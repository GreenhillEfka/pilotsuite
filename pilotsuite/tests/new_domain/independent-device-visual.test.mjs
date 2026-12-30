import assert from "node:assert/strict";
class E {
  constructor(document,tagName){this.ownerDocument=document;this.tagName=tagName;this.className="";this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText="";}
  set textContent(value){assert.equal(typeof value,"string");for(const node of this.children)node.parentNode=null;this.children=[];this.ownText=value;}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join("");}
  setAttribute(name,value){assert.equal(typeof value,"string");this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  append(...nodes){for(const node of nodes){assert.equal(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  addEventListener(){throw new Error("No action binding in passive fixture.");}
}
function doc(){const d={created:[],createElement(tag){const node=new E(d,tag);this.created.push(node);return node;}};return d;}
const walk=node=>[node,...node.children.flatMap(walk)];
const cls=(node,name)=>walk(node).filter(x=>x.className.split(" ").includes("ps-device-inventory__"+name));
const attr=(node,key,value)=>walk(node).filter(x=>x.getAttribute(key)===value);
const one=list=>{assert.equal(list.length,1);return list[0];};
const S="independent-device-snapshot",Z="fictive-independent-zone",REV="opaque-definition",
 P="m-presence-report",I="m-presence-input",X="m-lux-zero",L="m-group-light",
 U="m-unknown",V="m-unavailable",N="m-member-no-report",T="m-temperature";
const aliases=[
 [P,"binary_sensor.fictive_presence",["direct"]],[I,"binary_sensor.fictive_input",["effective"]],
 [X,"sensor.fictive_lux",["direct"]],[L,"light.fictive_group",[]],
 [U,"sensor.fictive_unknown",["direct"]],[V,"sensor.fictive_unavailable",["effective"]],
 [N,"switch.fictive_no_report",[]],[T,"sensor.fictive_temperature",["direct"]]
];
function input(empty=false){
  const memberships=empty?[]:aliases.map(([member_id,entity_id,basis])=>({member_id,entity_id,basis}));
  const assignment=(module_id,role,reference_id,member_ids,report_member_id)=>({module_id,role,reference_id,member_ids,report_member_id});
  const definition={zone_id:Z,revision:REV,memberships,module_ids:empty?["m-empty"]:["m-first","m-second"],
    assignments:empty?[]:[
      assignment(null,"presence","ref-presence",[I],P),
      assignment("m-first","light","ref-light",[L],L),
      assignment("m-second","light","ref-light",[L],L),
      assignment("m-first","lux","ref-lux",[X],X),
      assignment("m-second","lux","ref-lux",[X],X),
      assignment("m-second","lux","ref-second-explicit",[U],U)
    ]};
  const r=(member,state,extra={},attrs)=>({snapshot_id:S,
    entity:{entity_id:aliases.find(a=>a[0]===member)[1],state,...(attrs?{attributes:attrs}:{})},...extra});
  const records=empty?[]:[
    r(P,"off",{source_id:"supplied-fictive-presence",reported_at:"2030-02-01T10:00:00Z"}),
    r(I,"on"),r(X,"0",{numeric:0,source_id:"supplied-fictive-lux",reported_at:"2030-02-01T10:00:02Z"},{unit_of_measurement:"lx"}),
    r(L,"on",{brightnessPct:0,source_id:"supplied-fictive-light"}),
    r(U,"unknown",{numeric:0},{unit_of_measurement:"lx"}),r(V,"unavailable"),
    r(T,"-0.00",{numeric:-0,source_id:"supplied-fictive-temperature"},{unit_of_measurement:"°C"})
  ];
  const md=(member_id,extra)=>({snapshot_id:S,member_id,entity_id:aliases.find(a=>a[0]===member_id)[1],
    device_id:null,device_label:null,domain:null,device_class:null,label:null,aliases:[],original_target:null,...extra});
  const metadata=empty?[]:[
    md(X,{device_id:"supplied-device",device_label:"Fiktives Gerät",domain:"sensor",device_class:"illuminance",label:"Gleicher Name"}),
    md(T,{device_id:"supplied-device",device_label:"Fiktives Gerät",domain:"sensor",device_class:"temperature",label:"Gleicher Name"}),
    md(L,{domain:"light",label:"Fiktive Gruppe",original_target:"ordinary-fictive-original-reference",aliases:["Gelieferter Alias"]}),
    md(U,{label:"Keine Kategorie"}),md(V,{domain:"sensor",device_class:null})
  ];
  return {definition,snapshot:{snapshot_id:S,records},entity_metadata:metadata};
}
export function runIndependentDeviceVisual({projectNativeZoneSnapshot:host,projectZoneDeviceInventory:inventory,renderZoneDeviceInventory:render}) {
  let passed=0,failed=0,holds=[];
  const group=(name,fn)=>{try{fn();passed++;console.log("PASS",name);}catch(error){failed++;console.log("FAIL",name,error.name,String(error.message).slice(0,500));}};
  function produce(empty=false){
    const fixture=input(empty),projected=host(fixture.definition,fixture.snapshot);
    const scope={zone_id:fixture.definition.zone_id,revision:fixture.definition.revision,snapshot_id:fixture.snapshot.snapshot_id};
    const value=inventory({zone_projection:projected,scope,membership_aliases:fixture.definition.memberships,entity_metadata:fixture.entity_metadata});
    return {projected,scope,value};
  }
  const base=produce(),empty=produce(true),before=JSON.stringify(base.value);
  function show(value,scope=value.scope){
    const d=doc(),calls=[];
    const root=render(d,value,scope,{stockSnapshotText(report){
      calls.push(report);
      return "reported "+String(report.state)+" "+(report.numeric===null?"non-numeric":Object.is(report.numeric,-0)?"-0":String(report.numeric));
    }});
    return {root,calls,d};
  }
  group("actual aliased Host/W02/Device canonical member and report identities, explicit 0/-0/unknown/unavailable/missing",()=>{
    const {root,calls}=show(base.value);
    assert.equal(root.parentNode,null);assert.equal(root.getAttribute("data-inventory-status"),"supplied");
    assert.equal(cls(root,"member-row").length,aliases.length);
    assert.deepEqual(cls(root,"member-row").map(c=>c.getAttribute("data-member-id")),[X,T,V,L,N,I,P,U]);
    for(const row of base.value.rows){
      const card=one(attr(root,"data-member-id",row.member_id));
      assert.equal(card.getAttribute("data-report-status"),row.report_status);
      assert.equal(row.membership,base.projected.memberships.find(m=>m.id===row.member_id));
      if(row.report!==null)assert.equal(row.report,base.projected.members.find(m=>m.id===row.member_id));
      assert.equal(calls.filter(r=>r===row.report).length,row.report_status==="supplied"?1:0);
    }
    const zero=base.value.rows.find(row=>row.member_id===X).report;
    assert.equal(zero.numeric,0);assert.equal(zero.source_id,"supplied-fictive-lux");assert.equal(zero.reported_at,"2030-02-01T10:00:02Z");
    assert.equal(calls.find(r=>r.id===X),zero);
    assert.equal(one(cls(one(attr(root,"data-member-id",X)),"report-value")).textContent,"reported 0 0");
    assert.equal(one(cls(one(attr(root,"data-member-id",T)),"report-value")).textContent,"reported -0.00 -0");
    for(const [member,status] of [[U,"unknown"],[V,"unavailable"],[N,"not_supplied"]]){
      const row=one(attr(root,"data-member-id",member));assert.equal(row.getAttribute("data-report-status"),status);
      assert.equal(cls(row,"report-value").length,0);
    }
    assert.equal(JSON.stringify(base.value),before);
  });
  group("same label and same device are still two local member identities, group role references never duplicate report or navigate",()=>{
    const {root,d}=show(base.value),group=one(cls(root,"device-group"));
    assert.deepEqual(cls(group,"member-ref").map(n=>n.getAttribute("data-member-ref")).sort(),[T,X].sort());
    assert.equal(cls(group,"member-row").length,0);assert.equal(cls(group,"report-value").length,0);
    assert.equal(one(cls(one(attr(root,"data-member-id",X)),"member-title")).textContent,"Gleicher Name");
    assert.equal(one(cls(one(attr(root,"data-member-id",T)),"member-title")).textContent,"Gleicher Name");
    const l=one(attr(root,"data-member-id",L));
    assert.equal(one(cls(l,"device-id")).textContent,"Geräte-ID: nicht angegeben");
    assert.equal(one(cls(l,"original-target")).textContent,"Original-Ziel (nur Referenz): ordinary-fictive-original-reference");
    const u=one(attr(root,"data-member-id",U));
    assert.equal(one(cls(u,"category")).textContent,"Domäne: nicht angegeben");
    const roles=cls(root,"role-group");
    assert.equal(roles.filter(r=>r.getAttribute("data-role")==="presence").length,1);
    const p=roles.find(r=>r.getAttribute("data-role")==="presence");
    assert.ok(p.textContent.includes("Designiertes meldendes Mitglied: "+P));
    assert.ok(cls(p,"member-ref").some(n=>n.getAttribute("data-member-ref")===I));
    const ambiguous=one(roles.filter(r=>r.getAttribute("data-binding-status")==="ambiguous"));
    assert.equal(cls(ambiguous,"declared-reference").length,2);
    assert.equal(one(cls(ambiguous,"selected-reference")).textContent,"Ausgewählter Bezug: nicht angegeben");
    assert.ok(d.created.every(n=>!["a","button","input","form","script","iframe"].includes(n.tagName)));
    assert.ok(d.created.every(n=>n.getAttribute("href")===null&&n.getAttribute("onclick")===null));
  });
  group("actual empty declaration retains one zone presence and exactly declared module light/lux absent groups",()=>{
    const {root,calls}=show(empty.value);
    assert.equal(root.getAttribute("data-inventory-status"),"supplied");
    assert.equal(calls.length,0);assert.equal(cls(root,"member-row").length,0);
    const groups=cls(root,"role-group");
    assert.equal(groups.length,3);assert.equal(groups.filter(n=>n.getAttribute("data-role")==="presence").length,1);
    assert.ok(groups.every(n=>n.getAttribute("data-binding-status")==="absent"));
    assert.equal(cls(root,"member-ref").length,0);
  });
  group("actual projection typed revision mismatch and duplicate member remain neutral without formatter",()=>{
    for(const [value,scope] of [[base.value,{...base.scope,revision:1}],
      [{...base.value,rows:[...base.value.rows,base.value.rows[0]]},base.scope]]){
      const {root,calls}=show(value,scope);
      assert.equal(root.getAttribute("data-inventory-status"),"unavailable");
      assert.equal(cls(root,"member-row").length,0);assert.equal(calls.length,0);
    }
  });

  // Deliberately malformed copies of actual ordinary DeviceInventory output:
  // these cases are not valid producer output. The visual validator should
  // not present the internally contradictory record as a qualified inventory.
  function check(name,value){
    try{
      const {root,calls}=show(value);
      if(root.getAttribute("data-inventory-status")==="unavailable"&&calls.length===0&&cls(root,"member-row").length===0){
        passed++;console.log("PASS",name,"neutral");
      }else{
        holds.push(name);
        console.log("HOLD",name,"rendered supplied",JSON.stringify({status:root.getAttribute("data-inventory-status"),rows:cls(root,"member-row").length,formatterCalls:calls.length}));
      }
    }catch(error){
      if(error instanceof TypeError){passed++;console.log("PASS",name,"rejected");}
      else{failed++;console.log("FAIL",name,error.name,String(error.message).slice(0,400));}
    }
  }
  const replaceRow=(id,change)=>({...base.value,rows:base.value.rows.map(row=>row.member_id===id?{...row,...change}:row)});
  check("actual supplied zero falsely labelled unknown",replaceRow(X,{report_status:"unknown"}));
  check("actual unknown report falsely labelled unavailable",replaceRow(U,{report_status:"unavailable"}));
  check("known designated report removed from local member but binding still known",replaceRow(P,{report:null,report_status:"not_supplied"}));
  check("required zonewide presence group omitted from actual empty inventory",{...empty.value,role_groups:empty.value.role_groups.filter(g=>g.role!=="presence")});
  console.log("INDEPENDENT_DEVICE_VISUAL_SUMMARY",JSON.stringify({passed,failed,holds}));
  if(failed||holds.length)process.exitCode=1;
}
