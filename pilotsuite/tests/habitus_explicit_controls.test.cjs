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
    attachShadow(){this.shadowRoot=new Node('root')}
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
  const dashboard=new implementation();
  dashboard.ha={user:{id:'test'},states:Object.fromEntries(targets.flatMap(({anchor,entity,state})=>[[anchor,{entity_id:anchor,state,attributes:{}}],[entity,{state}]])),connection:{connected:true,addEventListener(){},removeEventListener(){}},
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
    assert(boundary&&context&&dashboard.shadowRoot.children.indexOf(section)<dashboard.shadowRoot.children.indexOf(boundary)&&dashboard.shadowRoot.children.indexOf(boundary)<dashboard.shadowRoot.children.indexOf(context),'actual primary section attaches before passive context without moving its control');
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
  assert.equal(calls.filter(r=>r.type.endsWith('/preview')).length,26);
  assert.equal(calls.filter(r=>r.type.endsWith('/confirm')).length,26);
});
