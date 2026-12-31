const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/app.js'),'utf8');
const start=source.indexOf('byId("refresh").addEventListener("click", refresh);');
const end=source.indexOf('// Refresh the display',start);
assert.ok(start>0&&end>start);
function initial(structureOnly,readyState){
  const document=Object.assign(new EventTarget(),{readyState});
  const refreshButton=new EventTarget();
  let requests=0;
  vm.runInNewContext(source.slice(start,end),{
    document,structureOnly,refresh(){},byId:()=>refreshButton,load:async()=>{requests++;},
  });
  return {requests:()=>requests,mount(){
    document.dispatchEvent(new Event('DOMContentLoaded'));
  }};
}
test('An early first selection cannot block the deferred workspace from choosing its first view',()=>{
  for(const readyState of ['loading','interactive']){
    const app=initial(true,readyState);
    assert.equal(app.requests(),0);
    app.mount();
    assert.equal(app.requests(),1);
    app.mount();
    assert.equal(app.requests(),1);
  }
});
test('Non-workspace or already loaded documents keep their immediate single initial read',()=>{
  for(const args of [[false,'interactive'],[true,'complete']]){
    const app=initial(...args);
    assert.equal(app.requests(),1);
    app.mount();
    assert.equal(app.requests(),1);
  }
});
