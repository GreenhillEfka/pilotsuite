const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
test('thermostat mounts inline only after exact fresh membership and supports a cold route',async()=>{
  let panel,configured;
  class N{
    constructor(tag){this.localName=tag;this.children=[];this.isConnected=true;this.dataset={};this.attrs={};}
    attachShadow(){this.shadowRoot=new N('shadow')}
    append(...x){this.children.push(...x)}
    prepend(...x){this.children.unshift(...x)}
    replaceChildren(...x){this.children=x}
    setAttribute(key,value){this.attrs[key]=String(value)}
    getAttribute(key){return this.attrs[key]??null}
    contains(node){return this===node||this.children.some(child=>child?.contains?.(node))}
    addEventListener(){}
    focus(){}
  }
  const haWindow={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
    HTMLElement:N,document:{createElement:t=>new N(t)},window:haWindow,
    customElements:{get(){},define(_,element){panel=element}}
  });
  const a=new panel(),row={entity:'climate.test',name:'Testthermostat',revision:'r1'};
  a.anchor='binary_sensor.test_zone';
  a.seq=1;
  a.ha={config:{unit_system:{temperature:'°C'}}};
  let admitted=true,calls=[];
  a.call=async(op,scope)=>{calls.push({op,scope});
    if(op==='workspace')return {thermostats:admitted?[row]:[]};
    assert.equal(op,'temperature');assert.equal(scope.entity,row.entity);assert.equal(scope.anchor,a.anchor);
    assert.equal(Object.hasOwn(scope,'temperature'),false);
    return {min:8,max:28,value:20,observed:'fixture-observation'};
  };
  a.mountThermostat(a.anchor,row,1,a.shadowRoot);
  const slotAt=index=>a.shadowRoot.children[index].children.find(node=>node.localName==='div');
  const openControl=slot=>slot.children[0].children.find(node=>node.localName==='button'&&node.textContent==='Solltemperatur ändern');
  const slot=slotAt(0);
  assert.equal(slot.children[0].children.filter(node=>node.localName==='button'&&node.hidden).length,2,'no inferred direct step when no exact reported scalar target');
  assert.equal(calls.length,0,'opening availability is not an implicit query');
  await openControl(slot).onclick();
  const editor=slot.children[0];
  assert.equal(editor.className,'ps-climate-editor');
  assert.equal(editor.children[0].localName,'label');
  assert.equal(editor.children[0].children[0].value,20);
  assert.equal(editor.children[2].children[0].textContent,'Solltemperatur übernehmen');
  haWindow.loadCardHelpers=async()=>({createCardElement:opts=>{configured=opts;return new N('hui-tile-card')}});
  a.ha.states={[row.entity]:{state:'heat_cool',attributes:{supported_features:3,target_temp_low:18,target_temp_high:21}}};
  a.mountThermostat(a.anchor,row,1,a.shadowRoot);
  await openControl(slotAt(1)).onclick();
  assert.equal(configured.entity,row.entity);
  assert.equal(configured.features[0].type,'target-temperature');
  admitted=false;
  a.mountThermostat(a.anchor,row,1,a.shadowRoot);
  await openControl(slotAt(2)).onclick();
  assert.match(slotAt(2).children[1].textContent,/derzeit nicht verfügbar/);
  assert.equal(calls.filter(c=>c.op==='temperature').length,1);
});
