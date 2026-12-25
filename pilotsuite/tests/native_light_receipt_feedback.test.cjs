'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
for(const [surface,file] of [['Native','../../custom_components/pilotsuite_single_action/zone.js'],['App','../pilotsuite/web/app-panel/zone-v27.js']])test(surface+' ordinary receipt/result feedback preserves real reported badge and exact command count',async()=>{
 let Panel;
 const doc={hidden:false,visibilityState:'visible',createElement:t=>new N(t),addEventListener(){},removeEventListener(){}};
 class N{
  constructor(tag){this.localName=tag;this.children=[];this.isConnected=true;this.dataset={};this.attrs={};this.style={};this.textContent='';this.ownerDocument=doc;}
  attachShadow(){this.shadowRoot=new N('shadow');}
  append(...x){for(const item of x)if(typeof item==='object')item.parentNode=this;this.children.push(...x);}
  prepend(...x){for(const item of x)if(typeof item==='object')item.parentNode=this;this.children.unshift(...x);}
  before(item){item.parentNode=this.parentNode;this.parentNode.children.splice(this.parentNode.children.indexOf(this),0,item);}
  replaceChildren(...x){this.children=[];this.append(...x);}
  setAttribute(k,v){this.attrs[k]=String(v);}
  getAttribute(k){return this.attrs[k]??null;}
  addEventListener(){}
  removeEventListener(){}
  focus(){}
  remove(){}
  querySelector(q){return this.querySelectorAll(q)[0]??null;}
  querySelectorAll(q){
   const match=n=>q.split(',').some(s=>s[0]==='.'?(n.className??'').split(' ').includes(s.slice(1)):
    s==='[data-device-command]'?Object.hasOwn(n.dataset,'deviceCommand'):s==='[data-ps-device-kind-glyph]'?Object.hasOwn(n.dataset,'psDeviceKindGlyph'):n.localName===s);
   return this.children.flatMap(n=>typeof n==='object'?[...(match(n)?[n]:[]),...n.querySelectorAll(q)]:[]);
  }
 }
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{HTMLElement:N,document:doc,window:{},customElements:{get(){},define(_,element){Panel=element;}},
  setTimeout(fn){queueMicrotask(fn);return 1;},clearTimeout(){}});
 const cases=[
  {name:'wrong on context',entity:'light.demo',action:'turn_on',initial:'off',value:'on',context:'foreign',badge:'Ein',uncertain:true,inspects:3},
  {name:'wrong off context',entity:'switch.demo',action:'turn_off',initial:'on',value:'off',context:'foreign',badge:'Aus',uncertain:true,inspects:3},
  {name:'dim mismatch',entity:'light.demo',action:'set_brightness',amount:60,initial:'on',initialBrightness:100,value:'on',brightness:128,context:'own',badge:'Ein · 50 %',uncertain:true,inspects:3},
  {name:'aggregate',entity:'light.demo',action:'turn_on',initial:'off',value:'on',context:'own',badge:'Ein',aggregate:true,uncertain:true,inspects:1},
  {name:'matched on',entity:'light.demo',action:'turn_on',initial:'off',value:'on',context:'own',badge:'Ein',uncertain:false,inspects:1},
  {name:'matched off',entity:'switch.demo',action:'turn_off',initial:'on',value:'off',context:'own',badge:'Aus',uncertain:false,inspects:1},
  {name:'matched dim',entity:'light.demo',action:'set_brightness',amount:60,initial:'on',initialBrightness:100,value:'on',brightness:153,context:'own',badge:'Ein · 60 %',uncertain:false,inspects:1},
 ];
 const failures=[];
 for(const c of cases){
  const p=new Panel(),scope={anchor:'binary_sensor.demo',entity:c.entity};p.scope=scope;p.embedded={inline:true,name:'Fixture'};
  if(surface==='App')p.dataset.pilotAppShell='true';
  p.ha={user:{id:'fixture',is_admin:true},states:{},...(surface==='App'?{panelContract:{mode:'native',legacy:false}}:{})};
  const report=(value,level)=>{p.ha.states={[c.entity]:{entity_id:c.entity,state:value,last_updated:'2026-12-24T11:00:00Z',attributes:{...(level!==undefined?{brightness:level}:{})}}};};
  report(c.initial,c.initialBrightness);
  const prior={entity:c.entity,zone:'Testzone',name:'Fixture',value:c.initial,revision:'r1',reported:'t',actions:['turn_on','turn_off'],action:c.action,...(c.amount!==undefined?{amount:c.amount}:{}),...(c.initialBrightness!==undefined?{brightness:c.initialBrightness,parameter:'set_brightness',bounds:[1,100,1]}:{})};
  const confirmed={entity:c.entity,zone:'Testzone',name:'Fixture',value:c.value,revision:'r1',reported:'t2',context:c.context,
    actions:['turn_on','turn_off'],aggregate:c.aggregate===true,...(c.brightness!==undefined?{brightness:c.brightness,parameter:'set_brightness',bounds:[1,100,1]}:{})};
  const calls=[];let submitted=false;
  p.call=async(op,fields)=>{
   calls.push({op,fields});
   if(op==='inspect'){assert.deepEqual(fields,scope);return submitted?confirmed:prior;}
   if(op==='preview'||op==='parameter'){assert.equal(fields.entity,c.entity);assert.equal(fields.anchor,scope.anchor);assert.equal(fields.revision,'r1');assert.equal(fields.action,c.action);if(c.amount!==undefined)assert.equal(fields.amount,c.amount);return {proof:'fixture-proof'};}
   assert.equal(op,'confirm');assert.equal(fields.proof,'fixture-proof');submitted=true;report(c.value,c.brightness);return {status:'submitted',context:'own',...(c.amount!==undefined?{amount:c.amount}:{})};
  };
  await p.read();assert.equal(calls.length,1);calls.length=0;
  await p.ordinary(prior);
  assert.deepEqual(calls.map(x=>x.op),[c.amount!==undefined?'parameter':'preview','confirm',...Array(c.inspects).fill('inspect')],c.name+' no new/repeated command');
  const note=p.shadowRoot.querySelector('.device-note'),badge=p.shadowRoot.querySelector('.device-state');
  assert.equal(badge?.textContent,c.badge,c.name+' reported state badge unchanged');
  if(c.uncertain){
    if(note.hidden||!note.textContent.includes('Wirkung nicht bestätigt'))failures.push(c.name+' uncertainty hidden');
    if(c.aggregate&&!note.textContent.includes('einzelne Leuchten nicht bestätigt'))failures.push(c.name+' group caveat hidden');
  }else assert.equal(note.hidden,true,c.name+' routine matched action remains quiet');
  assert.equal(p.deviceTile.feedback,note.textContent);
  assert.equal(p.shadowRoot.querySelectorAll('[data-device-command]').length,1,'ordinary directional control retained');
 }
 assert.deepEqual(failures,[]);
});
