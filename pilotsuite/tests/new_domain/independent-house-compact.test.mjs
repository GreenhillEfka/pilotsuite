/* Independent actual V12 Host -> W02 -> Composer -> App -> House.
 * Deliberately separate synthetic producer fixtures, no author suite or browser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
const H='ps-house-overview', SNAP='iqa-compact-fictional-snapshot';
const A='iqa-zone-A',B='iqa-zone-B',C='iqa-zone-C';
const TEMP='iqa-shared-temp',LUX='iqa-shared-lux',LIGHT='iqa-shared-light';
const format=r=>'Literal '+r.state+' | '+(r.numeric===null?'null':Object.is(r.numeric,-0)?'-0':String(r.numeric))+' | '+(r.unit??'no unit');
class E{
  constructor(tag,owner){this.tagName=tag;this.ownerDocument=owner;this.className='';this.parentNode=null;this.children=[];this.attrs=new Map();this.ownText='';}
  set textContent(s){assert.equal(typeof s,'string');for(const child of this.children)child.parentNode=null;this.children=[];this.ownText=s;}
  get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
  append(...children){for(const node of children){assert.strictEqual(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
  setAttribute(k,v){assert.equal(typeof v,'string');assert.ok(!k.startsWith('on'));this.attrs.set(k,v);}
  getAttribute(k){return this.attrs.get(k)??null;}
  set innerHTML(_){assert.fail('Only literal labels');}
  addEventListener(){assert.fail('No action or new navigation');}
}
function doc(){
  const d={created:[],createElement(tag){const n=new E(tag,d);d.created.push(n);return n;},querySelector(){assert.fail('No global lookup');}};
  return d;
}
const walk=n=>[n,...n.children.flatMap(walk)],one=(xs,label)=>{assert.equal(xs.length,1,label);return xs[0];};
const cl=(n,k)=>walk(n).filter(x=>x.className.split(' ').includes(H+'__'+k));
const at=(n,k,v)=>walk(n).filter(x=>x.getAttribute(k)===v);
const group=(root,g)=>one(at(root,'data-overview-group',g),g),zone=(root,id)=>one(at(root,'data-zone-id',id),id);
const serial=n=>[n.tagName,n.className,n.ownText,[...n.attrs],n.children.map(serial)];
const pairRows=n=>cl(n,'field').filter(x=>x.children.length===2&&x.children[0].tagName==='dt'&&x.children[1].tagName==='dd');
const field=(n,label)=>one(pairRows(n).filter(x=>x.children[0].textContent===label),label).children[1].textContent;
const scopeOf=(zone_id,revision)=>({zone_id,revision,snapshot_id:SNAP});
const keys=n=>n.map(x=>JSON.stringify(x)).sort();
const role=(n,module,which)=>one(at(one(at(n,'data-module-id',module),module),'data-role',which),which);

export function registerIndependentCompactHouse({host,compose,app,previousOverview,overview}){
  function fixture(zone_id,opts={}){
    const ix=zone_id===A?'a':zone_id===B?'b':'c',revision=zone_id===B?'7':7;
    const sc=scopeOf(zone_id,revision),p='presence-'+ix,r='rh-'+ix,l2='light-second-'+ix;
    const shared=zone_id!==C,tid=shared?TEMP:'local-temp-'+ix,x=shared?LUX:'local-lux-'+ix,l=shared?LIGHT:'local-light-'+ix;
    const nativeArea=shared?'iqa-same-explicit-native-area':'iqa-third-area';
    const entity=id=>'sensor.'+id.replaceAll('-','_');
    const alias=(member_id,basis=['direct'])=>({member_id,entity_id:entity(member_id),basis});
    const assign=(module_id,role,reference_id,member_ids,report_member_id)=>({module_id,role,reference_id,member_ids,report_member_id});
    const mods=opts.noModules?[]:['lighting','only-lux','ambiguous-light','no-light-or-lux','only-light'];
    const d={zone_id,revision,memberships:[alias(l2,['effective']),alias(tid,zone_id===B?['effective']:['direct']),alias(x),alias(p),alias(l),alias(r)],module_ids:mods,
      assignments:[assign(null,'presence','p-ref-'+ix,[p],p),...(opts.noModules?[]:[assign('lighting','light','light-ref',[l],l),assign('lighting','lux','lux-ref',[x],x),
        assign('only-lux','lux','lux-only-ref',[x],x),assign('ambiguous-light','light','amb-a',[l],l),assign('ambiguous-light','light','amb-b',[l2],l2),
        assign('only-light','light','local-light-ref',[l2],l2)])]};
    function report(id,state,unit,number){return {snapshot_id:SNAP,entity:{entity_id:entity(id),state,...(unit!==undefined?{attributes:{unit_of_measurement:unit}}:{})},
      ...(number!==undefined?{numeric:number}:{}),source_id:'iqa-source-'+id,reported_at:'2032-04-04T10:00:00Z'}}
    const s={snapshot_id:SNAP,records:[report(p,opts.presence??'on'),report(l2,'off'),...(!opts.noLight?[report(l,'on')]:[]),
      ...(!opts.noLux?[report(x,'0','lx',0)]:[]),...(!opts.noTemp?[report(tid,opts.tState??'0.0',opts.tUnit??'°C',opts.tNumber??(opts.tState==='unavailable'||opts.tState==='unknown'?undefined:0))]:[]),
      ...(!opts.noRh?[report(r,opts.rState??'0',opts.rUnit??'%',opts.rNumber??(opts.rState==='unavailable'||opts.rState==='unknown'?undefined:0))]:[])]};
    if(opts.anchor!=='omit'){const ae='binary_sensor.iqa_anchor_'+ix;d.presence_anchor_alias={member_id:'anchor-'+ix,entity_id:ae};
      s.presence_anchor_record=opts.anchor===null?null:{snapshot_id:SNAP,entity:{entity_id:ae,state:opts.anchor??'off'}};}
    if(opts.area!=='omit'){
      // Scope and supplied registry identity must remain actual. Two separate
      // fictional zone contexts explicitly refer to the same declared area.
      d.area_measurements={scope:sc,area_id:nativeArea,temperature_entity_id:opts.area==='null-temp'?null:entity(tid),
        ...(opts.area==='no-humidity'?{}:{humidity_entity_id:opts.area==='null-humidity'?null:entity(r)})};
      const meta=(member,kind,registry_id)=>({snapshot_id:SNAP,member_id:member,entity_id:entity(member),registry_id,area_id:nativeArea,domain:'sensor',device_class:kind});
      s.area_measurement_reporter_metadata=[
        ...(opts.area==='null-temp'||opts.area==='unresolved-temp'?[]:[meta(tid,'temperature',shared?'11111111111111111111111111111111':'22222222222222222222222222222222')]),
        ...(opts.area==='no-humidity'||opts.area==='null-humidity'?[]:[meta(r,'humidity',ix==='a'?'33333333333333333333333333333333':ix==='b'?'44444444444444444444444444444444':'55555555555555555555555555555555')])];
    }
    const projection=host(d,s),document=doc(),view=compose(document,projection,{}, {stockSnapshotText:format});
    assert.strictEqual(view.projection,projection);
    return {view,sc};
  }
  const combine=(z,extra={})=>app({snapshot_id:SNAP,zoneViews:z.map(x=>x.view),...extra});
  function render(input,fn){
    const document=doc(),calls=[],before=input.zoneViews.map(x=>({el:x.element,parent:x.element.parentNode,serial:serial(x.element)})),house=JSON.stringify(input.houseState);
    const root=fn(document,input,{stockSnapshotText(r){assert.strictEqual(input.houseState.members.find(m=>m.id===r.id).report.value,r);calls.push(r);return format(r);}});
    assert.equal(root.parentNode,null);assert.strictEqual(root.ownerDocument,document);assert.equal(walk(root).length,new Set(walk(root)).size);
    assert.equal(walk(root).length,document.created.length);
    assert.ok(walk(root).every(n=>!['button','input','a','iframe'].includes(n.tagName)&&n.getAttribute('href')===null));
    assert.equal(JSON.stringify(input.houseState),house);input.zoneViews.forEach((v,i)=>{assert.strictEqual(v.element,before[i].el);assert.strictEqual(v.element.parentNode,before[i].parent);assert.deepEqual(serial(v.element),before[i].serial);});
    return {root,calls};
  }
  function same(input){
    const old=render(input,previousOverview),current=render(input,overview);
    const reports=input.houseState.members.filter(x=>x.report.status==='consistent_supplied'&&x.report.value.state!==null&&
      !['','unknown','unavailable'].includes(x.report.value.state)).map(x=>x.report.value);
    assert.equal(current.calls.length,reports.length);assert.equal(old.calls.length,reports.length);
    reports.forEach((r,i)=>{assert.strictEqual(current.calls[i],r);assert.strictEqual(old.calls[i],r);});
    const all=input.houseState.zones.map(z=>z.zone_id);
    assert.deepEqual(cl(current.root,'zone').map(z=>z.getAttribute('data-zone-id')),all);
    assert.deepEqual(cl(old.root,'zone').map(z=>z.getAttribute('data-zone-id')),all);
    const expectedMembers=input.houseState.members.map(m=>m.id);
    assert.deepEqual(cl(current.root,'member').map(n=>n.getAttribute('data-member-id')),expectedMembers);
    assert.deepEqual(cl(current.root,'member').map(serial),cl(old.root,'member').map(serial));
    assert.equal(new Set(expectedMembers).size,expectedMembers.length);
    for(const z of all){
      const o=zone(old.root,z),n=zone(current.root,z);
      const oldFields=pairRows(o).map(serial),newFields=pairRows(n).filter(x=>x.children[1].className!==H+'__area-reference-setup').map(serial);
      assert.deepEqual(keys(newFields),keys(oldFields),'exact per-zone old fields '+z);
      assert.deepEqual(keys(cl(n,'role-summary').map(serial)),keys(cl(o,'role-summary').map(serial)),'exact roles '+z);
      assert.deepEqual(cl(n,'native').map(serial),cl(o,'native').map(serial),'exact native '+z);
      const moduleIds=cl(n,'module-summary').map(x=>x.getAttribute('data-module-id'));
      assert.deepEqual(moduleIds.slice().sort(),cl(o,'module-summary').map(x=>x.getAttribute('data-module-id')).sort());
      assert.equal(new Set(moduleIds).size,moduleIds.length);
      for(const m of cl(n,'module-summary'))assert.deepEqual(cl(m,'role-summary').map(x=>x.getAttribute('data-role')),['lux','light']);
      const detail=group(n,'zone-details'),primary=group(n,'primary');
      assert.equal(n.children[0].textContent,'Zone '+z);
      assert.equal(detail.tagName,'details');assert.equal(detail.children[0].tagName,'summary');assert.equal(detail.getAttribute('open'),null);
      assert.equal(cl(primary,'presence-role').length,0);assert.equal(cl(primary,'native').length,0);assert.equal(cl(primary,'profile-status').length,0);
    }
    return current;
  }
  test('I1 actual 3 zones with common area reference conflict, shared membership and mixed role hierarchy stay exact',()=>{
    const av=fixture(A,{anchor:'unknown'}),bv=fixture(B,{tState:'-0.00',tNumber:-0,noLight:true,anchor:'off'}),
      cv=fixture(C,{tState:'unavailable',rState:'0',rUnit:'lx',anchor:'omit'});
    const input=combine([cv,bv,av]),{root,calls}=same(input);
    assert.equal(cl(root,'member').filter(x=>x.getAttribute('data-member-id')===TEMP).length,1);
    const global=group(root,'house-members');assert.equal(global.tagName,'details');assert.equal(global.children[0].tagName,'summary');
    assert.equal(field(root,'In mehreren Zonen zugeordnete Mitglieder'),'3');
    for(const z of [A,B]){
      const primary=group(zone(root,z),'primary');
      assert.equal(field(primary,'Raumtemperatur'),'Widersprüchliche Meldungen');
      assert.equal(field(primary,'Raumfeuchte'),'0 %');
      assert.equal(field(primary,'Davon in mehreren Zonen zugeordnet'),'3');
      assert.equal(one(cl(role(primary,'only-lux','lux'),'role-value')).textContent,'Literal 0 | 0 | lx');
      assert.equal(role(primary,'ambiguous-light','light').getAttribute('data-role-status'),'ambiguous');
      assert.equal(cl(role(primary,'ambiguous-light','light'),'role-value').length,0);
      assert.equal(at(primary,'data-module-id','no-light-or-lux').length,0);
      assert.equal(at(group(zone(root,z),'zone-details'),'data-module-id','no-light-or-lux').length,1);
    }
    assert.equal(calls.filter(r=>r.id===TEMP).length,0);
    assert.equal(calls.filter(r=>r.id===LUX).length,1);
    assert.equal(role(group(zone(root,B),'primary'),'lighting','light').getAttribute('data-role-status'),'unavailable');
    assert.equal(cl(role(group(zone(root,B),'primary'),'lighting','light'),'role-value').length,0);
    assert.equal(field(group(zone(root,A),'primary'),'Anwesenheitsmeldung im Überblick (nativer Zonenanker)'),'Native Zonenmeldung unbekannt');
    assert.equal(field(group(zone(root,A),'zone-details'),'Gemeldete Rollenmeldung (separat)'),'Anwesenheit gemeldet (Ein)');
    assert.equal(field(group(zone(root,C),'primary'),'Raumtemperatur'),'Aktuell nicht verfügbar');
    assert.equal(field(group(zone(root,C),'primary'),'Raumfeuchte'),'Meldung oder Einheit ungeeignet');
    assert.equal(field(group(zone(root,C),'primary'),'Anwesenheitsmeldung im Überblick'),'Anwesenheit gemeldet (Ein)');
  });
  test('I2 declared area setup status cross and known zero separate from unavailable and legacy omission',()=>{
    const cases=[
      [{area:'unresolved-temp'},'unresolved','Bezug unklar','temperature'],
      [{area:'null-temp'},'not_configured','Referenz nicht eingerichtet','temperature'],
      [{area:'no-humidity'},'not_declared','Referenz nicht mitgeliefert','relative_humidity'],
      [{area:'null-humidity'},'not_configured','Referenz nicht eingerichtet','relative_humidity']
    ];
    for(const [opts,status,label,kind] of cases){
      const input=combine([fixture(A,opts)]),{root}=same(input),z=zone(root,A),primary=group(z,'primary'),detail=group(z,'zone-details');
      assert.equal(at(primary,'data-area-measurement',kind).length,0);
      const setup=one(at(detail,'data-area-measurement',kind));assert.equal(setup.getAttribute('data-configuration-status'),status);assert.equal(setup.textContent,label);
    }
    const zero=combine([fixture(A,{anchor:null}),fixture(B,{anchor:'unavailable'})]),{root,calls}=same(zero);
    for(const id of [A,B]){
      const primary=group(zone(root,id),'primary');
      assert.equal(field(primary,'Raumtemperatur'),'0.0 °C');
      assert.equal(field(primary,'Raumfeuchte'),'0 %');
    }
    assert.equal(calls.filter(r=>r.id===TEMP).length,1);
    assert.equal(field(group(zone(root,A),'primary'),'Anwesenheitsmeldung im Überblick (nativer Zonenanker)'),'Keine native Zonenmeldung bereitgestellt');
    assert.equal(field(group(zone(root,B),'primary'),'Anwesenheitsmeldung im Überblick (nativer Zonenanker)'),'Native Zonenmeldung nicht verfügbar');
    const legacy=same(combine([fixture(C,{area:'omit',anchor:'omit',noModules:true})])).root;
    assert.equal(cl(legacy,'area-reference-value').length,0);assert.equal(cl(legacy,'area-reference-setup').length,0);
    assert.equal(cl(legacy,'module-summary').length,0);assert.ok(legacy.textContent.includes('Keine Module deklariert.'));
  });
  test('I3 actual native automation, script, unresolved scene, profile and literal original reference only in owned details',()=>{
    const a=fixture(A),b=fixture(B),scope=a.sc;
    const auto={snapshot_id:SNAP,kind:'automation',native_id:'automation.iqa_example',native_revision:'004',label:'<literal> vorhandene Regel',aliases:['alias'],reported_state:'off',enabled:false,original_target:'opaque:existing-native-rule'};
    const script={snapshot_id:SNAP,kind:'script',native_id:'script.iqa_example',native_revision:4,label:'Skript',aliases:[],reported_state:'unknown',original_target:'opaque:existing-native-script'};
    const absent='scene.iqa_missing_descriptor';
    const input=combine([a,b],{nativeInventoryRequests:[{request_id:'iqa-native-list',scope,records:[auto,script],associations:[
      {scope,kind:'automation',native_id:auto.native_id},{scope,kind:'script',native_id:script.native_id},{scope,kind:'scene',native_id:absent}],rule_links:[]}],
      profile_selections:[{scope,selection:null}]});
    const {root}=same(input),detail=group(zone(root,A),'zone-details'),bcard=zone(root,B);
    for(const original of [auto,script]){
      const n=one(at(detail,'data-native-id',original.native_id));
      assert.equal(field(n,'Originalbezug (angegeben)'),original.original_target);
      assert.equal(at(bcard,'data-native-id',original.native_id).length,0);
    }
    assert.ok(detail.textContent.includes(absent+' · Datensatz nicht bereitgestellt'));
    assert.equal(field(detail,'Freiwillige Profilwahl'),'Ausdrücklich kein Profil ausgewählt');
    assert.equal(at(group(zone(root,A),'primary'),'data-native-id',auto.native_id).length,0);
  });
  test('I4 malformed existing scope, canonical member, declared occupancy, area identity and native scope all reject before formatter/DOM',()=>{
    const a=fixture(A),b=fixture(B),scope=a.sc;
    const script={snapshot_id:SNAP,kind:'script',native_id:'script.iqa_reject',native_revision:1,label:'Skript',aliases:[],reported_state:'off',original_target:null};
    const input=combine([a,b],{nativeInventoryRequests:[{request_id:'iqa-scope',scope,records:[script],associations:[{scope,kind:'script',native_id:script.native_id}],rule_links:[]}]});
    const house=input.houseState,zs=house.zones,ms=house.members,first=zs[0],member=ms[0];
    const withH=patch=>({...input,houseState:{...house,...patch}});
    const alterZone=patch=>withH({zones:zs.map((z,i)=>i===0?{...z,...patch}:z)});
    const alterMember=patch=>withH({members:ms.map((z,i)=>i===0?{...z,...patch}:z)});
    const entry=input.nativeInventories.entries[0];
    const changedScript={...entry.result,scripts:entry.result.scripts.map(r=>({...r,reported_state_status:'unknown'}))};
    const cases=[
      withH({snapshot_id:'foreign'}),withH({zones:[...zs,first]}),withH({members:[...ms,member]}),
      {...input,zoneViews:[...input.zoneViews,input.zoneViews[0]]},
      alterZone({revision:'foreign'}),alterZone({snapshot_id:'foreign'}),
      alterZone({native_zone_occupancy:{...first.native_zone_occupancy,display_state:'on'}}),
      alterZone({area_measurements:structuredClone(first.area_measurements)}),
      alterZone({reported_presence:{...first.reported_presence,report_member_id:'invented'}}),
      alterMember({memberships:member.memberships.map((m,i)=>i===0?{...m,revision:'foreign'}:m)}),
      alterMember({report:{...member.report,supplied_in_zone_ids:['foreign']}}),
      {...input,nativeInventories:{...input.nativeInventories,entries:[{...entry,scope:{...entry.scope,revision:'wrong'}}]}},
      {...input,nativeInventories:{...input.nativeInventories,entries:[{...entry,result:changedScript}]}}
    ];
    for(const [i,bad] of cases.entries())for(const fn of [previousOverview,overview]){
      const d=doc();let calls=0;
      assert.throws(()=>fn(d,bad,{stockSnapshotText(){calls++;return 'never'}}),TypeError,'invalid '+i);assert.equal(calls,0,'formatter '+i);assert.equal(d.created.length,0,'DOM '+i);
    }
  });
}
