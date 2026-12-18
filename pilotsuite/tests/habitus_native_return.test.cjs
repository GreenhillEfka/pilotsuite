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
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:N,document:{createElement:t=>new N(t)},customElements:{get(){},define(_,element){panel=element}}
  });
  const a=new panel();
  for(const name of ['Habitus-Zonen','Zone','Verbindung getrennt']){
    a.draw(name,'Status');
    const links=a.shadowRoot.children.filter(e=>e.tagName==='a');
    assert.equal(links.length,1);
    assert.equal(links[0].href,'/app/0d79c5e8_pilotsuite');
    assert.equal(links[0].rel,'noreferrer');
    assert.equal(links[0].target,undefined);
    assert.match(links[0].textContent,/Zurück zu PilotSuite/);
  }
  a.embedded={anchor:'test',entity:'light.test'};
  a.draw('Gerät','Status');
  assert.equal(a.shadowRoot.children.filter(e=>e.tagName==='a').length,0);
});