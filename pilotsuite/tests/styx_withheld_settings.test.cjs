'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../pilotsuite/web/chat.js','utf8');
const local={provider:'ollama_local',model:'local'},online={provider:'openai',model:'online'};
const flush=()=>new Promise(done=>setImmediate(done));
async function settings(primary,fallback,missing=[],assist_text='off'){
 const calls=[],nodes={},writes=[];
 const item=()=>({value:'',options:[],events:{},textContent:'',hidden:false,
  addEventListener(k,fn){this.events[k]=fn;},fire(k){this.events[k]({preventDefault(){}});},
  replaceChildren(...rows){this.options=rows;this.value=rows[0]?.value??'';},add(row){this.options.push(row);},
  focus(){},contains(){return false;},setAttribute(){}});
 const get=id=>nodes[id]??=item(),field=id=>get('styx-'+id);
 const catalog={ollama_local:{status:'ready',models:['local','other']},openai:{status:'ready',models:['online']},
  ollama_cloud:{status:'not_configured',models:[]}};
 const fetch=async(url,{method,body})=>{
  calls.push([method,url]);
  if(url==='api/v1/chat/connections'&&method==='GET')return {ok:true,json:()=>({
   ollama_cloud:{status:'not_configured',models:[],removable:false},openai:{status:'owner_managed'}})};
  assert.equal(url,'api/v1/chat/settings');
  if(method==='PUT'){const change=JSON.parse(body);writes.push(change);({primary,fallback}=change);missing=[];}
  const withheld={primary:missing.includes('primary'),fallback:missing.includes('fallback')};
  return {ok:true,json:()=>({primary:withheld.primary?null:primary,fallback:withheld.fallback?null:fallback,
   providers:withheld.primary?{...catalog,ollama_local:{status:'ready',models:['other']}}:
    withheld.fallback?{...catalog,openai:{status:'not_configured',models:[]}}:catalog,
   revision:'r1',withheld,assist_text,recommendations:[]})};
 };
 class Option{constructor(text,value){Object.assign(this,{text,value});}}
 vm.runInNewContext(source,{Option,fetch,URL,URLSearchParams,addEventListener(){},window:{isSecureContext:true},
  location:{hash:'#styx-settings'},document:{body:{dataset:{chatProduct:'true'}},getElementById:get,createElement:item,addEventListener(){}}});
 await flush();
 assert.deepEqual(calls,[['GET','api/v1/chat/settings'],['GET','api/v1/chat/connections']]);
 assert.equal(field('settings').hidden,false);assert.equal(field('settings-data').hidden,false);
 const change=(id,value)=>{
  const el=field(id);assert(!el.disabled&&el.options.some(o=>!o.disabled&&o.value===value),id);
  el.value=value;el.fire('change');
 };
 const save=field('settings-save'),submit=async()=>{field('settings-form').fire('submit');await flush();};
 const reload=async slots=>{missing=slots;field('settings-retry').fire('click');await flush();};
 return {field,change,save,writes,calls,submit,reload};
}
for(const slot of ['primary','fallback']){
 test('unavailable saved '+slot+' cannot be silently cleared by unchanged submit',async()=>{
  const f=await settings(local,slot==='fallback'?online:null,[slot]);
  await f.submit();assert.deepEqual(f.writes,[]);assert(f.save.disabled);
  assert.match(f.field('settings-status').textContent,slot==='primary'?/Primär.*nicht verfügbar/:/Fallback.*nicht verfügbar/);
  assert.equal(f.field('settings-retry').hidden,false);
  f.save.disabled=false;await f.submit();assert.equal(f.calls.length,2);
 });
 test('explicit '+slot+' reset preserves the other choice',async()=>{
  const f=await settings(local,slot==='fallback'?online:null,[slot]);
  f.change(slot+'-provider','');assert(!f.save.disabled);await f.submit();
  assert.deepEqual(f.writes,[{primary:slot==='primary'?null:local,fallback:null}]);
 });
}
test('replacing a primary needs a complete model and cannot resolve a withheld fallback',async()=>{
 const f=await settings(local,online,['primary','fallback']);
 f.change('primary-provider','ollama_local');await f.submit();assert.equal(f.writes.length,0);
 f.change('primary-model','other');await f.submit();assert.equal(f.writes.length,0);
 f.change('fallback-provider','openai');await f.submit();assert.equal(f.writes.length,0);
 f.change('fallback-model','online');await f.submit();
 assert.deepEqual(f.writes,[{primary:{...local,model:'other'},fallback:online}]);
});
test('primary reset alone cannot discard a withheld fallback',async()=>{
 const f=await settings(local,online,['fallback']);
 f.change('primary-provider','');await f.submit();assert.equal(f.writes.length,0);
 f.change('fallback-provider','');await f.submit();assert.deepEqual(f.writes,[{primary:null,fallback:null}]);
});
test('explicit refresh recovers both choices and a later loss blocks saving again',async()=>{
 const f=await settings(local,online,['primary','fallback']);await f.reload([]);
 assert.equal(f.field('primary-model').value,'local');assert.equal(f.field('fallback-model').value,'online');
 assert(!f.save.disabled);assert.equal(f.field('settings-status').textContent,'Einstellungen geladen.');
 await f.reload(['fallback']);await f.submit();assert(f.save.disabled);
 assert.deepEqual(f.calls.slice(2),[['GET','api/v1/chat/settings'],['GET','api/v1/chat/settings']]);
});
test('normal unchanged pair, intentional empty choice and legacy revision keep the existing PUT shape',async()=>{
 for(const [primary,fallback,assist] of [[local,online,'off'],[null,null,'off'],[local,null,'legacy_conflict']]){
  const f=await settings(primary,fallback,[],assist);assert(!f.save.disabled);await f.submit();
  assert.deepEqual(f.writes,[{primary,fallback,...(assist==='legacy_conflict'?{settings_revision:'r1'}:{})}]);
  assert.match(f.field('settings-status').textContent,/^Einstellungen gespeichert\./);
 }
});
