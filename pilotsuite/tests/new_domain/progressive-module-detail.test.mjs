import assert from 'node:assert/strict';
import test from 'node:test';

/* Presentation-only contract: exact old and new real renderer, actual common
 * native Host/W02 and actual Graph/Parameter/Draft/W08 projectors. All labels,
 * native-like data and fixtures are synthetic. No mount, browser, HA or action. */
export function registerProgressiveModuleDetailTests({render,oldRender,host,rule,parameters,draft,attach,tools,common,w08}){
  const {inertDocument,walk,withClass,withAttr,exactlyOne}=tools;
  const clone=structuredClone, own=Object.hasOwn;
  const cls=(n,k)=>withClass(n,k);
  const scope={...w08.moduleScope};
  const get=(n,k,v)=>exactlyOne(withAttr(n,k,v));
  const tree=n=>[n.tagName,n.className,n.ownText,Array.from(n.attributes.entries()),n.children.map(tree)];
  const parentOf=(n,target)=>walk(n).find(row=>row.children.includes(target))??null;
  const closedAncestor=(n,target)=>{
    for(let p=parentOf(n,target);p;p=parentOf(n,p))if(p.tagName==='details'&&p.getAttribute('open')===null)return p;
    return null;
  };
  const requireVisible=(root,node)=>assert.equal(closedAncestor(root,node),null);
  const fieldRows=n=>cls(n,'ps-module-detail__field').map(row=>[
    row.children[0].textContent,row.children[1].className,row.children[1].textContent
  ]).map(row=>JSON.stringify(row)).sort();
  const originalZone=()=>host(clone(common.definition),clone(common.snapshot));
  function companion(zone,{emptyGraph=false}={}){
    const rule_id='fictional-rule',rule_revision='r-2',label='Fiktive <Regel>';
    const graph=rule({scope:{...scope},rules:emptyGraph?[]:[{scope:{...scope},rule_id,rule_revision,label,
      nodes:[{node_id:'fictional-trigger',kind:'trigger',label:'Eindeutiger fiktiver Auslöser',member_id:null},
        {node_id:'fictional-action',kind:'action',label:'Fiktives Ziel',member_id:null}],
      edges:[{edge_id:'explicit-edge',from_node_id:'fictional-trigger',to_node_id:'fictional-action',label:null}]}],
      evidence:[],coverage:null,proposals:[]});
    const current={scope:{...scope},module_role:'light',bindings:[{scope:{...scope},
      binding_kind:'rule',rule_id,rule_revision,label:'Fiktive konfigurierbare Werte',parameters:[
        {parameter_id:'duration-zero',label:'Fiktive Zeitangabe',kind:'duration',required:true,unit:'s',value:0},
        {parameter_id:'boolean-false',label:'Fiktive Auswahl',kind:'boolean',required:true,value:false},
        {parameter_id:'optional-reference',label:'Optionale Referenz',kind:'reference',required:false}
      ]}]};
    const param=parameters(current);
    const preview=draft({current,changes:[{scope:{...scope},module_role:'light',binding_kind:'rule',
      rule_id,rule_revision,parameter_id:'duration-zero',operation:'set',value:15}]});
    const learning=attach(zone,scope,w08.proposalId,w08.full);
    assert.strictEqual(learning,w08.full);
    return {ruleProjections:[graph],parameterProjections:[param],
      parameterDraftProjections:[preview],learningProjections:[{scope,result:learning}]};
  }
  function show(fn,zone,attachments={}){
    const doc=inertDocument(),calls=[];
    const root=fn(doc,zone,{...attachments,stockSnapshotText(member){
      assert.strictEqual(member,zone.members.find(row=>row.id===member.id));
      calls.push(member);
      return member.numeric===null?'Bericht '+member.state:member.state+' '+member.unit;
    }});
    return {root,calls,doc};
  }
  test('progressive module presentation keeps selected report and parameter values visible, native technical details only',()=>{
    const zone=originalZone();assert.deepEqual(zone,w08.zone);
    const extra=companion(zone),before=JSON.stringify([zone,extra]);
    const old=show(oldRender,zone,extra),fresh=show(render,zone,extra),root=fresh.root;
    assert.equal(JSON.stringify([zone,extra]),before);
    assert.deepEqual(fresh.calls,old.calls);
    for(let i=0;i<fresh.calls.length;i++)assert.strictEqual(fresh.calls[i],old.calls[i]);
    assert.deepEqual(fieldRows(root),fieldRows(old.root),'all existing field values/labels/classes, once');
    assert.equal(withAttr(root,'data-role','presence').length,1);
    const modules=exactlyOne(cls(root,'ps-module-detail__modules'));
    assert.equal(parentOf(root,modules),root);
    const card=get(modules,'data-module-id','lighting');
    assert.equal(parentOf(root,card),modules);assert.equal(card.tagName,'article');
    const param=exactlyOne(cls(card,'ps-module-detail__parameter-projection'));
    assert.equal(parentOf(root,param),card);
    const roles=exactlyOne(cls(card,'ps-module-detail__role-grid'));
    assert.equal(parentOf(root,roles),card);
    assert.ok(roles.getAttribute('style').includes('repeat(auto-fit,minmax(min(100%,14rem),1fr))'));
    assert.ok(roles.getAttribute('style').includes('overflow-wrap:anywhere'));
    assert.equal(roles.children.length,2);
    const lux=get(roles,'data-role','lux');
    const value=exactlyOne(cls(lux,'ps-module-detail__reported-value'));
    assert.match(value.textContent,/^0(?:\.00)? lx$/);
    requireVisible(root,value);
    const roleDetails=get(lux,'data-detail-kind','role-reference');
    assert.ok(roleDetails.textContent.includes('Angegebene Meldungsquelle'));
    assert.ok(!roleDetails.textContent.includes(value.textContent));
    for(const id of ['duration-zero','boolean-false']){
      const p=get(param,'data-parameter-id',id),value=exactlyOne(cls(p,'ps-module-detail__parameter-value'));
      assert.equal(value.textContent,id==='duration-zero'?'0':'false');requireVisible(root,value);
    }
    const graph=exactlyOne(cls(card,'ps-module-detail__rule-references'));
    assert.equal(parentOf(root,graph).getAttribute('data-detail-kind'),'rule-flow');
    assert.ok(card.children.indexOf(param)<card.children.indexOf(parentOf(root,graph)));
    const sameTree=klass=>assert.deepEqual(tree(exactlyOne(cls(root,klass))),tree(exactlyOne(cls(old.root,klass))),klass);
    sameTree('ps-module-detail__rule-references');
    sameTree('ps-module-detail__parameter-draft');
    sameTree('ps-module-detail__learning-history');
    sameTree('ps-module-detail__learning-proposal');
    sameTree('ps-module-detail__learning-later');
    sameTree('ps-module-detail__learning-feedback');
    sameTree('ps-module-detail__learning-limit');
    requireVisible(root,exactlyOne(cls(param,'ps-module-detail__draft-after')));
    const learning=exactlyOne(cls(card,'ps-module-detail__learning'));
    assert.equal(parentOf(root,learning),card);
    assert.ok(get(learning,'data-detail-kind','learning-evidence').textContent.includes('Anzeigebindung (Snapshot)'));
    for(const disclosure of cls(root,'ps-module-detail__disclosure')){
      assert.equal(disclosure.tagName,'details');assert.equal(disclosure.getAttribute('open'),null);
      assert.equal(disclosure.children[0].tagName,'summary');
      assert.ok(disclosure.children[0].textContent.trim());
      assert.ok(disclosure.children[0].getAttribute('style').includes('min-height:44px'));
    }
    assert.equal(walk(root).filter(n=>['button','input','form','a'].includes(n.tagName)).length,0);
  });
  test('progressive neutral role reasons and empty supplied graph remain immediately visible, no fabricated values',()=>{
    const definition=clone(common.definition),snapshot=clone(common.snapshot);
    definition.assignments=definition.assignments.filter(row=>!(row.module_id==='lighting'&&row.role==='lux'));
    snapshot.records=snapshot.records.filter(row=>row.entity.entity_id!=='light.reading');
    const p=host(definition,snapshot);
    const emptyGraph=rule({scope:{...scope},rules:[],evidence:[],coverage:null,proposals:[]});
    const {root}=show(render,p,{ruleProjections:[emptyGraph]}),card=get(root,'data-module-id','lighting');
    for(const [role,status,reason] of [['light','unavailable','REPORT_NOT_SUPPLIED'],['lux','absent','NO_DECLARATION']]){
      const node=get(card,'data-role',role);
      assert.equal(node.getAttribute('data-status'),status);assert.equal(node.getAttribute('data-reason'),reason);
      assert.equal(cls(node,'ps-module-detail__reported-value').length,0);
      requireVisible(root,exactlyOne(cls(node,'ps-module-detail__reason')));
    }
    const neutral=exactlyOne(cls(card,'ps-module-detail__rule-references'));
    assert.equal(parentOf(root,neutral),card);
    requireVisible(root,exactlyOne(cls(neutral,'ps-rule-flow__neutral')));
  });
  test('same native Area measurements supply responsive primary cards, exact zero versus unknown, unavailable and not configured',()=>{
    const nativeT='sensor.fictional_temperature',nativeRH='sensor.fictional_humidity';
    const aliases=[{member_id:'fictitious-t',entity_id:nativeT,basis:['direct']},{member_id:'fictitious-rh',entity_id:nativeRH,basis:['direct']}];
    const area_id='fictitious-area';
    for(const mode of ['zero','unavailable','null','not-supplied']){
      const definition=clone(common.definition),snapshot=clone(common.snapshot);
      definition.memberships.push(...clone(aliases));
      definition.area_measurements={scope:{zone_id:definition.zone_id,revision:definition.revision,snapshot_id:snapshot.snapshot_id},
        area_id,temperature_entity_id:nativeT,humidity_entity_id:mode==='null'?null:nativeRH};
      snapshot.area_measurement_reporter_metadata=aliases.map(({member_id,entity_id},i)=>({
        snapshot_id:snapshot.snapshot_id,member_id,entity_id,registry_id:i?'000000000000000000000000000000f2':'000000000000000000000000000000f1',
        area_id,domain:'sensor',device_class:i?'humidity':'temperature'
      }));
      snapshot.records.push({snapshot_id:snapshot.snapshot_id,entity:{entity_id:nativeT,state:'21.50',attributes:{unit_of_measurement:'°C'}},numeric:21.5});
      if(mode==='zero')snapshot.records.push({snapshot_id:snapshot.snapshot_id,entity:{entity_id:nativeRH,state:'0',attributes:{unit_of_measurement:'%'}},numeric:0});
      if(mode==='unavailable')snapshot.records.push({snapshot_id:snapshot.snapshot_id,entity:{entity_id:nativeRH,state:'unavailable',attributes:{unit_of_measurement:'%'}}});
      const zone=host(definition,snapshot),old=show(oldRender,zone),fresh=show(render,zone);
      const oldArea=exactlyOne(cls(old.root,'ps-module-detail__area-measurements')),area=exactlyOne(cls(fresh.root,'ps-module-detail__area-measurements'));
      for(const row of getRows(area)){
        const prior=get(oldArea,'data-area-measurement',row.getAttribute('data-area-measurement'));
        for(const key of ['data-reference-id','data-configuration-status','data-report-status'])assert.equal(row.getAttribute(key),prior.getAttribute(key));
        const value=exactlyOne(cls(row,'ps-module-detail__area-value'));
        assert.equal(value.textContent,exactlyOne(cls(prior,'ps-module-detail__area-value')).textContent);
        requireVisible(fresh.root,value);
        const reporter=cls(row,'ps-module-detail__area-reporter');
        assert.equal(reporter.length,cls(prior,'ps-module-detail__area-reporter').length);
        if(reporter.length)assert.ok(row.children.indexOf(value)<row.children.indexOf(reporter[0]));
      }
      const rh=get(area,'data-area-measurement','relative_humidity');
      assert.equal(exactlyOne(cls(rh,'ps-module-detail__area-value')).textContent,
        {zero:'0 %',unavailable:'Aktuell nicht verfügbar',null:'Referenz nicht eingerichtet','not-supplied':'Aktuell unbekannt'}[mode]);
    }
    function getRows(section){return cls(section,'ps-module-detail__area-reference');}
  });
}
