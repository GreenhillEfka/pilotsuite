'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

async function editor(anchorReview=false){
  const {bindRules}=await import('../pilotsuite/web/ha-rules.mjs');
  const nodes=[],requests=[];
  function element(tag){
    const n={tag,children:[],dataset:{},isConnected:true,value:'',disabled:false,hidden:false,
      append(child){this.children.push(child);child.parentElement=this;},
      setAttribute(k,v){this[k]=v;},
      get selectedOptions(){return this.children.filter(o=>o.value===this.value);},
      get valueAsNumber(){return Number(this.value);},
      get textContent(){return this.text||'';},
      set textContent(t){this.text=t;this.children.length=0;}};
    nodes.push(n);return n;
  }
  const scope={snapshot_id:'a',zone_id:'z',anchor:'binary_sensor.a',tag:'k'};
  const rows=['light.a','input_number.a','input_number.b'].map((id,i)=>({
    entity_id:id,member_id:'m'+i,snapshot_id:'a',label:'Gleich',domain:id.split('.')[0]}));
  const links=rows.map(({entity_id,member_id})=>({member_id,entity_id,stock_member:{state:'5',numeric:5,unit:'min'}}));
  const zone={scope,title:'Zone',programs:[],anchorReview,input:{deviceContent:{entity_metadata:rows},
    scopeAliasInput:{preparation:{registry_member_links:links}}}};
  const panel=element('details');
  const doc={createElement:element,getElementById:id=>id==='ps-rules'?panel:null};
  const api=bindRules(doc,zone,{layout_ref:'s'},()=>true,null,null,()=>assert.fail(),async(path,data)=>{
    requests.push([path,data.minutes]);
    return {status:'rule_preview',ticket:'t',helper_values:{duration:data.minutes},definition:{alias:'Licht'},legacy_count:0};
  });
  panel.open=true;
  const btn=name=>nodes.find(n=>n.tag==='button'&&n.text===name);
  const [when,target,lux]=nodes.filter(n=>n.tag==='select');
  const duration=nodes.find(n=>n.dataset.ruleHelper==='duration');
  when.value='left';target.value='1';lux.value='';duration.value='input_number.a';
  const minutes=nodes.find(n=>n.tag==='input'&&n.type==='number');minutes.value='23';
  nodes.find(n=>n.tag==='fieldset').oninput();
  const update=(i,v)=>{
    const link=links[i];link.stock_member=v===null?{state:'unavailable'}:{state:String(v),unit:'min',numeric:v};
    api.readings(new Map([[link.member_id,link.stock_member]]));
  };
  return {update,requests,duration,minutes,simulate:btn('Beispiel durchspielen'),
    outcome:nodes.find(n=>n.tag==='output'),transition:nodes.find(n=>n.tag==='select'&&n.parentElement.text==='Beispiel für Präsenz'),
    elapsed:nodes.find(n=>n.tag==='input'&&n.parentElement.text==='Dauer des Zustands in Minuten'),accept:nodes.find(n=>n.type==='checkbox'),
    pre:nodes.find(n=>n.tag==='pre'),review:btn('Regel prüfen'),save:btn('In HA anlegen und aktivieren'),
    existing:nodes.find(n=>n.className==='ps-rule-existing')};
}

test('Livewert am gewählten Helfer verwirft nur die Freigabe und erhält die Entwurfsfelder',async()=>{
  const f=await editor();
  const opt=f.duration.selectedOptions[0];
  await f.review.onclick();f.accept.checked=true;f.accept.onchange();
  assert.equal(f.save.disabled,false);
  f.update(1,5);assert.equal(f.save.disabled,false);
  f.update(2,11);
  assert.equal(f.save.disabled,false);
  f.update(1,7);
  assert.equal(f.duration.selectedOptions[0],opt);
  assert.match(opt.text,/7 min/);
  assert.equal(f.minutes.value,'23');
  assert.ok(f.save.disabled&&f.save.hidden&&!f.accept.checked);
  await f.save.onclick();
  await f.review.onclick();assert.match(f.pre.text,/7 min/);
  f.update(1,null);assert.equal(opt.disabled,true);assert.doesNotMatch(opt.text,/7 min/);
  assert.equal(f.duration.value,'input_number.a');
  await f.review.onclick();assert.equal(f.save.hidden,true);
  f.update(1,0);assert.equal(opt.disabled,false);
  await f.review.onclick();assert.match(f.pre.text,/0 min/);
  assert.deepEqual(f.requests,[['rule-preview',5],['rule-preview',7],['rule-preview',0]]);
});

test('Das geplante Beispiel bleibt erhalten, das alte Ergebnis verfällt',async()=>{
  const f=await editor();
  f.transition.value='left';f.elapsed.value='6';
  f.simulate.onclick();assert.equal(f.outcome.dataset.outcome,'would_run');
  f.update(2,9);assert.equal(f.outcome.dataset.outcome,'would_run');
  f.update(1,7);assert.equal(f.outcome.textContent,'');assert.equal(f.outcome.dataset.outcome,undefined);
  assert.equal(f.elapsed.value,'6');
  f.simulate.onclick();assert.equal(f.outcome.dataset.outcome,'waiting');
  assert.match(f.outcome.textContent,/Noch 1 Min/);
  assert.deepEqual(f.requests,[]);
});

test('Eine veraltete Antwort kann eine erneuerte Auswahl nicht freigeben',async()=>{
  const f=await editor();
  const reply=f.review.onclick();f.update(1,7);await reply;
  assert.ok(f.save.disabled&&f.save.hidden);
  await f.review.onclick();
  assert.equal(f.save.hidden,false);assert.match(f.pre.text,/7 min/);
});

test('Offene Ankerprüfung erscheint auch ohne bisherige Regel im Zielvergleich',async()=>{
  const f=await editor(true);
  assert.equal(f.existing.hidden,false);
  assert.match(f.existing.children.at(-1).text,/Labelprüfung/);
  assert.equal((await editor()).existing.hidden,true);
});
