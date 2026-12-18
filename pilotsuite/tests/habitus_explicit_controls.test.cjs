const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
test('13 synthetic Habitus anchors keep explicit native on and off in their own zone',async()=>{
  let implementation;
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.isConnected=true;}
    attachShadow(){this.shadowRoot=new Node('root')}
    append(...children){this.children.push(...children)}
    replaceChildren(){this.children=[]}
    setAttribute(){}
    addEventListener(name,fn){this[name]=fn}
    querySelector(tag){return this.querySelectorAll(tag)[0]}
    querySelectorAll(tag){return this.children.flatMap(e=>[...(e.tagName===tag?[e]:[]),...e.querySelectorAll(tag)])}
  }
  const document={createElement(tag){return tag==='ps-zone-action'?new implementation():new Node(tag)}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:Node,document,location:{search:''},URLSearchParams,Intl,
    customElements:{get(){},define(_,element){implementation=element}},
    setTimeout(){return 1},clearTimeout(){}
  });
  const targets=Array.from({length:13},(_,i)=>({anchor:'binary_sensor.test_zone_'+i,entity:'light.test_'+i,name:'Testzone '+i,state:i%2?'on':'off'}));
  const pending=()=>new Promise(resolve=>setImmediate(resolve));
  const calls=[];
  const dashboard=new implementation();
  dashboard.ha={user:{id:'test'},connection:{connected:true,addEventListener(){},removeEventListener(){}},
    async callWS(request){
      calls.push(request);
      const row=targets.find(z=>z.anchor===request.anchor);
      if(request.type.endsWith('/workspace'))return row?{zone:row.name,presence:row.state,members:[row]}:{zones:targets};
      if(request.type.endsWith('/end_status'))return {available:false};
      if(request.type.endsWith('/inspect'))return {zone:row.name,entity:row.entity,name:row.name,value:row.state,revision:'r',reported:'t',
        actions:['turn_on','turn_off']};
      if(request.type.endsWith('/preview'))return {proof:'never-sent'};
      assert.fail('Unexpected (or mutating) call: '+request.type);
    }};
  const byText=(root,txt)=>root.children.find(x=>x.textContent===txt);
  for(const row of targets){
    await dashboard.showWorkspace();
    byText(dashboard.shadowRoot,row.name+' · '+(row.state==='on'?'anwesend':'nicht anwesend')).onclick();
    await pending();
    const details=dashboard.shadowRoot.querySelectorAll('details')
      .find(node=>node.querySelector('summary')?.textContent===row.name);
    assert.ok(details,`Expected exact device in ${row.name}`);
    details.open=true;details.toggle();
    await pending();
    const device=details.children.find(e=>e instanceof implementation);
    for(const [label,action] of [['Einschalten prüfen','turn_on'],['Ausschalten prüfen','turn_off']]){
      byText(device.shadowRoot,label).onclick();
      await pending();
      assert.equal(calls.at(-1).action,action);
      assert.equal(calls.at(-1).entity,row.entity);
      assert.equal(calls.at(-1).anchor,row.anchor);
      assert(byText(device.shadowRoot,'Jetzt bestätigen'));
      byText(device.shadowRoot,'Abbrechen').onclick();
      await pending();
    }
    byText(dashboard.shadowRoot,'Alle Zonen').onclick();
    await pending();
  }
  assert.equal(calls.filter(r=>r.type.endsWith('/preview')).length,26);
  assert.equal(calls.filter(r=>r.type.endsWith('/confirm')).length,0);
});
