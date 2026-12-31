'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

async function form(create,{recreate=false,withExisting=false}={}){
  const {bindRules}=await import('../pilotsuite/web/ha-rules.mjs');
  const nodes=[],calls=[];
  function element(tag){
    const node={tag,children:[],isConnected:true,disabled:false,hidden:false,checked:false,
      setAttribute(k,v){this[k]=v;},append(child){this.children.push(child);child.parentElement=this;},
      get selectedOptions(){return this.children.filter(c=>c.value===this.value);},
      get valueAsNumber(){return Number(this.value);}};
    nodes.push(node);return node;
  }
  const panel=element('details'),notice=element('p');
  const doc={getElementById:id=>id==='ps-rules'?panel:notice,createElement:element};
  const zone={title:'Test',scope:{anchor:'binary_sensor.p',tag:'zone',zone_id:'z'},programs:[],
    input:{scopeAliasInput:{preparation:{registry_member_links:[]}},
      deviceContent:{entity_metadata:[{domain:'light',label:'Lampe',entity_id:'light.test'}]}}};
  if(withExisting){
    const row={label:'Alt',domain:'automation',member_id:'a',entity_id:'automation.alt'};
    zone.programs.push({row,references:[{entity_id:'light.test'}]},
      {row:{...row,entity_id:'automation.flur'},references:[{entity_id:'light.flur'}]});
    zone.hints=[{entity_id:'automation.chip',state:'on',lights:[{entity_id:'light.test'}]}];
    zone.input.scopeAliasInput.preparation.registry_member_links.push({member_id:'a',stock_member:{state:'off'}});
  }
  let previews=0,refreshes=0;
  const ask=async(path,data)=>{
    calls.push([path,data]);
    if(path==='rule-preview')return {status:'rule_preview',ticket:'t'+(++previews),
      recreate,definition:{alias:'Licht'},legacy_count:0};
    assert.equal(path,'rule-create');
    return create();
  };
  bindRules(doc,zone,{layout_ref:'snapshot'},()=>true,null,null,()=>++refreshes,ask);
  const all=tag=>nodes.filter(n=>n.tag===tag);
  const [when,target,lux]=all('select'),[check,save]=all('button'),[minutes]=all('input');
  const checks=all('input').filter(n=>n.type==='checkbox');
  assert.equal(checks.length,1);
  const [accept]=checks;
  panel.open=true;when.value='left';minutes.value=7;target.value='1';lux.value='';
  const confirm=()=>{accept.checked=true;accept.onchange();return save.onclick();};
  return {panel,calls,existing:nodes.find(n=>n.className==='ps-rule-existing'),all,check,save,accept,confirm,minutes,target,fields:all('fieldset')[0],
    note:nodes.find(n=>n.role==='status'),refreshes:()=>refreshes};
}

test('expired rule keeps the draft and allows only a fresh manual preview and confirmation',async()=>{
  let sends=0;
  const f=await form(()=>{if(++sends===1)throw Error('expired');return {status:'rule_created'};});
  await f.check.onclick();await f.confirm();
  assert.equal(f.fields.disabled,false);assert.equal(f.check.disabled,false);
  assert.equal(f.minutes.value,7);assert.equal(f.target.value,'1');
  assert.match(f.note.textContent,/abgelaufen/);
  assert.ok(f.save.hidden&&f.save.disabled&&!f.accept.checked);
  await f.save.onclick();
  assert.equal(f.calls.length,2);
  await f.check.onclick();
  assert.deepEqual(f.calls[0],f.calls[2]);assert.equal(f.save.disabled,true);
  await f.confirm();
  assert.deepEqual(f.calls[3],['rule-create',{ticket:'t2'}]);
  assert.equal(f.refreshes(),1);
});

test('recreation explains the prior local record and sends explicit consent only after a new check',async()=>{
  const f=await form(()=>({status:'rule_created'}),{recreate:true});
  await f.check.onclick();
  assert.match(f.note.textContent,/frühere|früher|bereits/);
  assert.match(f.save.textContent,/erneut/);
  assert.equal(f.save.disabled,true);assert.equal(f.accept.checked,false);
  f.fields.oninput();await f.save.onclick();
  assert.equal(f.calls.length,1);
  await f.check.onclick();await f.confirm();
  assert.deepEqual(f.calls[2],['rule-create',{ticket:'t2',recreate:true}]);
  assert.equal(f.refreshes(),1);
});

test('inconclusive creation never enables blind retries or requests a refresh automatically',async()=>{
  for(const status of ['rule_uncertain','rule_saved_unverified','timeout']){
    const f=await form(()=>{if(status==='timeout')throw Error('timeout');return {status,rule_id:'example'};});
    await f.check.onclick();await f.confirm();
    f.panel.open=false;f.panel.ontoggle();f.panel.open=true;f.panel.ontoggle();
    await f.check.onclick();await f.save.onclick();
    assert.equal(f.fields.disabled,true);assert.equal(f.check.disabled,true);
    assert.match(f.note.textContent,/in HA/);
    assert.equal(f.calls.length,2);assert.equal(f.refreshes(),0);
  }
});

test('a definite refusal before creation restores editing but discards the old confirmation',async()=>{
  for(const reason of ['rule_exists','selection_expired','rule_receipt_mismatch','unlisted','rule_unavailable','read_unavailable']){
    const f=await form(()=>{throw Error(reason);});
    await f.check.onclick();await f.confirm();
    assert.equal(f.fields.disabled,false,reason);
    assert.equal(f.check.disabled,false,reason);
    assert.ok(f.save.hidden&&f.save.disabled&&!f.accept.checked,reason);
    assert.equal(f.minutes.value,7);assert.equal(f.target.value,'1');
    assert.equal(f.calls.length,2);assert.equal(f.refreshes(),0);
  }
});

test('target selection preserves an off rule and a separate pending tag without a request',async()=>{
  const f=await form(null,{withExisting:true});
  f.fields.oninput();
  assert.equal(f.existing.hidden,false);
  const links=f.all('li').map(n=>n.textContent);
  assert(links.includes('HA-Bestand · automation.alt · deaktiviert'));
  assert(links.includes('Zonenzuordnung prüfen · automation.chip · aktiviert'));
  assert(!links.some(x=>x.includes('automation.flur')));
  f.target.value='';f.fields.oninput();assert.equal(f.existing.hidden,true);
  assert.equal(f.calls.length,0);
});
