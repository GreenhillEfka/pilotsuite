const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
test('13 synthetic Habitus anchors keep explicit native on and off in their own zone',async()=>{
  let implementation;
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.isConnected=true;this.style={};this.dataset={};this.attributes=new Map();}
    // Every actual DOM element exposes its owning document, including the
    // selected workspace's visibility listener lifecycle.
    get ownerDocument(){return document;}
    get classList(){return {add:(...tokens)=>{const classes=new Set((this.className??'').split(/\s+/).filter(Boolean));for(const token of tokens){assert(token&&!/\s/.test(token));classes.add(token)}this.className=[...classes].join(' ')}};}
    attachShadow(){this.shadowRoot=new Node('root');this.shadowRoot.host=this;}
    getRootNode(){let node=this;while(node.parentNode)node=node.parentNode;return node;}
    append(...children){for(const node of children)node.parentNode=this;this.children.push(...children)}
    prepend(...children){for(const node of children)node.parentNode=this;this.children.unshift(...children)}
    before(node){this.parentNode.insertBefore(node,this)}
    insertBefore(elem,next){elem.parentNode=this;this.children.splice(this.children.indexOf(next),0,elem)}
    replaceChildren(){this.children=[]}
    setAttribute(name,value){this.attributes.set(name,String(value))}
    getAttribute(name){return this.attributes.get(name)??null}
    removeAttribute(name){this.attributes.delete(name)}
    addEventListener(name,fn){this[name]=fn}
    querySelector(tag){return this.querySelectorAll(tag)[0]}
    querySelectorAll(tag){return this.children.flatMap(e=>[...((tag.startsWith('.')?(e.className??'').split(' ').includes(tag.slice(1)):tag==='[data-ps-presence-anchor]'?Object.hasOwn(e.dataset,'psPresenceAnchor'):e.tagName===tag)?[e]:[]),...e.querySelectorAll(tag)])}
  }
  const document={visibilityState:'visible',addEventListener(){},removeEventListener(){},createComment(data){const marker=new Node('#comment');marker.nodeType=8;marker.data=data;return marker;},createElement(tag){return tag==='ps-zone-action'?new implementation():new Node(tag)}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:Node,document,location:{search:''},URLSearchParams,Intl,
    // The structural device fixture also records the initial zone timeline read.
    // Real mutation delivery is covered by test_native_timeline_disclosure_browser.cjs.
    MutationObserver:class {observe(){} disconnect(){}},
    customElements:{get(){},define(_,element){implementation=element}},
    setTimeout(){return 1},clearTimeout(){}
  });
  const targets=Array.from({length:13},(_,i)=>({anchor:'binary_sensor.test_zone_'+i,entity:'light.test_'+i,name:'Testzone '+i,state:i%2?'on':'off'}));
  const pending=()=>new Promise(resolve=>setImmediate(resolve));
  const calls=[];
  const proofs=new Map(),reports=new Map();
  const dashboard=new implementation();dashboard.parentNode=document;
  dashboard.ha={user:{id:'test',is_admin:false},states:Object.fromEntries(targets.flatMap(({anchor,entity,state})=>[[anchor,{entity_id:anchor,state,attributes:{}}],[entity,{state}]])),connection:{connected:true,addEventListener(){},removeEventListener(){}},
    async callWS(request){
      calls.push(request);
      const row=targets.find(z=>z.anchor===request.anchor);
      if(request.type.endsWith('/workspace'))return row?{zone:row.name,presence:row.state,members:[row]}:{zones:targets};
      if(request.type.endsWith('/end_status'))return {available:false};
      if(request.type.endsWith('/zone_activity')){assert(row);assert.equal(request.run_proofs,undefined);return {zone:row.anchor,timeline:[],actions:[]};}
      if(request.type.endsWith('/inspect')){
        const report=reports.get(row.entity);
        return {zone:row.name,entity:row.entity,name:row.name,value:report?.value??row.state,revision:'r',reported:'t',
          context:report?.context,actions:['turn_on','turn_off']};
      }
      if(request.type.endsWith('/preview')){
        const proof='fixture-'+calls.length;proofs.set(proof,request);return {proof};
      }
      if(request.type.endsWith('/confirm')){
        const preview=proofs.get(request.proof);assert(preview);proofs.delete(request.proof);
        const context='observed-'+request.proof;
        const state=preview.action==='turn_on'?'on':'off';
        reports.set(preview.entity,{context,value:state});
        dashboard.ha.states[preview.entity]={state,last_updated:context};
        return {context,status:'submitted'};
      }
      assert.fail('Unexpected (or mutating) call: '+request.type);
    }};
  const byText=(root,txt)=>root.children.find(x=>x.textContent===txt);
  for(const row of targets){
    await dashboard.showWorkspace();
    const card=dashboard.shadowRoot.querySelector('.ps-zone-list').querySelectorAll('button')
      .find(node=>node.querySelector('strong')?.textContent===row.name);
    assert.equal(card.querySelector('.ps-zone-presence').textContent,row.state==='on'?'Anwesend':'Nicht anwesend');
    card.onclick();
    await pending();
    const section=dashboard.shadowRoot.querySelectorAll('section').find(node=>node.querySelector('h2')?.textContent==='Licht');
    const device=section?.querySelector('.device-grid')?.children.find(e=>e instanceof implementation);
    assert.ok(device,`Expected exact inline device in ${row.name}`);
    const context=dashboard.shadowRoot.querySelector('.ps-zone-summary');
    const boundary=dashboard.shadowRoot.children.find(node=>node.nodeType===8&&node.data==='primary-zone-controls');
    const root=dashboard.shadowRoot,nav=root.querySelector('.ps-location-nav'),presence=root.querySelector('.ps-zone-presence-first'),mini=root.querySelectorAll('details').find(node=>Object.hasOwn(node.dataset,'psMiniBrain'));
    assert(nav&&presence&&boundary&&context&&mini&&root.children.indexOf(nav)<root.children.indexOf(presence)&&root.children.indexOf(presence)+1===root.children.indexOf(context)&&root.children.indexOf(context)<root.children.indexOf(section)&&root.children.indexOf(section)<root.children.indexOf(boundary)&&root.children.indexOf(boundary)<root.children.indexOf(mini),'actual summary and primary section precede Mini-Brain without moving its control');
    const on=['Einschalten','turn_on'],off=['Ausschalten','turn_off'];
    for(const [label,action] of row.state==='on'?[off,on]:[on,off]){
      const start=calls.length;
      const buttons=device.shadowRoot.querySelectorAll('button');
      assert.deepEqual(buttons.filter(node=>['Einschalten','Ausschalten'].includes(node.textContent)).map(node=>node.textContent),[label]);
      assert.equal(buttons.some(node=>node.textContent==='Zustand neu lesen'),false);
      buttons.find(node=>node.textContent===label).onclick();
      await pending();
      const [preview,confirm,inspect]=calls.slice(start);
      assert.equal(preview.action,action);
      assert.equal(preview.entity,row.entity);
      assert.equal(preview.anchor,row.anchor);
      assert.equal(confirm.type,'pilotsuite_single_action/confirm');
      assert.equal(inspect.entity,row.entity);
      assert(!byText(device.shadowRoot,'Jetzt bestätigen'));
    }
    byText(dashboard.shadowRoot.querySelector('.ps-location-back'),'Alle Zonen').onclick();
    await pending();
  }
  assert.deepEqual(calls.filter(r=>r.type.endsWith('/zone_activity')).map(r=>r.anchor),targets.map(row=>row.anchor));
  assert.deepEqual(calls.filter(r=>r.type.endsWith('/end_status')).map(r=>r.anchor),targets.map(row=>row.anchor));
  assert.equal(calls.filter(r=>r.type.endsWith('/preview')).length,26);
  assert.equal(calls.filter(r=>r.type.endsWith('/confirm')).length,26);
});


// The dashboard identifies an existing original, not the reason why it is
// blocked. The native resolver may refuse a current unknown anchor or a
// conflicting second role-bearing script even when both roles are present.
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
  const source=fs.readFileSync(path.join(__dirname,'../..',file),'utf8');
  const start=source.indexOf('  async zoneEndStatus('),end=source.indexOf('  mountEndAdoption(',start);
  assert(start>=0&&end>start);
  const anchor='binary_sensor.ending_fixture';
  const create=(reply,{admin=false,review=null,denied=false,preview=false,deferStatus=false,deferPreview=false,drawMutation=null}={})=>{
    const make=tag=>({tag,isConnected:true,disabled:false,hidden:false,textContent:'',children:[],ownerDocument:document,parentNode:null,
      getRootNode(){let node=this;while(node.parentNode)node=node.parentNode;return node;},
      append(...xs){for(const x of xs){if(x.parentNode?.children)x.parentNode.children=x.parentNode.children.filter(node=>node!==x);x.parentNode=this;this.children.push(x);}},
      replaceChildren(...xs){for(const x of this.children)x.parentNode=null;this.children=[];this.append(...xs);},
      setAttribute(){},focus(){this.getRootNode().activeElement=this;},remove(){if(this.parentNode?.children)this.parentNode.children=this.parentNode.children.filter(node=>node!==this);this.parentNode=null;this.isConnected=false;}});
    const document={createElement:make,visibilityState:'visible',hidden:false,activeElement:null};
    const slot=make('div'),holder=make('section'),root=make('root'),calls=[],panel=make('ps-zone-action'),socket={};
    panel.parentNode=document;panel.shadowRoot=root;root.host=panel;holder.append(slot);root.append(holder);
    let resolveStatus,resolvePreview,once=drawMutation,serial=0;const timers=new Map();
    const p0=source.indexOf('  async zoneEndPreview('),p1=source.indexOf('  stopDialog(',p0);
    const methods=new Function('document','performance','setTimeout','clearTimeout','return ({'+source.slice(start,end)+','+source.slice(p0,p1)+'});')(
      document,{now:()=>1},fn=>{timers.set(++serial,fn);return serial;},id=>timers.delete(id));
    Object.assign(panel,{seq:1,anchor,room:null,offline:false,dataset:{},ha:{user:{id:'fixture',is_admin:admin},connection:{connected:true,socket}},
      async call(op,args){calls.push([op,args]);if(op==='end_status'){if(denied)throw Error('denied');return deferStatus?new Promise(r=>resolveStatus=()=>r(reply)):reply;}
        if(op==='review_end_adoption'&&review)return review;
        if(preview&&op==='end_preview'){const response={proof:'exact-proof',name:'Original',entity:'script.original'};
          return deferPreview?new Promise(r=>resolvePreview=()=>r(response)):response;}
        if(preview&&op==='confirm')return {status:'submitted'};
        assert.fail('unexpected '+op);},
      draw(){root.replaceChildren();if(once){const fn=once;once=null;fn(panel);}return ()=>{};},
      showWorkspace(){},zoneEndPreview:preview?methods.zoneEndPreview:()=>assert.fail('unexpected execution'),
      mountEndAdoption(){assert.fail('unexpected adoption');},previewEndGrant(){assert.fail('unexpected grant');}});
    const run=()=>methods.zoneEndStatus.call(panel,anchor,slot,1),flush=()=>new Promise(r=>setImmediate(r));
    return {slot,holder,root,panel,document,calls,make,run,flush,releaseStatus:()=>resolveStatus(),releasePreview:()=>resolvePreview()};
  };
  for(const [cause,entity] of [['unknown anchor','script.unknown_anchor'],['off anchor with ambiguous role','script.ambiguous_role']]){
    test(file+' blocked dashboard script does not infer a missing role: '+cause,async()=>{
      const f=create({available:false,dashboard_candidate:{entity,name:'Vorhandenes Skript'}});
      await f.run();
      assert.deepEqual(f.calls,[['end_status',{anchor}]]);
      assert.equal(f.slot.children.length,1);
      assert.equal(f.slot.children[0].tag,'p');
      assert.equal(f.slot.children[0].textContent,
        'Zone beenden: Vorhandenes Skript im Habitus-Dashboard gefunden. Zuordnung oder Ausführungsfreigabe derzeit nicht bestätigt.');
    });
  }
  test(file+' existing zone end status and deliberate admin review retain their distinct meanings',async()=>{
    for(const [reply,expected,tag] of [
      [{available:true},'Zone beenden','button'],
      [{available:false,name:'Original'},'Zone beenden: Keine Ausführungsfreigabe.','p'],
      [{available:false},'Zone beenden: Kein bestätigtes Skript.','p']
    ]){
      const f=create(reply);await f.run();
      assert.deepEqual(f.calls,[['end_status',{anchor}]]);
      assert.equal(f.slot.children.length,1);
      assert.equal(f.slot.children[0].tag,tag);assert.equal(f.slot.children[0].textContent,expected);
    }
    const denied=create(null,{denied:true});await denied.run();
    assert.equal(denied.slot.textContent,'Zone beenden: Status nicht bestätigt.');
    const f=create({available:false,dashboard_candidate:{entity:'script.original',name:'Original'}},
      {admin:true,review:{read_only:true,rows:[{anchor,entity:'script.original',name:'Original',registry_id:'registry-id',status:'explicit_role_not_verified',missing_roles:[]}]}});
    await f.run();assert.deepEqual(f.calls,[['end_status',{anchor}]]);
    const [reason,review,report]=f.slot.children;assert.equal(reason.tag,'p');assert.equal(review.textContent,'Vorhandenes Abschaltskript prüfen');
    await review.onclick();
    assert.deepEqual(f.calls,[['end_status',{anchor}],['review_end_adoption',{anchors:[anchor]}]]);
    assert(report.children.some(node=>node.textContent==='Beide Rollen am Skript vorhanden.'));
    assert(report.children.some(node=>node.textContent==='Native Abschaltrolle oder geladene Skriptidentität nicht bestätigt. Keine Ausführungsfreigabe abgeleitet. Nur Prüfung; kein Skript gestartet, keine Rolle oder Freigabe geändert.'));
  });
  const staleChanges={
    sequence:f=>f.panel.seq++,
    detached:f=>f.slot.isConnected=false,
    slotMoved:f=>{const foreign=f.make('section');f.root.append(foreign);foreign.append(f.slot);},
    hostMoved:f=>{f.panel.parentNode=f.make('foreign');},
    anchor:f=>f.panel.anchor='binary_sensor.other',
    room:f=>f.panel.room='foreign-room',
    actor:f=>f.panel.ha.user={id:'other',is_admin:false},
    role:f=>f.panel.ha.user={id:'fixture',is_admin:true},
    connection:f=>f.panel.ha.connection={connected:true,socket:{}},
    socket:f=>f.panel.ha.connection.socket={},
    disconnected:f=>f.panel.ha.connection.connected=false,
    hidden:f=>f.document.hidden=true
  };
  test(file+' current ordinary or admin availability gives exactly one deliberate preview and one explicit confirm',async()=>{
    for(const admin of [false,true]){
      const f=create({available:true},{admin,preview:true});
      await f.run();const button=f.slot.children[0];assert.equal(button.textContent,'Zone beenden');
      await button.onclick();await f.flush();
      assert.deepEqual(f.calls,[['end_status',{anchor}],['end_preview',{anchor}]]);
      await button.onclick();await f.flush();
      assert.equal(f.calls.filter(([name])=>name==='end_preview').length,1);
      const actions=f.root.children[0],confirm=actions.children.find(node=>node.textContent==='Jetzt bestätigen');
      assert(confirm);assert.equal(f.calls.filter(([name])=>name==='confirm').length,0);
      await confirm.onclick();await confirm.onclick();
      assert.deepEqual(f.calls.filter(([name])=>name==='confirm'),[['confirm',{proof:'exact-proof'}]]);
    }
  });
  test(file+' stale availability response never mounts a button or starts a preview',async()=>{
    for(const [reason,change] of Object.entries(staleChanges)){
      const f=create({available:true},{preview:true,deferStatus:true});
      const job=f.run();change(f);f.releaseStatus();await job;
      assert.deepEqual(f.calls,[['end_status',{anchor}]],reason);
      assert.equal(f.slot.children.length,0,reason);
    }
  });
  test(file+' retained stale available button cannot request a preview, including reparent and observed actor ABA',async()=>{
    for(const [reason,change] of Object.entries({...staleChanges,buttonMoved:f=>{const foreign=f.make('section');f.root.append(foreign);foreign.append(f.slot.children[0]);}})){
      const f=create({available:true},{preview:true});await f.run();
      const button=f.slot.children[0];change(f);await button.onclick();await f.flush();
      assert.deepEqual(f.calls,[['end_status',{anchor}]],reason);
    }
    const f=create({available:true},{preview:true});await f.run();const button=f.slot.children[0],user=f.panel.ha.user;
    f.panel.ha.user={id:'other',is_admin:false};await button.onclick();
    f.panel.ha.user=user;await button.onclick();await f.flush();
    assert.deepEqual(f.calls,[['end_status',{anchor}]],'observed retired status cannot revive');
  });
  test(file+' same captured owner is required after preview draw and at delayed response; no direct preview bypass',async()=>{
    const f=create({available:true},{preview:true,drawMutation:panel=>panel.ha.connection.socket={}});
    await f.run();await f.slot.children[0].onclick();await f.flush();
    assert.deepEqual(f.calls,[['end_status',{anchor}]]);
    const g=create({available:true},{preview:true,deferPreview:true});await g.run();
    const job=g.slot.children[0].onclick();
    assert.equal(g.calls.filter(([name])=>name==='end_preview').length,1);
    g.panel.ha.user={id:'other',is_admin:false};g.releasePreview();await job;await g.flush();
    assert.equal(g.root.children.length,0);assert.equal(g.calls.filter(([name])=>name==='confirm').length,0);
    const h=create({available:true},{preview:true});await h.panel.zoneEndPreview(anchor);
    assert.deepEqual(h.calls,[],'no source witness');
  });
  // The actual setter retires history scope even if start() keeps this
  // same actor/workspace key, physical mount and sequence after role ABA.
  const g0=source.indexOf('    if(this.ha&&(this.ha.user?.id!==hass.user?.id');
  const g1=source.indexOf('    if(this.ha&&(this.ha.user?.is_admin!==hass.user?.is_admin',g0);
  assert(g0>=0&&g1>g0);const generationSource=source.slice(g0,g1);
  assert(generationSource.includes('this.historyScopeGeneration=(this.historyScopeGeneration??0)+1;'));
  const updateOwner=new Function('hass',generationSource+'\nthis.ha=hass;');
  const restoreRole=f=>{
    const current=f.panel.ha,seq=f.panel.seq,generation=f.panel.historyScopeGeneration??0;
    updateOwner.call(f.panel,{...current,user:{...current.user,is_admin:!current.user.is_admin}});
    updateOwner.call(f.panel,current);
    assert.equal(f.panel.historyScopeGeneration,generation+2);
    assert.equal(f.panel.seq,seq);assert.equal(f.panel.ha,current);
  };
  test(file+' observed role ABA during availability retires the old response for both roles',async()=>{
    for(const admin of [false,true]){
      const f=create({available:true},{admin,preview:true,deferStatus:true});
      const job=f.run();restoreRole(f);f.releaseStatus();await job;
      assert.deepEqual(f.calls,[['end_status',{anchor}]],String(admin));
      assert.equal(f.slot.children.length,0,String(admin));
    }
  });
  test(file+' observed role ABA retires an unchanged mounted available button for both roles',async()=>{
    for(const admin of [false,true]){
      const f=create({available:true},{admin,preview:true});
      await f.run();const button=f.slot.children[0];restoreRole(f);
      assert.equal(button.parentNode,f.slot);assert.equal(button.isConnected,true);
      await button.onclick();await f.flush();
      assert.deepEqual(f.calls,[['end_status',{anchor}]],String(admin));
    }
  });
  test(file+' observed role ABA during preview retires the delayed response for both roles',async()=>{
    for(const admin of [false,true]){
      const f=create({available:true},{admin,preview:true,deferPreview:true});
      await f.run();const job=f.slot.children[0].onclick();restoreRole(f);
      f.releasePreview();await job;await f.flush();
      assert.deepEqual(f.calls,[['end_status',{anchor}],['end_preview',{anchor}]],String(admin));
      assert.equal(f.root.children.length,0,String(admin));
    }
  });
  test(file+' observed role ABA retires a displayed preview and cannot submit the old proof',async()=>{
    for(const admin of [false,true]){
      const f=create({available:true},{admin,preview:true});
      await f.run();await f.slot.children[0].onclick();await f.flush();
      const actions=f.root.children[0],confirm=actions.children.find(node=>node.textContent==='Jetzt bestätigen');
      assert(confirm);restoreRole(f);assert.equal(actions.parentNode,f.root);
      await confirm.onclick();await f.flush();
      assert.deepEqual(f.calls,[['end_status',{anchor}],['end_preview',{anchor}]],String(admin));
    }
  });
}
