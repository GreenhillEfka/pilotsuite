import assert from "node:assert/strict";
class E{
  constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.className="";this.parentNode=null;this.children=[];this.attrs=new Map();this.ownText="";}
  set textContent(value){assert.equal(typeof value,"string");for(const child of this.children)child.parentNode=null;this.children=[];this.ownText=value;}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join("");}
  setAttribute(name,value){this.attrs.set(name,value);}
  getAttribute(name){return this.attrs.get(name)??null;}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);assert.equal(node.ownerDocument,this.ownerDocument);node.parentNode=this;this.children.push(node);}}
}
function doc(){const d={created:[],createElement(tag){const n=new E(d,tag);this.created.push(n);return n;}};return d;}
const S="independent-v2-presence-snapshot",P="presence-report",M="other-input";
function fixture(zone_id,revision,state,declared=true){
  const module_id="module-fictive",assignments=[];
  if(declared)assignments.push({zone_id,revision,module_id:null,role:"presence",reference_id:"ref-fictive",member_ids:[M],report_member_id:P});
  const members=[{id:M,snapshot_id:S,state:"on"}];
  if(state!==null)members.push({id:P,snapshot_id:S,state});
  return {zoneSnapshot:{zone_id,revision,snapshot_id:S,memberships:[{id:P,basis:["direct"]},{id:M,basis:["effective"]}],
    members,modules:[{zone_id,revision,module_id}],assignments}};
}
export function runPresenceGuardV2({composeZoneModuleView:compose,composeAppReadView:app,renderHouseOverview:render}) {
  const format=m=>String(m.state);
  const zone=(id,rev,state,declared=true)=>compose(doc(),fixture(id,rev,state,declared),{stockSnapshotText:format});
  const a=zone("zone-a",1,"off"),b=zone("zone-b","1","on"),c=zone("zone-c",2,null),
    d=zone("zone-d",3,"on",false);
  const build=(zones)=>app({snapshot_id:S,zoneViews:zones});
  const conflicting=build([a,b,c]),known=build([b,c]),absent=build([d]);
  const valid=[conflicting,known,absent];
  for(const actual of valid){const r=render(doc(),actual,{stockSnapshotText:format});assert.equal(r.parentNode,null);}
  const specs=[
    [conflicting,"zone-a",{display_state:"off"}],
    [conflicting,"zone-b",{display_state:"on"}],
    [absent,"zone-d",{display_state:"on"}],
    [absent,"zone-d",{supplied_state:"off"}],
    [known,"zone-b",{report_member_id:M}],
    [known,"zone-b",{supplied_in_zone:false}],
    [known,"zone-b",{global_report_status:"conflicting_reports"}],
    [known,"zone-b",{supplied_state:"off",display_state:"off"}],
    [known,"zone-b",{display_state:"off"}],
    [known,"zone-b",{supplied_state:null,display_state:null}],
    [known,"zone-c",{supplied_in_zone:true}],
    [known,"zone-c",{display_state:"off"}],
    [known,"zone-b",{display_state:"unknown"}],
  ];
  for(const [actual,zone_id,delta] of specs){
    const changed={...actual,houseState:{...actual.houseState,zones:actual.houseState.zones.map(z=>
      z.zone_id===zone_id?{...z,reported_presence:{...z.reported_presence,...delta}}:z)}};
    const d=doc();let calls=0;
    assert.throws(()=>render(d,changed,{stockSnapshotText(){calls++;return "must not run";}}),TypeError);
    assert.equal(d.created.length,0);assert.equal(calls,0);
  }
  console.log("PASS V2_PRE_FORMAT_GUARD",JSON.stringify({validActual:valid.length,contradictoryPresenceRows:specs.length,badFormatterCalls:0,badDOMCreated:0}));
}
