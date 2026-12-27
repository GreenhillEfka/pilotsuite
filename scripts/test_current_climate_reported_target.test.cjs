'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8'),driver=read('test_app_direct_stock_cockpit_browser.cjs'),
 workspace=read('../pilotsuite/pilotsuite/web/workspace.js'),inventory=read('../pilotsuite/pilotsuite/web/stock-habitus-inventory.js');
const section=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j);};
// Actual unchanged product source: local passive publication has a 1s
// cadence; direct control submit finally draws from the fresh State sooner.
assert(workspace.includes('if(live&&scope())draw();')&&workspace.includes('setInterval(tick,1000)'));
const project=vm.runInNewContext(section(inventory,'const stockDeviceStates=','export function stockBrightnessPct')+';passiveDevice');
const helper=driver.includes('async function waitCurrentClimateReportedTarget(')?vm.runInNewContext(section(driver,'async function waitCurrentClimateReportedTarget(','async function bounded(')+';waitCurrentClimateReportedTarget',{assert}):
 vm.runInNewContext('(async(readings,expected)=>{'+driver.match(/assert\(await readings\.getByText\(String\(expected\)\+\x27 °C\x27,\{exact:true\}\)\.isVisible\(\)\);/)[0]+'})',{assert});
function fixture({deliver=true}={}){
 let temperature=21,rows=[],tick=null,period=null,waits=0;
 const create=vm.runInNewContext(section(workspace,'function createBorrowedStateDelivery(',' function directStockRegistry(')+';createBorrowedStateDelivery',
  {Map,setInterval(fn,ms){tick=fn;period=ms;return 1;},clearInterval(){}});
 const redraw=()=>{rows=project('climate.fixture','heat',{current_temperature:19.5,temperature,hvac_action:'heating'},'°C',true).details.map(x=>[x.label,x.value]);};
 const d=create(()=>true,()=>new Map([['fixture',temperature]]));d.join(()=>true,redraw,()=>{});assert.equal(period,1000);tick();
 const locator=(kind,re=null,parent=null)=>{
  const data=()=>kind==='term'?rows.filter(x=>!re||re.test(x[0])):kind==='adjacent'?parent().filter(x=>!re||re.test(x[1])):kind==='generic'?rows.filter(x=>!re||re.test(x[1])):rows;
  return {locator(selector){if(kind==='readings'){assert.equal(selector,':scope > dt');return locator('term');}assert.equal(kind,'term');assert.equal(selector,'xpath=following-sibling::*[1][self::dd]');return locator('adjacent',null,data);},
   filter({hasText}){assert(hasText instanceof RegExp||Object.prototype.toString.call(hasText)==='[object RegExp]');return locator(kind,hasText,parent);},
   getByText(text,{exact}){assert.equal(exact,true);return locator('generic',new RegExp('^'+text.replace('.','\\.')+'$'));},
   count:async()=>data().length,isVisible:async()=>data().length===1,innerText:async()=>{assert.equal(data().length,1);return data()[0][1];},
   async waitFor(options){assert.equal(kind,'adjacent');assert.equal(options.state,'visible');assert.equal(options.timeout,2500);waits++;if(!data().length&&deliver)tick();if(data().length!==1)throw Error('reported target not current');}};
 };
 return {readings:locator('readings'),ack(){temperature=21.5;return 'Soll 21,5 °C';},rows:()=>rows,setRows:value=>{rows=value;},waits:()=>waits,stop:()=>d.stop()};
}
test('current acknowledged climate target can precede its paired passive publication, wait for that exact dd only',async()=>{
 const f=fixture();try{assert(f.rows().some(x=>x[0]==='Solltemperatur'&&x[1]==='21 °C'));assert.equal(f.ack(),'Soll 21,5 °C');
  assert(f.rows().some(x=>x[0]==='Solltemperatur'&&x[1]==='21 °C'),'old direct publication until existing scheduled tick');
  await helper(f.readings,21.5);assert.equal(f.waits(),1);assert(f.rows().some(x=>x[0]==='Solltemperatur'&&x[1]==='21.5 °C'));
 }finally{f.stop();}
});
test('same numeric value on wrong term cannot satisfy stale target and missing publication remains RED',async()=>{
 const f=fixture({deliver:false});try{f.ack();f.setRows([['Isttemperatur','21.5 °C'],['Solltemperatur','21 °C']]);
  await assert.rejects(helper(f.readings,21.5));assert.equal(f.waits(),1);
 }finally{f.stop();}
});
test('duplicate target term cannot create an ambiguous paired receipt',async()=>{
 const f=fixture();try{f.ack();f.setRows([['Solltemperatur','21.5 °C'],['Solltemperatur','21 °C']]);await assert.rejects(helper(f.readings,21.5));assert.equal(f.waits(),0);}
 finally{f.stop();}
});
