import test from 'node:test';
import assert from 'node:assert/strict';

/* Focused actual existing Host→W02→Composer→App→House presentation.
 * No browser, actual HA records, actions, routes or second application. */
export function registerHouseOverviewCompactDesignTests({host,compose,app,previousOverview,overview}){
  const H='ps-house-overview', SNAP='fictional-overview-snapshot', A='fictitious-reading', B='fictitious-other';
  const P='fictitious-presence-', X='fictitious-shared-lux', L='fictitious-shared-light';
  const T='fictitious-temp-', R='fictitious-rh-';
  class Element{
    constructor(ownerDocument,tagName){Object.assign(this,{ownerDocument,tagName,className:'',children:[],parentNode:null,attrs:new Map(),ownText:''});}
    set textContent(value){assert.equal(typeof value,'string');for(const child of this.children)child.parentNode=null;this.children=[];this.ownText=value;}
    get textContent(){return this.ownText+this.children.map(n=>n.textContent).join('');}
    setAttribute(k,v){assert.equal(typeof v,'string');this.attrs.set(k,v);}
    getAttribute(k){return this.attrs.get(k)??null;}
    append(...nodes){for(const node of nodes){assert.equal(node.ownerDocument,this.ownerDocument);assert.equal(node.parentNode,null);node.parentNode=this;this.children.push(node);}}
    set innerHTML(_){assert.fail('Only literal text.');}
    addEventListener(){assert.fail('The passive overview must not register an action or navigation.');}
  }
  const doc=()=>({created:[],createElement(tag){const n=new Element(this,tag);this.created.push(n);return n;},querySelector(){assert.fail('No document lookup.');}});
  const walk=n=>[n,...n.children.flatMap(walk)],find=(n,p)=>walk(n).filter(p),one=a=>{assert.equal(a.length,1);return a[0];};
  const cls=(n,s)=>find(n,x=>x.className.split(' ').includes(H+'__'+s));
  const attr=(n,k,v)=>find(n,x=>x.getAttribute(k)===v);
  const group=(n,v)=>one(attr(n,'data-overview-group',v));
  const card=(n,id)=>one(attr(n,'data-zone-id',id));
  const pairs=n=>find(n,x=>x.tagName==='div'&&x.className===H+'__field'&&x.children.length===2&&x.children[0].tagName==='dt'&&x.children[1].tagName==='dd');
  const field=(n,label)=>one(pairs(n).filter(x=>x.children[0].textContent===label)).children[1].textContent;
  const hasField=(n,label)=>pairs(n).some(x=>x.children[0].textContent===label);
  const role=(n,module,which)=>one(attr(one(attr(n,'data-module-id',module)),'data-role',which));
  const snapshot=(n)=>[n.tagName,n.className,n.ownText,Array.from(n.attrs),n.children.map(snapshot)];
  const format=m=>m.numeric===null?String(m.state):String(m.numeric)+(m.unit?' '+m.unit:'');
  function fixture(zone_id=A,{area='both',tempState='21.5',tempNumeric=21.5,rhState='0',rhNumeric=0,
    missingLux=false,luxState='0',luxNumeric=0,light='on',anchor='on',missingTemp=false,unassigned=true}={}){
    const revision=zone_id===A?7:'definition-b',suffix=zone_id===A?'a':'b',area_id='fictitious-area-'+suffix;
    const p=P+suffix,t=T+suffix,r=R+suffix,entity=id=>'sensor.'+id.replaceAll('-','_');
    const alias=(member_id,entity_id=entity(member_id))=>({member_id,entity_id,basis:['direct']});
    const record=(member,state,extra={})=>({snapshot_id:SNAP,entity:{entity_id:entity(member),state,...(extra.unit?{attributes:{unit_of_measurement:extra.unit}}:{})},
      ...(Object.hasOwn(extra,'numeric')?{numeric:extra.numeric}:{}),...(Object.hasOwn(extra,'brightnessPct')?{brightnessPct:extra.brightnessPct}:{}),
      source_id:'fictitious-source',reported_at:'2030-01-01T10:00:00Z'});
    const assign=(module_id,role,reference_id,member_ids,report_member_id)=>({module_id,role,reference_id,member_ids,report_member_id});
    const d={zone_id,revision,memberships:[alias(p),alias(X),alias(L),alias(t),alias(r)],
      module_ids:['lighting',...(unassigned?['other-module']:[])],
      assignments:[assign(null,'presence','presence-ref-'+suffix,[p],p),assign('lighting','light','shared-light-ref',[L],L),
        assign('lighting','lux','shared-lux-ref',[X],X)]};
    const s={snapshot_id:SNAP,records:[record(p,'off'),...(!missingLux?[record(X,luxState,{numeric:luxNumeric,unit:'lx'})]:[]),record(L,light,{brightnessPct:light==='off'?0:20}),
      ...(!missingTemp?[record(t,tempState,{numeric:tempNumeric,unit:'°C'})]:[]),record(r,rhState,{numeric:rhNumeric,unit:'%'})]};
    if(anchor!==undefined){const ae='binary_sensor.fictitious_anchor_'+suffix;d.presence_anchor_alias={member_id:'fictitious-anchor-'+suffix,entity_id:ae};
      s.presence_anchor_record=anchor===null?null:{snapshot_id:SNAP,entity:{entity_id:ae,state:anchor},source_id:'fictitious-anchor-source',reported_at:'2030-01-01T10:00:00Z'};}
    if(area!=='legacy'){
      d.area_measurements={scope:{zone_id,revision,snapshot_id:SNAP},area_id,temperature_entity_id:entity(t),...(area==='both'?{humidity_entity_id:entity(r)}:area==='nullRH'?{humidity_entity_id:null}:{})};
      const meta=(member,kind,registry_id)=>({snapshot_id:SNAP,member_id:member,entity_id:entity(member),registry_id,area_id,domain:'sensor',device_class:kind});
      s.area_measurement_reporter_metadata=[meta(t,'temperature','000000000000000000000000000000'+(suffix==='a'?'a1':'b1')),
        ...(area==='both'?[meta(r,'humidity','000000000000000000000000000000'+(suffix==='a'?'a2':'b2'))]:[])];
    }
    const projection=host(d,s),document=doc(),view=compose(document,projection,{}, {stockSnapshotText:format});
    assert.strictEqual(view.projection,projection);
    return {view,document};
  }
  const makeApp=(zones,extra={})=>app({snapshot_id:SNAP,zoneViews:zones.map(x=>x.view),...extra});
  function render(input,which=overview){
    const d=doc(),calls=[],node=which(d,input,{stockSnapshotText:m=>{assert.strictEqual(input.houseState.members.find(x=>x.id===m.id).report.value,m);calls.push(m);return format(m);}});
    assert.equal(node.parentNode,null);assert.strictEqual(node.ownerDocument,d);
    return {d,calls,node};
  }
  function facts(root){
    // Exact supplied facts, not old placement or new disclosure captions.
    const all=pairs(root).map(row=>[row.children[0].textContent,row.children[1].textContent,row.children[1].className,Array.from(row.children[1].attrs)]);
    const roles=find(root,n=>n.className===H+'__role-summary').map(n=>snapshot(n));
    const native=cls(root,'native').map(n=>snapshot(n));
    const members=cls(root,'member').map(n=>snapshot(n));
    const sort=a=>a.map(v=>JSON.stringify(v)).sort();
    return {fields:sort(all),roles:sort(roles),native:sort(native),members:sort(members)};
  }
  function unchangedFacts(input,{newSetupCount=0}={}){
    const before=JSON.stringify(input.houseState),viewBefore=input.zoneViews.map(x=>[x.element,x.element.parentNode,snapshot(x.element)]);
    const old=render(input,previousOverview),current=render(input);
    assert.deepEqual(current.calls,old.calls);
    current.calls.forEach((v,i)=>assert.strictEqual(v,old.calls[i]));
    const a=facts(old.node),b=facts(current.node);
    assert.deepEqual(b.roles,a.roles);assert.deepEqual(b.native,a.native);assert.deepEqual(b.members,a.members);
    const setup=b.fields.filter(v=>JSON.parse(v)[2]===H+'__area-reference-setup');
    assert.equal(setup.length,newSetupCount);
    assert.deepEqual(b.fields.filter(v=>!setup.includes(v)),a.fields);
    assert.equal(JSON.stringify(input.houseState),before);
    input.zoneViews.forEach((v,i)=>{assert.strictEqual(v.element,viewBefore[i][0]);assert.strictEqual(v.element.parentNode,viewBefore[i][1]);assert.deepEqual(snapshot(v.element),viewBefore[i][2]);});
    return current;
  }
  test('Design H1: actual same two zones, native presence and room metrics first, actual Lux zero, deliberate no secondary navigation',()=>{
    const input=makeApp([fixture(A),fixture(B)]),{node,calls}=unchangedFacts(input);
    assert.equal(node.getAttribute('data-overview-layout'),'compact');
    for(const id of [A,B]){
      const z=card(node,id),p=group(z,'primary'),m=group(p,'metrics'),detail=group(z,'zone-details'),lighting=group(p,'lighting');
      assert.deepEqual(z.children.map(v=>v.tagName),['h3','section','details']);
      assert.equal(z.children[0].textContent,'Zone '+id);
      assert.equal(detail.children[0].tagName,'summary');assert.equal(detail.getAttribute('open'),null);
      assert.equal(field(m,'Anwesenheitsmeldung im Überblick (nativer Zonenanker)'),'Anwesenheit gemeldet (Ein)');
      assert.equal(field(m,'Raumtemperatur'),'21.5 °C');assert.equal(field(m,'Raumfeuchte'),'0 %');
      assert.equal(field(detail,'Gemeldete Rollenmeldung (separat)'),'Keine Anwesenheit gemeldet (Aus)');
      assert(!hasField(p,'Revision'));assert(hasField(detail,'Revision'));
      assert.equal(field(m,'Deklarierte Mitglieder dieser Zone'),'5');assert.equal(field(m,'Davon in mehreren Zonen zugeordnet'),'2');
      assert.equal(one(cls(role(lighting,'lighting','lux'),'role-value')).textContent,'0 lx');
      assert.deepEqual(attr(lighting,'data-module-id','lighting')[0].children.filter(x=>x.className===H+'__role-summary').map(x=>x.getAttribute('data-role')),['lux','light']);
      assert.equal(attr(p,'data-module-id','other-module').length,0);assert.equal(attr(detail,'data-module-id','other-module').length,1);
    }
    const pool=group(node,'house-members');assert.equal(pool.tagName,'details');assert.equal(pool.children[0].tagName,'summary');
    assert.equal(attr(pool,'data-member-id',X).length,1);assert.equal(attr(pool,'data-member-id',L).length,1);
    assert.equal(calls.filter(x=>x.id===X).length,1);
  });
  test('Design H2: explicit null and declared-but-unavailable are distinct, legacy omit has no replacement metric',()=>{
    const q=makeApp([fixture(A,{area:'nullRH',missingTemp:true,anchor:null})]),{node}=unchangedFacts(q,{newSetupCount:1});
    const z=card(node,A),p=group(z,'primary'),m=group(p,'metrics'),detail=group(z,'zone-details');
    const temperature=one(attr(m,'data-area-measurement','temperature'));assert.equal(temperature.getAttribute('data-configuration-status'),'configured');
    assert.equal(field(m,'Raumtemperatur'),'Aktuell unbekannt');
    assert.equal(field(m,'Anwesenheitsmeldung im Überblick (nativer Zonenanker)'),'Keine native Zonenmeldung bereitgestellt');
    assert.equal(attr(m,'data-area-measurement','relative_humidity').length,0);
    const setup=one(attr(detail,'data-area-measurement','relative_humidity'));assert.equal(setup.getAttribute('data-configuration-status'),'not_configured');
    assert.equal(field(detail,'Raumfeuchte (Referenz)'),'Referenz nicht eingerichtet');
    const legacy=unchangedFacts(makeApp([fixture(B,{area:'legacy'})])).node;
    assert.equal(cls(legacy,'area-reference-value').length,0);assert.equal(cls(legacy,'area-reference-setup').length,0);
  });
  test('Design H3: missing local Lux does not borrow shared value, contradictory actual observations remain neutral',()=>{
    const a=fixture(A),b=fixture(B,{missingLux:true}),result=unchangedFacts(makeApp([a,b])).node;
    assert.equal(one(cls(role(card(result,A),'lighting','lux'),'role-value')).textContent,'0 lx');
    const local=role(card(result,B),'lighting','lux');
    assert.equal(local.getAttribute('data-role-status'),'unavailable');assert.equal(cls(local,'role-value').length,0);
    const conflicting=unchangedFacts(makeApp([a,fixture(B,{luxState:'4',luxNumeric:4})]));
    for(const id of [A,B])assert.equal(one(cls(role(card(conflicting.node,id),'lighting','lux'),'role-value')).textContent,'Widersprüchliche gemeinsame Meldungen');
    assert.equal(conflicting.calls.filter(x=>x.id===X).length,0);
  });
  test('Design H4: native existing scene and voluntary profile stay distinct in scoped details, no duplicated member or action',()=>{
    const a=fixture(A),b=fixture(B),scope={zone_id:A,revision:7,snapshot_id:SNAP};
    const scene={snapshot_id:SNAP,kind:'scene',native_id:'scene.fictitious_reading',native_revision:null,label:'Fiktive Szene',
      aliases:[],reported_state:'on',last_activation_at:'2030-01-01T10:00:00Z',original_target:'opaque:fictitious-original'};
    const input=makeApp([a,b],{nativeInventoryRequests:[{request_id:'fictional-inventory',scope,records:[scene],associations:[{scope,kind:'scene',native_id:scene.native_id}],rule_links:[]}],
      profile_selections:[{scope,selection:{profile_id:'fictitious-choice',label:'Fiktive Auswahl'}}]});
    const {node}=unchangedFacts(input),detail=group(card(node,A),'zone-details');
    const n=one(attr(detail,'data-native-id',scene.native_id));
    assert.equal(field(n,'Originalbezug (angegeben)'),scene.original_target);
    assert.equal(field(n,'Gemeldete letzte Szenenaktivierung'),scene.last_activation_at);
    assert.equal(field(detail,'Ausgewähltes Profil (angegeben)'),'Fiktive Auswahl');
    assert.equal(attr(card(node,B),'data-native-id',scene.native_id).length,0);
    assert.equal(find(node,n=>n.tagName==='button'||n.tagName==='a'||n.tagName==='input').length,0);
  });
  test('Design H5: actual foreign supplied House scope rejected before the existing formatter/DOM',()=>{
    const p=makeApp([fixture(A)]),malformed={...p,houseState:{...p.houseState,zones:p.houseState.zones.map(z=>({...z,snapshot_id:'foreign-fictitious'}))}};
    for(const which of [previousOverview,overview]){
      const d=doc();let calls=0;
      assert.throws(()=>which(d,malformed,{stockSnapshotText(){calls++;return 'never';}}),TypeError);
      assert.equal(calls,0);assert.equal(d.created.length,0);
    }
  });
}
