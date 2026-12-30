import test from 'node:test';
import assert from 'node:assert/strict';
import {actionInput,eventReport,outcome,exchange,startActions} from '../../pilotsuite/web/ha-actions.mjs';

function fixture(){
  const nodes=new Map();
  const el=id=>{
    if(!nodes.has(id))nodes.set(id,Object.assign(new EventTarget(),{isConnected:true,open:true,value:'',children:[],
      focus(){},append(node){this.children.push(node);}}));
    return nodes.get(id);
  };
  const doc=Object.assign(new EventTarget(),{getElementById:id=>el(id.slice(3)),hidden:false,createElement:()=>({})});
  const calls=[];
  const request=async(path,args)=>{
    calls.push([path,args]);
    if(path==='catalog')return {status:'catalog',entities:{'scene.home':{name:'Home',state:'0'}},
      actions:{'scene.turn_on':{fields:['transition']}},can_execute:true,events:{connected:true,count:1,since:0}};
    if(path==='preview')return {status:'preview',action:args,ticket:'one'};
    if(path==='execute')return {status:'completed'};
    throw Error('unlisted');
  };
  const app=startActions(doc,request);
  return {app,el,calls,doc};
}

test('the installed tools require a listed action and JSON objects',()=>{
  const services={'example.my_service':{}};
  assert.deepEqual(actionInput(services,'example.my_service','{}','{"x":0}'),{
    action:'example.my_service',target:{},data:{x:0}});
  for(const name of ['foreign.other','toString','call_service'])assert.throws(()=>actionInput(services,name,'{}','{}'));
  for(const data of ['null','{','[]','7'])assert.throws(()=>actionInput(services,'example.my_service','{}',data));
  return assert.rejects(exchange('arbitrary',{}),/invalid_request/);
});

test('one preview does not execute, repeated confirmation produces one call',async()=>{
  const {app,el,calls}=fixture();
  await app.load();
  el('entity').value='scene.home';el('entity').oninput();el('choose').onclick();
  el('action').value='scene.turn_on';el('action').oninput();
  await el('check').onclick();
  assert.match(el('preview').textContent,/scene\.home/);
  assert.deepEqual(calls.map(x=>x[0]),['catalog','preview']);
  await Promise.all([el('confirm').onclick(),el('confirm').onclick()]);
  assert.deepEqual(calls.at(-1),['execute',{ticket:'one',action:{action:'scene.turn_on',target:{entity_id:'scene.home'},data:{}}}]);
  assert.equal(calls.length,3);
  assert.match(el('notice').textContent,/Gerätewirkung ist offen/);
});

test('edited, closed and hidden proposals never send a command',async()=>{
  for(const loss of ['edit','hide','close','silent']){
    const {app,el,calls,doc}=fixture();
    await app.load();
    el('action').value='scene.turn_on';el('action').oninput();
    await el('check').onclick();
    if(loss==='edit')el('params').oninput();
    if(loss==='silent')el('target').value='{"entity_id":"scene.other"}';
    if(loss==='hide'){doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'));}
    if(loss==='close'){el('tools').open=false;el('tools').dispatchEvent(new Event('toggle'));}
    await el('confirm').onclick();
    assert.deepEqual(calls.map(x=>x[0]),['catalog','preview']);
  }
});
test('event and call summaries do not report a fabricated physical effect',()=>{
  assert.match(eventReport({connected:true,gap:true,since:0,count:2,last:'example'}),/Unterbrechung/);
  assert.match(eventReport({connected:false}),/unterbrochen/);
  assert.match(outcome({status:'uncertain'}),/Kein automatischer/);
  assert.match(outcome({status:'completed',observed:{state:'0'}}),/Zustand 0/);
});
