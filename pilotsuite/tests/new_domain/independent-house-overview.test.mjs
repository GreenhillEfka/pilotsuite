import assert from "node:assert/strict";
const H="ps-house-overview";
class E{
  constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.className="";this.parentNode=null;this.children=[];this.attrs=new Map();this.ownText="";}
  set textContent(value){assert.equal(typeof value,"string");for(const child of this.children)child.parentNode=null;this.children=[];this.ownText=value;}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join("");}
  setAttribute(name,value){assert.equal(typeof value,"string");this.attrs.set(name,value);}
  getAttribute(name){return this.attrs.get(name)??null;}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);assert.equal(node.ownerDocument,this.ownerDocument);node.parentNode=this;this.children.push(node);}}
}
function documentFixture(){const doc={created:[],createElement(tag){const n=new E(doc,tag);this.created.push(n);return n;}};return doc;}
const walk=node=>[node,...node.children.flatMap(walk)];
const same=(rows)=>{assert.equal(rows.length,1);return rows[0];};
const clazz=(node,name)=>walk(node).filter(x=>x.className.split(" ").includes(H+"__"+name));
const attr=(node,key,value)=>walk(node).filter(x=>x.getAttribute(key)===value);
const field=(node,label)=>same(walk(node).filter(x=>x.children.length===2&&x.children[0].tagName==="dt"&&x.children[0].textContent===label)).children[1].textContent;
const zoneCard=(node,id)=>same(clazz(node,"zone").filter(x=>x.getAttribute("data-zone-id")===id));
const memberRow=(node,id)=>same(attr(node,"data-member-id",id));
const moduleRole=(node,role)=>same(attr(same(attr(node,"data-module-id","m")),"data-role",role));

const S="independent-fictive-snapshot",P="presence-shared-member",X="lux-shared-member",
  L="light-shared-member",U="unavailable-sensor-member",N="membership-without-state";
const ids=[P,X,L,U,N];

function buildInput(zone_id,revision,{presence="off",numeric=0,light="on",missing=false,declarePresence=true}={}){
  const m=(id,state,extra={})=>({id,snapshot_id:S,state,...extra});
  const bind=(module_id,role,reference_id,member_ids,report_member_id)=>({zone_id,revision,module_id,role,reference_id,member_ids,report_member_id});
  const memberships=ids.map((id,i)=>({id,basis:i%2?["effective"]:["direct"]}));
  let members=[m(P,presence),m(L,light,{brightnessPct:20}),m(X,"0",{numeric,unit:"lx"}),m(U,"unavailable",{numeric:0,unit:"lx"})];
  if(missing)members=members.filter(row=>row.id===U);
  const assignments=[bind("m","light","ref-L",[L],L),bind("m","lux","ref-X",[X],X)];
  if(declarePresence)assignments.push(bind(null,"presence","ref-P",[P],P));
  return {zoneSnapshot:{zone_id,revision,snapshot_id:S,memberships,members,
    modules:[{zone_id,revision,module_id:"m"}],assignments}};
}
const scope=view=>({zone_id:view.projection.zone_id,revision:view.projection.revision,snapshot_id:view.projection.snapshot_id});
const before=view=>({element:view.element,text:view.element.textContent,parent:view.element.parentNode});

export function runIndependentHouseOverview({composeZoneModuleView:compose,composeAppReadView:app,renderHouseOverview:render}){
  let passed=0,failed=0,holds=[];
  const group=(name,fn)=>{try{fn();passed++;console.log("PASS",name);}catch(error){failed++;console.log("FAIL",name,error.name,String(error.message).slice(0,500));}};
  function zone(id,rev,opts){
    const doc=documentFixture();
    return compose(doc,buildInput(id,rev,opts),{stockSnapshotText(member){
      return member.numeric===null?"reported "+member.state:(Object.is(member.numeric,-0)?"-0":String(member.numeric))+" "+member.unit;
    }});
  }
  function appWith(views,extra={}){
    return app({snapshot_id:S,zoneViews:views,...extra});
  }
  function show(value){
    const original=value.zoneViews.map(before),doc=documentFixture(),formatted=[];
    const root=render(doc,value,{stockSnapshotText(report){
      assert.equal(report,value.houseState.members.find(member=>member.id===report.id).report.value);
      assert.ok(!formatted.includes(report));formatted.push(report);
      return "report:"+report.id+":"+(report.numeric===null?String(report.state):(Object.is(report.numeric,-0)?"-0":String(report.numeric))+" "+report.unit);
    }});
    assert.equal(root.parentNode,null);
    value.zoneViews.forEach((v,i)=>{assert.equal(v.element,original[i].element);assert.equal(v.element.textContent,original[i].text);assert.equal(v.element.parentNode,original[i].parent);});
    return {root,formatted,doc};
  }
  const a=zone("independent-zone-a",2,{presence:"off",numeric:-0});
  const b=zone("independent-zone-b","2",{presence:"on",numeric:0});
  const c=zone("independent-zone-c",3,{missing:true});
  const conflict=appWith([c,b,a]);

  group("three actual W02/composed zones: signed-zero conflict, presence conflict, missing local data no borrowing",()=>{
    const {root,formatted}=show(conflict);
    assert.equal(field(root,"Deklarierte Zonen"),"3");
    assert.equal(field(root,"Eindeutige Mitglieder"),String(ids.length));
    assert.equal(field(root,"In mehreren Zonen zugeordnete Mitglieder"),String(ids.length));
    assert.equal(memberRow(root,P).getAttribute("data-report-status"),"conflicting_reports");
    assert.equal(memberRow(root,X).getAttribute("data-report-status"),"conflicting_reports");
    assert.equal(memberRow(root,N).getAttribute("data-report-status"),"not_supplied");
    assert.equal(clazz(memberRow(root,N),"member-value").length,0);
    assert.equal(same(clazz(memberRow(root,U),"member-value")).textContent,"Nicht verfügbar");
    assert.deepEqual(formatted.map(m=>m.id),[L]);
    for(const z of [a,b,c])assert.equal(field(zoneCard(root,z.projection.zone_id),"Anwesenheitsmeldung im Überblick"),"Keine eindeutige Anwesenheitsmeldung");
    assert.equal(field(zoneCard(root,a.projection.zone_id),"Lokal bereitgestellte Meldung (nicht eindeutig im Überblick)"),"Keine Anwesenheit gemeldet (Aus)");
    assert.equal(field(zoneCard(root,b.projection.zone_id),"Lokal bereitgestellte Meldung (nicht eindeutig im Überblick)"),"Anwesenheit gemeldet (Ein)");
    const cc=zoneCard(root,c.projection.zone_id);
    assert.equal(moduleRole(cc,"light").getAttribute("data-role-status"),"unavailable");
    assert.equal(moduleRole(cc,"lux").getAttribute("data-role-status"),"unavailable");
    assert.equal(clazz(moduleRole(cc,"light"),"role-value").length,0);
    assert.equal(clazz(moduleRole(cc,"lux"),"role-value").length,0);
    assert.equal(same(clazz(moduleRole(zoneCard(root,a.projection.zone_id),"lux"),"role-value")).textContent,"Widersprüchliche gemeinsame Meldungen");
  });

  group("actual identical signed zero globally formatted once, local missing remains unavailable",()=>{
    const d=zone("independent-zone-d","revision-string",{numeric:-0});
    const {root,formatted}=show(appWith([d,a,c]));
    const shared=formatted.find(m=>m.id===X);assert.ok(Object.is(shared.numeric,-0));
    assert.equal(formatted.filter(m=>m.id===X).length,1);
    assert.equal(same(clazz(memberRow(root,X),"member-value")).textContent,"report:"+X+":-0 lx");
    for(const v of [d,a])assert.equal(same(clazz(moduleRole(zoneCard(root,v.projection.zone_id),"lux"),"role-value")).textContent,"report:"+X+":-0 lx");
    assert.equal(clazz(moduleRole(zoneCard(root,c.projection.zone_id),"lux"),"role-value").length,0);
    assert.equal(field(zoneCard(root,d.projection.zone_id),"Revision"),"revision-string (Text)");
  });

  const absentZone=zone("independent-zone-no-presence",4,{presence:"on",declarePresence:false});
  const absent=appWith([absentZone]);
  group("actual no declared presence despite an on member stays honestly unknown",()=>{
    const {root}=show(absent),card=zoneCard(root,absentZone.projection.zone_id);
    assert.equal(field(card,"Anwesenheitsbezug"),"Keine Zuordnung deklariert");
    assert.equal(field(card,"Anwesenheitsmeldung im Überblick"),"Keine eindeutige Anwesenheitsmeldung");
    assert.ok(same(clazz(memberRow(root,P),"member-value")).textContent.endsWith(":on"));
  });

  group("actual native association with no local record remains unresolved even when same scene elsewhere exists",()=>{
    const sa=scope(a),sb=scope(b),native_id="scene.fictive-shared";
    const scene={snapshot_id:S,kind:"scene",native_id,native_revision:null,label:"Fiktive Raum-Angabe",
      aliases:["Fiktiver Alias"],reported_state:"unknown",last_activation_at:null,original_target:null};
    const request=(s,records)=>({request_id:"inventory-"+s.zone_id,scope:s,records,
      associations:[{scope:s,kind:"scene",native_id}],rule_links:[]});
    const value=appWith([a,b],{nativeInventoryRequests:[request(sa,[scene]),request(sb,[])]});
    const {root}=show(value),ca=zoneCard(root,sa.zone_id),cb=zoneCard(root,sb.zone_id);
    assert.equal(same(attr(ca,"data-native-id",native_id)).getAttribute("data-native-kind"),"scene");
    assert.equal(field(same(attr(ca,"data-native-id",native_id)),"Gemeldeter Zustand"),"Unbekannt");
    assert.equal(attr(cb,"data-native-id",native_id).length,0);
    assert.ok(same(clazz(cb,"unresolved")).textContent.includes(native_id));
    assert.ok(!cb.textContent.includes(scene.label));assert.ok(!cb.textContent.includes(scene.aliases[0]));
  });

  group("mixed actual zone view typed revision rejects before any detached allocation or formatter",()=>{
    const actual=appWith([a]);
    const other=zone(a.projection.zone_id,"2",{presence:"off",numeric:-0});
    const mixed={...actual,zoneViews:[other]},doc=documentFixture();let calls=0;
    assert.throws(()=>render(doc,mixed,{stockSnapshotText(){calls++;return "never";}}),TypeError);
    assert.equal(doc.created.length,0);assert.equal(calls,0);
  });

  // Targeted ordinary incoherent presentation DTO guard. These are deliberately
  // malformed copies of actual App/House results; they are not valid producer
  // outputs and do not test account/session, acquisition, or access behavior.
  function checkPresenceMismatch(name,actual,zoneId,display_state){
    const mutated={...actual,houseState:{...actual.houseState,zones:actual.houseState.zones.map(z=>
      z.zone_id===zoneId?{...z,reported_presence:{...z.reported_presence,display_state}}:z)}};
    try {
      const {root}=show(mutated);
      const card=zoneCard(root,zoneId);
      const observed=field(card,"Anwesenheitsmeldung im Überblick");
      if(observed==="Keine eindeutige Anwesenheitsmeldung") {
        passed++;console.log("PASS",name,"neutral");
      } else {
        holds.push(name);
        console.log("HOLD",name,"returned definite overview despite contradictory actual-derived row:",JSON.stringify(observed));
      }
    } catch(error) {
      if(error instanceof TypeError){passed++;console.log("PASS",name,"rejected");}
      else {failed++;console.log("FAIL",name,error.name,String(error.message).slice(0,400));}
    }
  }
  checkPresenceMismatch("conflicting global report must not render definite absence",conflict,a.projection.zone_id,"off");
  checkPresenceMismatch("undeclared presence must not render definite presence",absent,absentZone.projection.zone_id,"on");
  console.log("INDEPENDENT_HOUSE_OVERVIEW_SUMMARY",JSON.stringify({passed,failed,holds}));
  if(failed||holds.length)process.exitCode=1;
}
