const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/native_brain.js'),'utf8');
const sandbox={module:{exports:{}}};
vm.runInNewContext(source.replace(/^import .*\n/,'').replaceAll('export function','function')+
 '\nmodule.exports={summarizeNativeHistory,drawNativeSensorHistory};',sandbox);
const {summarizeNativeHistory,drawNativeSensorHistory}=sandbox.module.exports;
const reading=(lu,s,unit='°C',attrs={})=>({lu,s:String(s),a:{unit_of_measurement:unit,...attrs}});

test('dense Recorder history preserves real extrema and run boundaries within a display budget',()=>{
 const rows=Array.from({length:10000},(_,i)=>reading(i,i===413?-5:i===8621?75:20));
 rows[3000]=reading(3000,'unavailable');
 rows[6000]=reading(6000,30,'°F');
 const history=summarizeNativeHistory(rows.reverse(),'°C',0,10000);
 assert.equal(history.count,9998);assert.ok(history.samples.length<=256);
 assert.deepEqual([history.lo,history.hi],[-5,75]);
 const seen=Array.from(history.samples,({t,value,run})=>[t,value,run]);
 assert.ok(seen.some(row=>row[0]===413&&row[1]===-5));
 assert.ok(seen.some(row=>row[0]===8621&&row[1]===75));
 assert.deepEqual([...new Set(seen.map(row=>row[2]))],[0,1,2]);
 assert.ok(seen.every(([t,,run],i)=>i===0||t>=seen[i-1][0]&&run>=seen[i-1][2]));
});

test('isolated readings stay isolated even when the display is compressed',()=>{
 const rows=Array.from({length:1000},(_,i)=>reading(i,i%2?25:'unavailable'));
 const {samples,count}=summarizeNativeHistory(rows,'°C',0,1000);
 assert.equal(count,500);assert.ok(samples.length<=256);
 assert.equal(new Set(samples.map(sample=>sample.run)).size,samples.length);
});

test('only compatible, confirmed finite values are plotted; sparse windows keep each sample',()=>{
 const rows=[reading(6,22),reading(4,23,'°C',{restored:true}),reading(1,21),reading(2,'  '),reading(3,27,'°C',{assumed_state:true}),reading(7,'bad')];
 const {samples,count}=summarizeNativeHistory(rows,'°C',0,10);
 assert.equal(count,2);assert.deepEqual(Array.from(samples,({t,value,run})=>[t,value,run]),[[1,21,0],[6,22,1]]);
 assert.equal(summarizeNativeHistory(rows,'°C',0,0),null);
 assert.equal(summarizeNativeHistory(Array(10001),'°C',0,10),null);
});

test('the chart reports compression and never draws zero-height NaN geometry at extreme scales',()=>{
 const node=tag=>({tag,props:{},children:[],setAttribute(key,value){this.props[key]=value},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}});
 const host=node('host');host.ownerDocument={createElementNS:(_,tag)=>node(tag),createElement:node};
 const rows=Array.from({length:1000},(_,i)=>reading(i,i===15?-1e308:1e308));
 rows[500]=reading(500,'unknown');
 drawNativeSensorHistory(host,rows,{unit:'°C',name:'Sensor'},0,1000);
 const [last,svg,caption]=host.children;
 assert.equal(last.children[3].props.datetime,new Date(999000).toISOString());
 assert.ok(svg.children.filter(item=>item.tag==='circle').length<=256);
 const d=svg.children.find(item=>item.tag==='path').props.d;
 assert.equal((d.match(/M/g)||[]).length,2);
 assert.doesNotMatch(d,/NaN|Infinity/);
 assert.match(caption.textContent,/Verdichtet: \d+ von 999 Messpunkten angezeigt/);
});

test('readable summary uses the last recorded measurement, not a trailing unavailable event',()=>{
 const node=tag=>({tag,props:{},children:[],setAttribute(key,value){this.props[key]=value},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items}});
 const host=node('host');host.ownerDocument={createElementNS:(_,tag)=>node(tag),createElement:node};
 drawNativeSensorHistory(host,[reading(80,'unavailable'),reading(25,10.25),reading(55,10.75)],
  {unit:'°C',name:'Sensor'},0,100,6);
 const [last,svg,caption]=host.children;
 assert.equal(last.children[1].textContent,'10,75 °C');
 assert.equal(last.children[3].props.datetime,new Date(55000).toISOString());
 assert.match(caption.textContent,/10,25 °C bis 10,75 °C/);
 const dots=svg.children.filter(item=>item.tag==='circle');
 assert.match(dots.at(-1).children[0].textContent,/10,75 °C$/);
});
