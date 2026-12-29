import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDeviceAppearance} from './fixtures/device-grouped-legacy-appearance.mjs';

/* Independent fictional ordinary host + inventory outputs only. */
class El{
  constructor(tagName){this.tagName=tagName;this.className='';this.parentNode=null;this.children=[];this.attributes=new Map();this.ownText='';}
  set textContent(value){this.ownText=String(value);this.children=[];}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(name,value){this.attributes.set(name,String(value));}
  getAttribute(name){return this.attributes.get(name)??null;}
}
const document=()=>({createElement:tag=>new El(tag)});
const walk=node=>[node,...node.children.flatMap(walk)];
const normalize=node=>({tag:node.tagName,cls:node.className,text:node.ownText,
  attributes:Array.from(node.attributes.entries()),children:node.children.map(normalize)});
const scope={zone_id:'qa-device-zone',revision:'qa-rev',snapshot_id:'qa-observation'};
const statusOf=state=>state===undefined?'not_supplied':state===null||state===''||state==='unknown'?'unknown':
  state==='unavailable'?'unavailable':'supplied';
const ids={motion:'qa-member-motion',presence:'qa-member-presence-report',light:'qa-member-light',
  lux:'qa-member-lux',unknown:'qa-member-unknown',aux:'qa-member-aux'};
const entityIds={motion:'binary_sensor.qa_motion',presence:'binary_sensor.qa_group_presence',
  light:'light.qa_group',lux:'sensor.qa_lux',unknown:'sensor.qa_unknown',aux:'sensor.qa_aux'};
const mid=key=>ids[key];
const mod='qa-lighting-module';

export function registerIndependentVisualV2Tests(projectNativeZoneSnapshot,projectZoneDeviceInventory,oldRender,newRender){
  function input(keys,raws,assignments=[],modules=[mod]){
    const memberships=keys.map(key=>({member_id:mid(key),entity_id:entityIds[key],basis:['direct']}));
    const def={zone_id:scope.zone_id,revision:scope.revision,memberships,module_ids:modules,assignments};
    const records=raws.map(([key,state,extra={}])=>{
      const {unit,...other}=extra,entity={entity_id:entityIds[key],state};
      if(unit!==undefined)entity.attributes={unit_of_measurement:unit};
      return {snapshot_id:scope.snapshot_id,entity,source_id:'qa-source-'+key,reported_at:'2034-01-02T03:04:05Z',...other};
    });
    const zone=projectNativeZoneSnapshot(def,{snapshot_id:scope.snapshot_id,records});
    const p=projectZoneDeviceInventory({zone_projection:zone,scope,membership_aliases:def.memberships,entity_metadata:[]});
    return {p,zone};
  }
  const main=[
    {module_id:null,role:'presence',reference_id:'qa-presence-group',member_ids:[mid('motion')],report_member_id:mid('presence')},
    {module_id:mod,role:'light',reference_id:'qa-light-assignment',member_ids:[mid('light')],report_member_id:mid('light')},
    {module_id:mod,role:'lux',reference_id:'qa-lux-assignment',member_ids:[mid('lux')],report_member_id:mid('lux')}
  ];
  const raws=[['motion','on'],['presence','off'],['light','on',{brightnessPct:-0}],
    ['lux','0',{numeric:0,unit:'lx'}],['unknown','unknown',{numeric:0,unit:'lx'}]];
  const keys=Object.keys(ids);
  const base=(raw=raws,roleAssignments=main)=>input(keys,raw,roleAssignments).p;
  const rowOf=(p,key)=>p.rows.find(r=>r.member_id===mid(key));
  function render(fn,p,expected=scope){
    const calls=[];
    const outer=fn(document(),p,expected,{stockSnapshotText(report){
      calls.push(report);
      return 'fictive display '+report.state+' / '+(Object.is(report.numeric,-0)?'-0':String(report.numeric));
    }});
    return {outer,calls};
  }
  function neutral(p,expected=scope){
    const {outer,calls}=render(newRender,p,expected);
    assert.equal(outer.getAttribute('data-inventory-status'),'unavailable');
    assert.equal(calls.length,0);
    assert.equal(walk(outer).filter(n=>n.getAttribute('data-member-id')!==null).length,0);
    assert.equal(walk(outer).filter(n=>n.getAttribute('data-binding-status')!==null).length,0);
    assert.equal(outer.parentNode,null);
  }
  function valid(p){
    const a=render(oldRender,p),b=render(newRender,p);
    assert.equal(a.outer.getAttribute('data-inventory-status'),'supplied');
    assert.equal(b.outer.getAttribute('data-inventory-status'),'supplied');
    assert.deepEqual(normalize(a.outer),normalize(legacyDeviceAppearance(b.outer,a.outer)));
    const supplied=p.rows.filter(row=>row.report_status==='supplied').map(row=>row.report);
    assert.equal(b.calls.length,supplied.length);
    assert.equal(a.calls.length,supplied.length);
    for(let i=0;i<supplied.length;i++){
      assert.strictEqual(a.calls[i],supplied[i]);
      assert.strictEqual(b.calls[i],supplied[i]);
    }
    assert.equal(walk(b.outer).filter(n=>n.getAttribute('data-member-id')!==null).length,p.rows.length);
    assert.equal(b.outer.parentNode,null);
    return b;
  }
  function changedRow(p,key,update){
    return {...p,rows:p.rows.map(r=>r.member_id===mid(key)?{...r,...update}:r)};
  }
  test('actual old four presentation failures independently observed on genuine producer base; V2 all neutral',()=>{
    const p=base();
    const zero=rowOf(p,'lux'),unknown=rowOf(p,'unknown'),presence=rowOf(p,'presence');
    assert.equal(zero.report.numeric,0);assert.equal(zero.report_status,'supplied');
    assert.equal(unknown.report.state,'unknown');assert.equal(unknown.report_status,'unknown');
    assert.equal(p.role_groups.find(g=>g.role==='presence').binding.status,'known');
    assert.equal(presence.report.state,'off');
    const empty=input([],[],[],[]).p;
    const cases=[
      changedRow(p,'lux',{report_status:'unknown'}),
      changedRow(p,'unknown',{report_status:'unavailable'}),
      changedRow(p,'presence',{report:null,report_status:'not_supplied'}),
      {...empty,role_groups:[]}
    ];
    for(const [index,bad] of cases.entries()){
      const prior=render(oldRender,bad);
      assert.equal(prior.outer.getAttribute('data-inventory-status'),'supplied','V1 reproduction '+index);
      if(index===0)assert.equal(prior.calls.includes(zero.report),false);
      if(index===1)assert.ok(walk(prior.outer).some(x=>x.getAttribute('data-member-id')===mid('unknown')&&
        x.getAttribute('data-report-status')==='unavailable'));
      if(index===2)assert.ok(walk(prior.outer).some(x=>x.getAttribute('data-role')==='presence'&&
        x.getAttribute('data-binding-status')==='known'));
      if(index===3)assert.equal(walk(prior.outer).some(x=>x.getAttribute('data-role')==='presence'),false);
      neutral(bad);
    }
    console.log('actual four old ordinary inconsistencies reproduced, four V2 neutral');
  });

  test('actual independent State status matrix; every mismatched existing row label is neutral in V2',()=>{
    const variants=[
      [undefined,{}],[null,{}],['',{}],['unknown',{numeric:0}],['unavailable',{numeric:0}],
      ['on',{brightnessPct:0}],['off',{brightnessPct:-0}],['0',{numeric:0,unit:'lx'}],
      ['-0.00',{numeric:-0,unit:'°C'}],['1e-9999',{numeric:0,unit:'lx'}],['playing',{}],
      ['UNKNOWN',{}],['0.5',{numeric:.5,unit:'lx'}]
    ];
    let n=0,invalid=0;
    for(const [state,extra] of variants){
      const p=input(['aux'],state===undefined?[]:[['aux',state,extra]],[],[]).p;
      const row=p.rows[0];
      assert.equal(row.report_status,statusOf(state));
      const b=valid(p);
      if(state==='-0.00')assert.ok(Object.is(b.calls[0].numeric,-0));
      if(state==='0')assert.ok(Object.is(b.calls[0].numeric,0));
      if(state==='1e-9999')assert.equal(b.calls[0].numeric,null);
      n++;
      for(const report_status of ['supplied','unknown','unavailable','not_supplied']){
        if(report_status===row.report_status)continue;
        neutral({...p,rows:[{...row,report_status}]});invalid++;
      }
    }
    assert.equal(n,13);assert.equal(invalid,39);
    console.log('13 genuine independent status varieties byte-equivalent visual tree; 39 exact mismatch denials');
  });

  test('all three genuine known role reports: missing/unknown/unavailable coherent replacements cannot keep known label',()=>{
    const p=base();
    const known=p.role_groups.filter(g=>g.binding.status==='known');
    assert.equal(known.length,3);
    const supplied=valid(p);
    assert.ok(Object.is(supplied.calls.find(r=>r.id===mid('light')).brightnessPct,-0));
    let n=0;
    for(const g of known){
      const original=p.rows.find(r=>r.member_id===g.binding.report_member_id);
      assert.equal(original.report_status,'supplied');
      for(const [state,report_status] of [[undefined,'not_supplied'],[null,'unknown'],['','unknown'],
        ['unknown','unknown'],['unavailable','unavailable']]){
        const report=state===undefined?null:{...original.report,state,numeric:null,brightnessPct:null};
        const bad={...p,rows:p.rows.map(r=>r===original?{...r,report,report_status}:r)};
        neutral(bad);
        neutral({...bad,rows:bad.rows.slice().reverse()});
        n+=2;
      }
    }
    assert.equal(n,30);
    console.log('30 coherent local known-role report contradictions denied in both row orders');
  });

  test('actual legitimate absent, unknown/unavailable and ambiguous bindings retain exact V1 display and references',()=>{
    const full=base();
    const noReports=base([],main);
    const mixed=base(raws.filter(x=>x[0]!=='presence'),[
      ...main,{module_id:mod,role:'lux',reference_id:'qa-second-lux',member_ids:[mid('unknown')],report_member_id:mid('unknown')}
    ]);
    const absent=base(raws,[]);
    const declaredNoReport=base(raws,[
      {module_id:null,role:'presence',reference_id:'qa-decl-no-report',member_ids:[mid('motion')],report_member_id:null},
      {module_id:mod,role:'light',reference_id:'qa-decl-no-light-report',member_ids:[mid('light')],report_member_id:null}
    ]);
    const empty=input([],[],[],[mod]).p;
    assert.equal(noReports.role_groups.find(g=>g.role==='presence').binding.status,'unavailable');
    assert.equal(mixed.role_groups.find(g=>g.role==='lux').binding.status,'ambiguous');
    assert.ok(absent.role_groups.every(g=>g.binding.status==='absent'));
    assert.equal(declaredNoReport.role_groups.find(g=>g.role==='presence').binding.report_member_id,null);
    for(const p of [full,noReports,mixed,absent,declaredNoReport,empty])valid(p);
    console.log('6 independent actual role/group cases exact V1/V2 tree+formatter identity');
  });

  test('required single zonewide presence group missing even with all other indexes adjusted; duplicates and wrong module denied',()=>{
    const p=base(),empty=input([],[],[],[]).p;
    const rest=p.role_groups.filter(g=>g.role!=='presence'),matched=new Set(rest.flatMap(g=>g.member_ids));
    const absent={...p,role_groups:rest,
      unassigned_role_member_ids:p.rows.filter(r=>!matched.has(r.member_id)).map(r=>r.member_id)};
    const presence=p.role_groups.find(g=>g.role==='presence');
    neutral(absent);
    neutral({...empty,role_groups:[]});
    neutral({...p,role_groups:p.role_groups.concat(presence)});
    neutral({...p,role_groups:p.role_groups.map(g=>g===presence?{...g,module_id:mod}:g)});
    neutral({...empty,role_groups:[]},{...scope,revision:3});
    console.log('5 presence / scope boundary denials before any formatter');
  });
}
