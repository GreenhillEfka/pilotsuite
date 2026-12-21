const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
(async()=>{
const source=fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/afterrun_review_view.js'));
const {mountExactAfterrunReview}=await import('data:text/javascript;base64,'+source.toString('base64'));
function row(tag){return {tag,children:[],dataset:{},append(...rows){this.children.push(...rows);},replaceChildren(...rows){this.children=rows;}};}
const host=Object.assign(row('main'),{isConnected:true,ownerDocument:{createElement:row}});
const base={anchor:'binary_sensor.room',rule:'automation.rule',helper:'input_number.time',path:'action/0/choose/0/sequence/0'};
const good={entity:base.helper,rule:base.rule,kind:'afterrun_minutes',minutes:10,step_paths:[base.path]};
let rows=[good],current=true,requests=[], pending;
const {request,invalidate}=mountExactAfterrunReview(host,{...base,scope:()=>rows,isCurrent:()=>current,
  readReview:req=>{requests.push(req);return req.candidate===5&&requests.length>1?new Promise(r=>pending=r):{...req,baseline:10};}});
assert.equal(await request(5),true);
assert.equal(host.children.length,1);
const old=request(5);
assert.equal(host.children.length,0);
assert.equal(await request(6),true);
const rendered=host.children[0];
pending({...base,baseline:10,candidate:5});
assert.equal(await old,false);
assert.equal(host.children[0],rendered);
const invalidated=request(5);
invalidate();
pending({...base,baseline:10,candidate:5});
assert.equal(await invalidated,false);
assert.equal(host.children.length,0);
rows=[good,{...good,entity:'input_number.other'}];
assert.equal(await request(6),false);
assert.equal(requests.length,4);
current=false;
assert.equal(await request(6),false);
assert.equal(requests.length,4);
console.log('Afterrun binding: verified DOM projection, evicted stale results, invalidation, ambiguity');
})().catch(err=>{console.error(err);process.exitCode=1;});
