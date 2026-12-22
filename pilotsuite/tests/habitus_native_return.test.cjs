const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
test('native redraws keep one safe return link, not inside embedded controls',()=>{
  let panel;
  class N{
    constructor(tag){this.tagName=tag;this.children=[];this.style={}}
    attachShadow(){this.shadowRoot=new N('shadow')}
    append(...nodes){this.children.push(...nodes)}
    replaceChildren(...nodes){this.children=nodes}
    setAttribute(){}
    addEventListener(){}
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:N,document:{createElement:t=>new N(t)},customElements:{get(){},define(_,element){panel=element}}
  });
  const a=new panel();
  a.ha={panels:{shop:{component_name:'app',url_path:'shop',config:{addon:'other_shop'}},site:{component_name:'app',url_path:'0d79c5e8_pilotsuite',config:{addon:'0d79c5e8_pilotsuite'}}}};
  for(const name of ['Habitus-Zonen','Zone','Verbindung getrennt']){
    a.draw(name,'Status');
    const links=a.shadowRoot.children.filter(e=>e.tagName==='a');
    assert.equal(links.length,1);
    assert.equal(links[0].href,'/0d79c5e8_pilotsuite');
    assert.equal(links[0].rel,'noreferrer');
    assert.equal(links[0].target,undefined);
    assert.match(links[0].textContent,/PilotSuite-Add-on separat öffnen/);
  }
  a.embedded={anchor:'test',entity:'light.test'};
  a.draw('Gerät','Status');
  assert.equal(a.shadowRoot.children.filter(e=>e.tagName==='a').length,0);
});


test('native renderer is the canonical Brain renderer plus an ESM export',()=>{
  const app=fs.readFileSync(path.join(__dirname,'../pilotsuite/web/brain-scene.js'),'utf8');
  const native=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/shared_brain_scene.js'),'utf8');
  assert.equal(native,app+'\nexport {BrainScene,brainZoneColors};\n');
});

test('native transitions communicate one workspace change, never from an inline device panel',()=>{
  let panel;
  class N {
    attachShadow(){this.shadowRoot={addEventListener(){}};}
    dispatchEvent(event){this.events.push(event);}
  }
  class LocalEvent { constructor(type,{detail}){this.type=type;this.detail=detail;} }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:N,CustomEvent:LocalEvent,customElements:{get(){},define(_,element){panel=element}}
  });
  const a=new panel();a.isConnected=true;a.events=[];
  a.setNativeWorkspaceView('zones');a.setNativeWorkspaceView('brain');a.setNativeWorkspaceView('brain');
  a.setNativeWorkspaceView('rules');a.setNativeWorkspaceView('zones');
  assert.deepEqual(a.events.map(e=>e.detail),['brain','rules','zones']);
  assert.ok(a.events.every(e=>e.type==='ps-native-workspace-view'));
  a.embedded={anchor:'test',entity:'light.test'};
  a.setNativeWorkspaceView('brain');
  a.embedded=null;a.isConnected=false;a.setNativeWorkspaceView('zones');
  assert.equal(a.events.length,3);
});
