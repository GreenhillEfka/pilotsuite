import test from 'node:test';
import assert from 'node:assert/strict';

/** Ordinary presentation consistency only, from actual App/House outputs. */
export function registerHousePresenceConsistencyTests({compose,app,render,includeAdditional=true}){
  const SNAP='presence-consistency-fictive-snapshot',P='declared-presence-member',M='declared-source-member';
  class E{
    constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.className='';this.parentNode=null;
      this.children=[];this.attrs={};this.text='';}
    set textContent(v){assert.equal(typeof v,'string');for(const n of this.children)n.parentNode=null;this.children=[];this.text=v;}
    get textContent(){return this.text+this.children.map(n=>n.textContent).join('');}
    setAttribute(k,v){assert.equal(typeof v,'string');this.attrs[k]=v;}
    append(...items){for(const x of items){assert(x instanceof E);assert.equal(x.parentNode,null);x.parentNode=this;this.children.push(x);}}
    set innerHTML(_){throw Error('No markup');}
    addEventListener(){throw Error('No action');}
  }
  const doc=()=>({created:[],createElement(tag){const n=new E(this,tag);this.created.push(n);return n;}});
  const walk=n=>[n,...n.children.flatMap(walk)];
  const only=rows=>{assert.equal(rows.length,1);return rows[0];};
  const field=(n,label)=>only(walk(n).filter(x=>x.tagName==='div'&&x.children.length===2&&x.children[0].tagName==='dt'&&x.children[0].textContent===label)).children[1].textContent;
  const card=(n,z)=>only(walk(n).filter(x=>x.className.split(' ').includes('ps-house-overview__zone')&&x.attrs['data-zone-id']===z));
  const baseline=(zone_id,revision,state,declared=true,missing=false)=>{
    const base={zone_id,revision};
    const zoneSnapshot={...base,snapshot_id:SNAP,memberships:[{id:P,basis:['direct']},{id:M,basis:['effective']}],
      members:[{id:M,snapshot_id:SNAP,state:'on'},...(!missing?[{id:P,snapshot_id:SNAP,state}]:[])],
      modules:[{...base,module_id:'fictive-module'}],assignments:declared?
        [{...base,module_id:null,role:'presence',reference_id:'ref-presence',member_ids:[M],report_member_id:P}]:[]};
    return compose(doc(),{zoneSnapshot},{stockSnapshotText(member){return String(member.state);}});
  };
  const make=views=>app({snapshot_id:SNAP,zoneViews:views});
  const a=baseline('fictive-a',7,'off'),b=baseline('fictive-b','revision-b','on'),
    undeclared=baseline('fictive-no-presence',9,'on',false);
  const conflict=make([a,b]),absent=make([undeclared]),known=make([a]);
  const zoneId=v=>v.projection.zone_id;
  const tamper=(actual,id,changes)=>({...actual,houseState:{...actual.houseState,zones:actual.houseState.zones.map(z=>
    z.zone_id===id?{...z,reported_presence:{...z.reported_presence,...changes}}:z)}});
  function expectReject(actual,id,changes){
    const changed=tamper(actual,id,changes),d=doc();let calls=0;
    let rejected=false;
    try{
      const r=render(d,changed,{stockSnapshotText(m){calls++;return String(m.state);}});
      console.log('ACTUAL_INCONSISTENT_PRESENCE_RESULT',JSON.stringify({id,changes,
        shown:field(card(r,id),'Anwesenheitsmeldung im Überblick'),formatterCalls:calls,created:d.created.length}));
    }catch(error){assert(error instanceof TypeError);rejected=true;}
    assert.equal(rejected,true,'Contradictory supplied House presence summary must reject before rendering.');
    assert.equal(calls,0);assert.equal(d.created.length,0);
  }
  test('P1 actual conflicting shared presence summary cannot be changed to definite off display',()=>{
    assert.equal(conflict.houseState.zones.find(z=>z.zone_id===zoneId(a)).reported_presence.global_report_status,'conflicting_reports');
    expectReject(conflict,zoneId(a),{display_state:'off'});
  });
  test('P2 actual undeclared presence with supplied member on cannot be changed to definite on display',()=>{
    const z=absent.houseState.zones[0];assert.equal(z.presence.status,'absent');assert.equal(z.reported_presence.supplied_state,null);
    expectReject(absent,zoneId(undeclared),{display_state:'on'});
  });
  if(includeAdditional)test('P3 supplied binding/pool consistency only, all valid original display summaries unchanged',()=>{
    for(const changes of [{global_report_status:'consistent_supplied'},{report_member_id:'different-report'},
      {supplied_in_zone:false}])expectReject(conflict,zoneId(a),changes);
    expectReject(absent,zoneId(undeclared),{supplied_state:'on'});
    expectReject(known,zoneId(a),{display_state:'on'});
    expectReject(known,zoneId(a),{display_state:'on',supplied_state:'on'});
    for(const [actual,id,expected] of [[conflict,zoneId(a),'Keine eindeutige Anwesenheitsmeldung'],
      [absent,zoneId(undeclared),'Keine eindeutige Anwesenheitsmeldung'],[known,zoneId(a),'Keine Anwesenheit gemeldet (Aus)']]){
      const root=render(doc(),actual,{stockSnapshotText:m=>String(m.state)});
      assert.equal(field(card(root,id),'Anwesenheitsmeldung im Überblick'),expected);
    }
    const missing=baseline('fictive-missing',10,'off',true,true),actual=make([a,missing]);
    const d=doc(),r=render(d,actual,{stockSnapshotText:m=>String(m.state)});
    assert.equal(field(card(r,zoneId(missing)),'Anwesenheitsmeldung im Überblick'),'Keine eindeutige Anwesenheitsmeldung');
  });
}
