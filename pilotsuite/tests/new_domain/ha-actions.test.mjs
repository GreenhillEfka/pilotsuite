import test from 'node:test';
import assert from 'node:assert/strict';
import {actionInput,eventReport,outcome,exchange,startActions} from '../../pilotsuite/web/ha-actions.mjs';

function fixture(override,refresh){
  const nodes=new Map();
  const el=id=>{
    if(!nodes.has(id))nodes.set(id,Object.assign(new EventTarget(),{isConnected:true,open:true,value:'',children:[],
      classList:{toggle(name,on){this[name]=on;}},scrollIntoView(){},
      focus(){doc.activeElement=this;},click(){this.onclick?.();},append(node){this.children.push(node);}}));
    return nodes.get(id);
  };
  const child=()=>({ownerDocument:doc,children:[],
    append(...items){this.children.push(...items);},
    replaceChildren(...items){this.children=items;},
    setAttribute(k,v){this[k]=v;},
    querySelector(tag){return this.children.find(x=>x.tagName===tag);}});
  const doc=Object.assign(new EventTarget(),{getElementById:id=>el(id.slice(3)),hidden:false,
    createElement:tag=>Object.assign(child(),{tagName:tag})});
  Object.assign(el('discovery'),child());
  const calls=[];
  const request=async(path,args)=>{
    calls.push([path,args]);
    if(override){
      const reply=override(path,args);
      if(reply!==undefined)return reply;
    }
    if(path==='catalog')return {status:'catalog',entities:{'scene.home':{name:'Home',state:'0'}},
      actions:{'scene.turn_on':{fields:['transition']}},can_execute:true,events:{connected:true,count:1,since:0}};
    if(path==='preview')return {status:'preview',action:args,ticket:'one'};
    if(path==='execute')return {status:'completed'};
    throw Error('unlisted');
  };
  const app=startActions(doc,request,refresh);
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

function lights(execute){
  const entities={
    'light.a':{name:'Nord',member:'registry:1',state:'off',updated:'2026-03-10T09:00:00Z'},
    'light.b':{name:'Süd',member:'registry:2',state:'off'}
  };
  return fixture(path=>{
    if(path==='catalog')return {status:'catalog',entities,can_execute:true,
      actions:{'light.turn_on':{fields:['brightness_pct']}}};
    if(path==='execute')return execute();
  });
}
const north={entity_id:'light.a',member_id:'registry:1',domain:'light'};
const observation={entity_id:'light.a',member:'registry:1',state:'on',updated:'2026-03-10T09:01:00Z'};
function select(el,id){
  el('entity').value=id;el('entity').oninput();
}
async function prepare(app,el){
  await app.load();
  select(el,'light.a');el('choose').onclick();
  el('action').value='light.turn_on';el('action').oninput();
}

test('the exact observed state survives selecting another entity and returning',async()=>{
  const {app,el,calls}=lights(()=>({status:'completed',observed:observation}));
  await prepare(app,el);
  await el('check').onclick();await el('confirm').onclick();
  assert.match(el('reading').textContent,/\bon\b/);
  select(el,'light.b');assert.match(el('reading').textContent,/Süd.*off/);
  select(el,'light.a');assert.match(el('reading').textContent,/Nord.*\bon\b/);
  assert.deepEqual(calls.map(c=>c[0]),['catalog','preview','execute']);
});

test('selection change discards A and never previews A or a broad empty target for B',async()=>{
  const {app,el,calls}=lights();
  await prepare(app,el);
  await el('check').onclick();
  select(el,'light.b');
  assert.equal(el('confirm').hidden,true);
  await el('confirm').onclick();
  await el('check').onclick();
  assert.deepEqual(calls.map(c=>c[0]),['catalog','preview']);
  el('choose').onclick();await el('check').onclick();
  assert.deepEqual(calls.at(-1),['preview',{action:'light.turn_on',data:{},target:{entity_id:'light.b'}}]);
  el('target').value='{"area_id":"entry"}';el('target').oninput();
  await el('check').onclick();assert.deepEqual(calls.at(-1)[1].target,{area_id:'entry'});
});

test('missing, old or unrelated reports and ambiguous targets retire stale readings without retry',async()=>{
  for(const [observed,target] of [[null], [{...observation,entity_id:'light.b'}],
    [{...observation,member:'registry:replacement'}],[{...observation,state:'unknown'}],
    [{...observation,updated:'2026-03-10T08:59:00Z'}],
    [observation,{entity_id:['light.a','light.b']}],[observation,{entity_id:'light.a',area_id:'entry'}],
    [observation,{}],[observation,{entity_id:'all'}],['timeout'],['uncertain']]){
    const {app,el,calls}=lights(()=>{
      if(observed==='timeout')throw Error('timeout');
      return observed==='uncertain'?{status:'uncertain'}:{status:'completed',observed};
    });
    await prepare(app,el);
    if(target){el('target').value=JSON.stringify(target);el('target').oninput();}
    await el('check').onclick();await el('confirm').onclick();
    assert.doesNotMatch(el('notice').textContent,/Zustand on/);
    assert.match(el('reading').textContent,/neu abrufen/);
    select(el,'light.b');
    if(target)assert.match(el('reading').textContent,/neu abrufen/);
    select(el,'light.a');assert.match(el('reading').textContent,/neu abrufen/);
    await el('confirm').onclick();
    assert.deepEqual(calls.map(c=>c[0]),['catalog','preview','execute']);
  }
});

test('late execute result never appears for a different selection',async()=>{
  let resolve;
  const {app,el,calls}=lights(()=>new Promise(r=>resolve=r));
  await prepare(app,el);await el('check').onclick();
  const pending=el('confirm').onclick();
  select(el,'light.b');
  resolve({status:'completed',observed:observation});await pending;
  assert.match(el('reading').textContent,/Süd.*off/);
  assert.doesNotMatch(el('notice').textContent,/Zustand on|steht aus/);
  assert.deepEqual(calls.map(c=>c[0]),['catalog','preview','execute']);
});

test('zone preset is inert until catalog identity matches and keeps explicit JSON editing',async()=>{
  const {app,el,calls}=lights();
  const parameters={brightness_pct:0};
  const loading=app.openEntity(north,()=>true,null,'light.turn_on',parameters);
  assert.equal(el('params').value,'{}');
  parameters.brightness_pct=70;
  await loading;
  assert.equal(el('entity').value,'light.a');assert.equal(el('action').value,'light.turn_on');
  assert.deepEqual(JSON.parse(el('target').value),{entity_id:'light.a'});
  assert.deepEqual(JSON.parse(el('params').value),{brightness_pct:0});
  assert.deepEqual(calls.map(c=>c[0]),['catalog']);
  el('params').value='{"brightness_pct":45}';el('params').oninput();
  await el('check').onclick();
  assert.deepEqual(calls.at(-1)[1].data,{brightness_pct:45});
  assert.equal(el('confirm').hidden,false);
});

test('unmatched zone, member or service cannot populate suggested parameters',async()=>{
  for(const reason of ['changed','missing','left','service']){
    const {app,el,calls}=lights();
    let current=true;
    const row=reason==='changed'?{...north,member_id:'registry:replacement'}:reason==='missing'?{...north,member_id:null}:north;
    const loading=app.openEntity(row,()=>current,null,reason==='service'?'light.unknown':'light.turn_on',{brightness_pct:20});
    if(reason==='left')current=false;
    await loading;
    assert.equal(el('params').value,'{}');
    assert.equal(el('action').value,'');
    assert.equal(el('check').disabled,true);
    assert.deepEqual(calls.map(c=>c[0]),['catalog']);
  }
});

test('HA app startup, handshake and connection refusal have distinct diagnostics',async()=>{
  for(const [reason,expected] of [['app_access',/Start/],['app_handshake',/unerwartete Antwort/],['app_rejected',/verweigert/]]){
    const {app,el}=fixture(()=>{throw Error(reason);});
    await app.load();
    assert.match(el('info').textContent,expected);
    assert.doesNotMatch(el('info').textContent,/Passwort|Adresse/);
  }
});

test('silent entity replacement invalidates pending checks, even before an input event',async()=>{
  for(const phase of ['before','after']){
    const {app,el,calls}=lights();
    await prepare(app,el);
    if(phase==='after')await el('check').onclick();
    el('entity').value='light.b';
    if(phase==='before')await el('check').onclick();
    await el('confirm').onclick();
    assert.deepEqual(calls.map(c=>c[0]),phase==='before'?['catalog']:['catalog','preview']);
    assert.equal(el('confirm').hidden,true);
  }
});

test('the most recent recorded value of zero is preserved and an older reply cannot overwrite it',async()=>{
  const results=[{...observation,state:'0',unit:'%'},{...observation,updated:'2026-03-10T09:00:30Z'}];
  const {app,el}=lights(()=>({status:'completed',observed:results.shift()}));
  await prepare(app,el);
  await el('check').onclick();await el('confirm').onclick();
  assert.match(el('reading').textContent,/Nord.*0 %/);
  await el('check').onclick();await el('confirm').onclick();
  assert.match(el('reading').textContent,/neu abrufen/);
});

test('confirmed zone actions offer a one-shot return to a freshly resolved card only on demand',async()=>{
  for(const mode of ['same','new zone','replacement','failed refresh','unmounted','late change','changed selection','expired']){
    const row={entity_id:'scene.home',member_id:'registry:'+'b'.repeat(32),domain:'scene'};
    let returned=[],mounted=true,rev=0;
    const link=()=>mounted?{key:mode==='replacement'&&rev?'changed':mode==='new zone'&&rev?'other':'same',
      shape:'atlas',visit:shape=>returned.push([rev,shape])}:null;
    const {app,el,calls}=fixture((path,args)=>{
      if(path==='catalog')return {status:'catalog',entities:{'scene.home':{member:row.member_id,name:'Home',state:'0'}},
        actions:{'scene.turn_on':{fields:['transition']}},can_execute:true,events:{connected:true,count:1,since:0}};
      if(path==='execute'&&mode==='expired')return {status:'uncertain'};
    },async()=>{
      rev++;
      app.membership(()=>null);
      if(mode==='unmounted')mounted=false;
      app.membership(()=>null,link);
      return mode!=='failed refresh';
    });
    app.membership(()=>null,link);
    await app.openEntity(row,()=>true,{isConnected:true,focus(){}});
    await el('check').onclick();
    await el('confirm').onclick();
    await Promise.resolve();
    assert.deepEqual(returned,[],mode);
    if(mode==='expired'){assert.equal(rev,0);continue;}
    if(mode==='changed selection'){el('entity').value='';el('entity').onchange();}
    const back=el('return');
    if(['same','late change'].includes(mode)){
      assert.equal(back.hidden,false,mode);
      if(mode==='late change')mounted=false;
      back.onclick();
      assert.equal(back.hidden,true);
      assert.deepEqual(returned,mode==='same'?[[1,'atlas']]:[],mode);
    }else assert.equal(back.hidden,true,mode);
    assert.deepEqual(calls.map(x=>x[0]),['catalog','preview','execute'],mode);
  }
});

test('an explicit guided preview still checks the current lamp and cancel returns to the opener',async()=>{
  for(const state of ['off','on']){
    const {app,el,calls,doc}=lights(()=>assert.fail('cancel must not execute'));
    const origin=el('lamp');
    await app.openEntity(north,()=>true,origin,'light.turn_on',{}, {name:'Nord',title:'Einschalten',state});
    assert.equal(el('tools').classList['ps-guided'],true);
    assert.deepEqual(calls.map(c=>c[0]),state==='off'?['catalog','preview']:['catalog']);
    assert.equal(el('confirm').hidden,state!=='off');
    el('cancel').onclick();
    assert.equal(el('tools').classList['ps-guided'],false);
    assert.equal(doc.activeElement,origin);
    assert.equal(el('confirm').hidden,true);
    assert.equal(calls.some(([path])=>path==='execute'),false);
  }
});

test('zone and Brain quick buttons send only one explicit direct click with the mounted member, no preview',async()=>{
  for(const brain of [true,false]){
    let finish;
    const {app,el,calls,doc}=lights(()=>new Promise(r=>{finish=r;}));
    const host=doc.createElement('div');host.isConnected=true;
    const origin=Object.assign(el('lamp'),{parentElement:host,closest:()=>brain?host:null,
      setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];}});
    const selection={ref:'view',zone_id:'z',label_id:'tag',entity_id:'light.a',member_id:'registry:1'};
    const tap=()=>app.openQuick(north,()=>true,origin,'light.turn_on',{}, {name:'Nord',title:'Einschalten',state:'off'});
    await tap();
    app.membership(()=>null,()=>({key:'z',selection:{...selection,member_id:'registry:2'}}));
    await tap();
    assert.deepEqual(calls,[]);
    app.membership(()=>null,()=>({key:'z',selection}));
    const first=tap();await tap();
    assert.deepEqual(calls,[['execute',{direct:selection,state:'off',
      action:{action:'light.turn_on',target:{entity_id:'light.a'},data:{}}}]]);
    finish({status:'uncertain'});await first;
    assert.equal(calls.length,1);
    assert.match(host.children[0].textContent,/Kein automatischer/);
    assert.equal(origin['aria-busy'],undefined);
  }
});

test('scenes keep the explicit preview even if launched in the segment',async()=>{
  const {app,calls,el}=fixture(path=>path==='catalog'?{status:'catalog',entities:{
    'scene.home':{name:'Home',state:'0',member:'s'}},actions:{'scene.turn_on':{fields:[]}},
    can_execute:true,events:{connected:true,count:1,since:0}}:undefined);
  await app.openQuick({entity_id:'scene.home',domain:'scene',member_id:'s'},()=>true,
    el('origin'),'scene.turn_on',{}, {name:'Home',title:'Szene aktivieren',state:'0'});
  assert.deepEqual(calls.map(c=>c[0]),['catalog','preview']);
  assert.equal(el('confirm').hidden,false);
});

test('direct updates retain the confirmed view only for the same member binding and send no second command',async()=>{
  for(const key of ['device-a','replacement']){
    let fresh=false,blanked=0,resumed=0,rebinds=0;
    const {app,el,calls,doc}=fixture(null,()=>{++blanked;});
    const host=doc.createElement('div');host.isConnected=true;
    const origin=Object.assign(el('lamp'),{parentElement:host,closest:()=>null,dataset:{directPart:'lamp'},
      setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];}});
    const selection={ref:'view',zone_id:'z',label_id:'tag',entity_id:'light.a',member_id:'registry:1'};
    const view={focus:true,y:723};
    app.membership(()=>null,()=>fresh?{key,resume:info=>{
      ++resumed;assert.equal(info.view,view);assert.equal(info.part,'lamp');
    }}:{key:'device-a',selection,refreshDevice:async button=>{
      ++rebinds;
      assert.equal(button,origin);
      assert.equal(doc.activeElement,origin);
      assert.match(host.children[0].textContent,/Zustand wird aktualisiert/);
      assert.equal(origin['aria-busy'],'true');
      fresh=true;
      return view;
    }});
    await app.openQuick(north,()=>true,origin,'light.turn_on',{}, {name:'Nord',title:'Einschalten',state:'off'});
    assert.deepEqual(calls.map(([path])=>path),['execute']);
    assert.equal(blanked,0);assert.equal(rebinds,1);
    assert.equal(resumed,key==='device-a'?1:0);
    assert.equal(origin['aria-busy'],undefined);
    assert.match(host.children[0].textContent,/abgeschlossen/);
  }
});

function houseFixture({domain='light',catalogState,member,offered=true,owner=true,previewReply,executeReply,refresh}={}){
  const eid=domain==='light'?'light.group':'script.zone_end',action=domain==='light'?'light.turn_off':'script.turn_on';
  const role=domain==='light'?'light':'end',state=domain==='light'?'on':'off';
  const row={entity_id:eid,member_id:'registry:group',domain};
  let bound=true,ready=true;
  const f=fixture((route,spec)=>{
    if(route==='catalog')return {status:'catalog',entities:{[eid]:{name:'Gruppe',member:member??row.member_id,state:catalogState??state}},
      can_execute:owner,actions:offered?{[action]:{fields:[]}}:{},events:{connected:true,count:1,since:0}};
    if(route==='preview'){
      const actual=domain==='light'?spec.action:spec;
      if(previewReply)return previewReply(actual);
      return {status:'preview',action:actual,ticket:'one',...(domain==='light'?{house_light_count:7}:{})};
    }
    if(route==='execute'&&executeReply)return executeReply(spec);
  },refresh);
  const origin=f.el('origin'),house={zone_id:'z',tag:'tag',anchor:'anchor',member_id:row.member_id,entity_id:eid,role,y:20};
  const guide={name:'Zone · '+eid,title:'Native Gruppe / Skript prüfen. Umfang nur beim Einlesen.',state,house,ready:()=>ready,
    ...(domain==='light'?{houseLight:{count:7,shared:true,selection:{ref:'reader',zone_id:house.zone_id,
      label_id:house.tag,member_id:row.member_id,entity_id:eid}}}:{})};
  const launch=()=>f.app.openEntity(row,()=>bound,origin,action,{},guide);
  return {...f,launch,row,action,origin,guide,leave:()=>{bound=false;},stale:()=>{ready=false;}};
}
test('house actions contain one exact listed native target and require explicit confirmation',async()=>{
  for(const domain of ['light','script']){
    const f=houseFixture({domain});
    await f.launch();
    assert.equal(f.el('tools').classList['ps-house-guided'],true);
    const spec={action:f.action,target:{entity_id:f.row.entity_id},data:{}};
    assert.deepEqual(f.calls,[['catalog',{}],['preview',domain==='light'?{house:f.guide.houseLight.selection,action:spec}:spec]]);
    assert.match(f.el('preview').textContent,domain==='light'?/Erneut geprüft: 7 Lichtziele.*Keine bestätigte Gesamtrolle.*andere Zonen/:/Umfang nur beim Einlesen/);
    await Promise.all([f.el('confirm').onclick(),f.el('confirm').onclick()]);
    assert.deepEqual(f.calls.at(-1),['execute',{ticket:'one',action:{action:f.action,target:{entity_id:f.row.entity_id},data:{}}}]);
    assert.equal(f.calls.length,3);
  }
});
test('house guide declines unavailable member, changed reading, missing service and non-owner',async()=>{
  for(const options of [{catalogState:'unknown'},{catalogState:'off'},{member:'registry:replacement'},
     {offered:false},{owner:false},{domain:'script',catalogState:'on'}]){
    const f=houseFixture(options);await f.launch();
    assert.deepEqual(f.calls.map(([route])=>route),['catalog']);
    assert.equal(f.el('confirm').hidden,true);
    await f.el('confirm').onclick();assert.equal(f.calls.length,1);
  }
});
test('house guide cancellation, stale view, hidden view, modified scope and expiry never execute',async()=>{
  const now=Date.now;
  try{for(const condition of ['cancel','state','scope','hidden','edited','expired']){
    let ms=1000;Date.now=()=>ms;
    const f=houseFixture();await f.launch();assert.equal(f.el('confirm').hidden,false);
    if(condition==='cancel'){f.el('cancel').onclick();assert.equal(f.doc.activeElement,f.origin);}
    if(condition==='state')f.stale();
    if(condition==='scope')f.leave();
    if(condition==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));}
    if(condition==='edited')f.el('target').value='{"entity_id":"light.other"}';
    if(condition==='expired')ms+=60000;
    await f.el('confirm').onclick();assert.deepEqual(f.calls.map(([route])=>route),['catalog','preview'],condition);
  }}finally{Date.now=now;}
});
test('late house preview after state change or cancellation cannot revive confirmation',async()=>{
  for(const cancel of [false,true]){
    let finish;
    const f=houseFixture({previewReply:spec=>new Promise(resolve=>{finish=()=>resolve({status:'preview',action:spec,ticket:'one',house_light_count:7});})});
    const pending=f.launch();await Promise.resolve();assert.equal(typeof finish,'function');
    if(cancel)f.el('cancel').onclick();else f.stale();
    finish();await pending;
    assert.equal(f.el('confirm').hidden,true);
    await f.el('confirm').onclick();assert.deepEqual(f.calls.map(([route])=>route),['catalog','preview']);
  }
});

test('own changing HA report retires the house confirmation immediately without replay',async()=>{
  const f=houseFixture();await f.launch();assert.equal(f.el('confirm').hidden,false);
  f.stale();f.app.houseStateChanged();
  assert.equal(f.el('confirm').hidden,true);assert.match(f.el('notice').textContent,/Zonen aktualisieren/);
  await f.el('confirm').onclick();assert.deepEqual(f.calls.map(([route])=>route),['catalog','preview']);
  f.el('cancel').onclick();assert.equal(f.doc.activeElement,f.origin);
});

test('house cancel restores captured position through exact locator even when opener stays enabled',async()=>{
  const f=houseFixture(),visited=[];
  f.app.membership(()=>null,(row,house)=>{
    assert.deepEqual(row,f.row);assert.deepEqual(house,f.guide.house);
    return {key:'house',visit:y=>visited.push(y)};
  });
  await f.launch();f.el('cancel').onclick();
  assert.deepEqual(visited,[20]);
  assert.deepEqual(f.calls.map(([r])=>r),['catalog','preview']);
});
test('confirmed house receipt refreshes in place, then only explicit return focuses exact fresh control',async()=>{
  const restored=[],visits=[];
  const f=houseFixture({refresh:()=>assert.fail('generic blanking refresh forbidden for this house receipt')});
  let fresh=false;
  f.app.membership(()=>null,(row,house)=>{
    assert.deepEqual(row,f.row);assert.deepEqual(house,f.guide.house);
    return fresh?{key:'house',shape:20,restoreHouse:unfolded=>restored.push(unfolded),visit:y=>visits.push(y)}:
      {key:'house',shape:20,refreshHouse:async origin=>{
        assert.equal(origin,f.origin);fresh=true;return {unfolded:['z','other']};
      }};
  });
  await f.launch();await f.el('confirm').onclick();await Promise.resolve();
  assert.deepEqual(restored,[['z','other']]);assert.deepEqual(visits,[]);
  assert.equal(f.el('return').textContent,'Zurück zur Hausübersicht');
  f.el('return').onclick();assert.deepEqual(visits,[20]);
  assert.deepEqual(f.calls.map(([r])=>r),['catalog','preview','execute']);
});

test('qualified house light must never fall back to ordinary preview',async()=>{
  for(const mutate of [g=>delete g.houseLight,g=>{g.houseLight.count=0;},g=>{g.houseLight.count=7.5;},
     g=>{g.houseLight.selection.zone_id='foreign';},g=>{g.houseLight.selection.entity_id='light.other';},
     g=>{g.houseLight.selection.member_id='registry:other';},g=>{g.houseLight.selection.extra='unexpected';}]){
    const f=houseFixture();mutate(f.guide);await f.launch();
    assert.deepEqual(f.calls,[]);
  }
  // Mutation of the caller's selection after launch cannot replace the
  // exact captured request; only the chosen native group is previewed.
  const f=houseFixture();const pending=f.launch();
  f.guide.houseLight.selection.entity_id='light.changed';
  await pending;assert.equal(f.calls[1][1].house.entity_id,f.row.entity_id);
  assert.equal(f.el('confirm').hidden,false);
});
test('qualified preview rejects bare, changed or invalid returned counts and never retries',async()=>{
  for(const count of [undefined,6,8,7.1,0,256,'7',null]){
    const f=houseFixture({previewReply:spec=>({status:'preview',action:spec,ticket:'one',...(count!==undefined?{house_light_count:count}:{})})});
    await f.launch();assert.equal(f.el('confirm').hidden,true);
    assert.match(f.el('notice').textContent,/Zonen aktualisieren/);
    await f.el('confirm').onclick();assert.deepEqual(f.calls.map(([r])=>r),['catalog','preview']);
    assert.ok(f.calls[1][1].house);
  }
});
test('qualified reader or group retirement reports a refresh and does not issue another action',async()=>{
  for(const reason of ['target_changed','selection_expired']){
    const pre=houseFixture({previewReply:()=>{throw Error(reason);}});
    await pre.launch();assert.equal(pre.el('confirm').hidden,true);
    assert.match(pre.el('notice').textContent,/Zonen aktualisieren/);
    assert.deepEqual(pre.calls.map(([r])=>r),['catalog','preview']);
    const confirm=houseFixture({executeReply:()=>({status:reason})});
    await confirm.launch();await confirm.el('confirm').onclick();await confirm.el('confirm').onclick();
    assert.match(confirm.el('notice').textContent,/Zonen aktualisieren/);
    assert.deepEqual(confirm.calls.map(([r])=>r),['catalog','preview','execute']);
  }
});

function numberGuideFixture({baselineChange={},outcomeState='9',refreshed='9'}={}){
  const row={entity_id:'input_number.test',member_id:'registry:helper',domain:'input_number'};
  const h={ref:'snapshot-ref',zone_id:'z',tag:'zone',anchor:'binary_sensor.anchor',rule_id:'automation.test',revision:'a'.repeat(64),
    member_id:row.member_id,entity_id:row.entity_id,before:7,desired:9,unit:'min',min:0,max:60,step:1};
  const observed={entity_id:row.entity_id,member:row.member_id,state:'7',unit:'min',updated:'2027-01-02T10:00:00Z'};
  let valid=true,bound=true,reads=0,returns=0;
  const f=fixture((path,args)=>{
    if(path==='catalog')return {status:'catalog',entities:{[row.entity_id]:{...observed,name:'Helfer'}},can_execute:true,actions:{'input_number.set_value':{fields:['value']}}};
    if(path==='preview'){
      assert.deepEqual(args.module_helper,{ref:h.ref,zone_id:h.zone_id,label_id:h.tag,member_id:h.member_id,entity_id:h.entity_id,
        rule_id:h.rule_id,revision:h.revision});
      return {status:'preview',ticket:'number-ticket',action:args.action,module_helper:args.module_helper,
        helper_baseline:{...observed,min:0,max:60,step:1,...baselineChange}};
    }
    if(path==='execute')return {status:'completed',observed:{...observed,state:outcomeState,updated:'2027-01-02T10:00:01Z'}};
  });
  f.app.membership(()=>null,(member,house,helper)=>{
    assert.equal(house,null);assert.deepEqual(helper,h);assert.equal(member.member_id,row.member_id);
    if(!bound)return null;
    return {key:'exact',shape:null,reading:()=>({state:refreshed,unit:'min'}),visit:()=>returns++,refreshHelper:async()=>{reads++;return true;}};
  });
  const origin=f.el('helper');
  f.app.openEntity(row,()=>valid,origin,'input_number.set_value',{value:9},{name:'Helfer',title:'Helfer 7 → 9 min',state:'7',bound:()=>bound,helper:h});
  return {...f,origin,retire:()=>{valid=false;},detach:()=>{bound=false;},reads:()=>reads,returns:()=>returns};
}

test('Qualified numeric helper uses exact ticket baseline, current draft, one confirmation, and fresh readback',async()=>{
  for(const [baselineChange,accepted] of [[{},true],[{state:'8'},false],[{member:'foreign'},false],[{unit:'lx'},false],[{max:61},false]]){
    const f=numberGuideFixture({baselineChange});await new Promise(r=>setTimeout(r,0));
    assert.equal(f.el('confirm').hidden,!accepted);
    await f.el('confirm').onclick();await new Promise(r=>setTimeout(r,0));
    assert.equal(f.calls.filter(c=>c[0]==='execute').length,Number(accepted));
    if(accepted){
      assert.match(f.el('notice').textContent,/Neu eingelesen · Gemeldet 9 min · Soll 9 min · Wertübereinstimmung/);
      assert.equal(f.reads(),1);await f.el('confirm').onclick();assert.equal(f.calls.filter(c=>c[0]==='execute').length,1);
      f.el('return').onclick();assert.equal(f.returns(),1);
    }
  }
  const stale=numberGuideFixture();await new Promise(r=>setTimeout(r,0));stale.retire();stale.app.houseStateChanged();
  assert.equal(stale.el('confirm').hidden,true);await stale.el('confirm').onclick();assert.equal(stale.calls.filter(c=>c[0]==='execute').length,0);
  const mismatch=numberGuideFixture({outcomeState:'8',refreshed:'10'});await new Promise(r=>setTimeout(r,0));
  await mismatch.el('confirm').onclick();await new Promise(r=>setTimeout(r,0));
  assert.match(mismatch.el('notice').textContent,/Bei der Bestätigung · Gemeldet 8 min · Soll 9 min · Abweichung.*Neu eingelesen · Gemeldet 10 min · Soll 9 min · Abweichung/);
  assert.equal(mismatch.calls.filter(c=>c[0]==='execute').length,1);
});

function thermostatFixture({receipt=19.5,stale=false,replace=false,step=0.5,source}={}){
  const row={entity_id:'climate.test',domain:'climate',member_id:'registry:b'};
  const selection={ref:'snapshot',zone_id:'z',label_id:'zone',entity_id:row.entity_id,member_id:row.member_id};
  const thermostat={mode:'heat',unit:'°C',min:5,max:30,step,target:19,...(source?{step_source:source}:{})};
  const reading={member:row.member_id,state:'heat',updated:'2027-01-02T10:00:00Z',device_id:'d',thermostat};
  const f=fixture((path,args)=>{
    if(path==='catalog')return {status:'catalog',entities:{[row.entity_id]:reading},can_execute:true,
      actions:{'climate.set_temperature':{target:true,fields:['temperature']}}};
    if(path==='preview')return {status:'preview',action:args.action,ticket:'one',module_climate:selection,thermostat};
    if(path==='execute')return {status:'completed',observed:{...reading,entity_id:row.entity_id,
      member:replace?'other':row.member_id,updated:stale?reading.updated:'2027-01-02T10:01:00Z',
      thermostat:{...thermostat,target:receipt}}};
  });
  const create=f.doc.createElement;
  let box,field;
  f.doc.createElement=tag=>{
    const node=Object.assign(create(tag),{dataset:{},isConnected:true,remove(){this.isConnected=false;}});
    if(tag==='input')field=Object.assign(node,{checkValidity:()=>true,valueAsNumber:19});
    return node;
  };
  f.el('preview').parentElement={insertBefore:x=>{box=x;}};
  const located={key:'exact',selection,thermostat:{...thermostat,device_id:'d'}};
  f.app.membership(()=>null,()=>located);
  return {...f,selection,located,launch:()=>f.app.openEntity(row,()=>true,f.el('origin'),
    'climate.set_temperature',{temperature:19}),box:()=>box,
    edit:v=>{field.valueAsNumber=v;field.oninput();}};
}

test('climate guide never falls back to general controls or confirms a changed selection',async()=>{
  const unsupported=thermostatFixture({step:null});await unsupported.launch();
  assert.equal(unsupported.box(),undefined);
  assert.match(unsupported.el('info').textContent,/nicht mehr eindeutig/);
  const f=thermostatFixture();await f.launch();
  for(const temp of [19,19.1,30.5,NaN]){
    f.edit(temp);await f.el('check').onclick();
    assert.equal(f.el('confirm').hidden,true);
  }
  assert.equal(f.calls.length,1);
  f.edit(19.5);await f.el('check').onclick();
  assert.equal(f.el('confirm').hidden,false);
  assert.deepEqual(f.calls[1][1].module_climate,f.selection);
  f.edit(20);assert.equal(f.el('confirm').hidden,true);
  await f.el('check').onclick();
  f.located.thermostat.target=18;f.app.houseStateChanged();
  assert.equal(f.el('confirm').hidden,true);assert.equal(f.box().disabled,true);
  await f.el('confirm').onclick();
  assert.deepEqual(f.calls.map(c=>c[0]),['catalog','preview','preview']);
});

test('one exact climate setpoint; distinguish matching, stale, replaced and divergent reports',async()=>{
  for(const [opts,message] of [[{},/stimmt überein/],[{receipt:18},/abweichend/],
    [{stale:true},/kein neuer Sollwert/],[{replace:true},/kein neuer Sollwert/]]){
    const f=thermostatFixture(opts);await f.launch();f.edit(19.5);
    await f.el('check').onclick();
    assert.match(f.el('preview').textContent,/climate.test.*19 °C → 19,5 °C/);
    await Promise.all([f.el('confirm').onclick(),f.el('confirm').onclick()]);
    assert.deepEqual(f.calls.map(c=>c[0]),['catalog','preview','execute']);
    assert.deepEqual(f.calls.at(-1)[1],{ticket:'one',action:{action:'climate.set_temperature',
      target:{entity_id:'climate.test'},data:{temperature:19.5}}});
    assert.match(f.el('notice').textContent,message);
  }
});

test('HA display convention is explicit and a different native report never triggers rounding or repetition',async()=>{
  for(const [source,step] of [['invented',0.5],['ha_ui',1]]){
    const stale=thermostatFixture({source,step});await stale.launch();
    assert.equal(stale.box(),undefined);
    assert.deepEqual(stale.calls.map(c=>c[0]),['catalog']);
  }
  const f=thermostatFixture({receipt:19.2,source:'ha_ui'});
  await f.launch();
  assert.deepEqual(f.calls[0],['catalog',{module_climate:f.selection}]);
  assert.match(f.box().children.at(-1).textContent,/HA-Bedienschritt 0,5 °C.*kein Geräteschritt/);
  f.edit(19.5);await f.el('check').onclick();
  assert.match(f.el('preview').textContent,/Geräteauflösung unbekannt/);
  await f.el('confirm').onclick();await f.el('confirm').onclick();
  assert.match(f.el('notice').textContent,/19,2 °C .*abweichend/);
  assert.deepEqual(f.calls.map(c=>c[0]),['catalog','preview','execute']);
});
