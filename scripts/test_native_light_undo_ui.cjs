const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

let panel;
const timers = new Map();
let next = 0;
const source = fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js'),'utf8');
vm.runInNewContext(source, {
  HTMLElement: class {},
  customElements: { get:()=>false, define:(_, definition)=>{panel=definition;} },
  setTimeout:(fn,delay)=>{timers.set(++next,{fn,delay});return next;},
  clearTimeout:id=>timers.delete(id)
});
const candidate = 'a'.repeat(32);
const proof = {proof:'one-use',action:'turn_off',seconds:10};
function fixture(mode) {
  const panelState = Object.create(panel.prototype);
  const scope = {anchor:'binary_sensor.fixture_zone',entity:'light.fixture_leaf'};
  const d = {entity:scope.entity,name:'Leselampe',zone:'Testzone',value:'on',revision:'r1',context:'ctx-on',actions:['turn_off']};
  const calls = [], reads = [], buttons = new Map();
  const button = (label,run)=>{
    const node={dataset:{},remove(){buttons.delete(label);},run};
    buttons.set(label,node);return node;
  };
  Object.assign(panelState,{seq:0,scope,ha:{user:{id:'test'}},isConnected:true,connection:{},
    draw:(_title,text)=>{buttons.clear();panelState.text=text;return button;},
    inspectOrdinary:async()=>d,
    call:async(op,payload)=>{
      calls.push({op,payload});
      if(mode==='denied')throw Object.assign(Error(),{code:'unavailable'});
      if(mode==='stale'&&op==='confirm')throw Object.assign(Error(),{code:'refused'});
      if(mode==='lost'&&op==='confirm')throw Error();
      return op==='confirm'?{status:'submitted',context:'ctx-off'}:proof;
    }
  });
  const render=panelState.read.bind(panelState);
  const load=(receipt,data)=>render(receipt,data);
  panelState.read=async(...args)=>{reads.push(args);buttons.clear();};
  return {panelState,d,calls,reads,buttons,load};
}
(async()=>{
  for(const mode of ['denied','stale','lost','success','cancel','disconnect','expire','wrong-context']){
    timers.clear();
    const f=fixture(mode);
    await f.load({status:'submitted',context:mode==='wrong-context'?'foreign':'ctx-on',undo_candidate:candidate},{action:'turn_on',revision:'r1'});
    const undo=f.buttons.get('Einschalten rückgängig machen');
    if(mode==='wrong-context'){assert.equal(undo,undefined);continue;}
    await undo.run();
    assert.deepEqual(f.calls.map(x=>x.op),['light_undo_preview']);
    assert.equal(f.calls[0].payload.candidate,candidate);
    assert.equal(f.calls[0].payload.entity,'light.fixture_leaf');
    const confirm=f.buttons.get('Ausschalten bestätigen');
    if(mode==='denied'){assert.equal(confirm,undefined);assert.match(f.reads[0][2],/nicht mehr möglich/);continue;}
    assert.match(f.panelState.text,/Ein → Aus/);
    if(mode==='disconnect'){f.panelState.connection={};await confirm.run();assert.equal(f.calls.length,1);continue;}
    if(mode==='expire'){[...timers.values()].find(x=>x.delay===10000).fn();assert.match(f.reads[0][2],/abgelaufen/);continue;}
    if(mode==='cancel'){f.buttons.get('Abbrechen').run();assert.equal(f.calls.length,1);continue;}
    await confirm.run();await confirm.run();
    assert.deepEqual(f.calls.map(x=>x.op),['light_undo_preview','confirm']);
    assert.equal(f.calls[1].payload.proof,'one-use');
    if(mode==='stale')assert.match(f.reads[0][2],/nicht mehr möglich/);
    if(mode==='lost')assert.match(f.reads[0][2],/Kein erneuter Befehl/);
    if(mode==='success'){assert.equal(f.reads[0][0].context,'ctx-off');assert.equal(f.reads[0][1].action,'turn_off');}
  }
  console.log('native light Undo UI: 8 guarded fixture paths passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
