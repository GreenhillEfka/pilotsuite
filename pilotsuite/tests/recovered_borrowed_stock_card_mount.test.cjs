'use strict';
// Renderer-side only: exact owning façade helper injection; no command or watch authority.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..');
function fake(tag){return {tag,children:[],dataset:{},parent:null,root:false,get isConnected(){return this.root||!!this.parent?.isConnected},append(...nodes){for(const node of nodes){assert(!node.parent,'one attachment');node.parent=this;this.children.push(node)}},setAttribute(){}};}
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=fs.readFileSync(path.join(repo,file),'utf8'),start=s.indexOf('  async showBorrowedWorkspace('),end=s.indexOf('  async showWorkspace(',start);assert(start>=0&&end>start);
 const doc={hidden:false,createElement:fake},render=new Function('document','return ({'+s.slice(start,end)+'}).showBorrowedWorkspace')(doc);
 async function fixture(available){
  const cards=[],mounts=[],reads=[],root=fake('shadow');root.root=true;
  const anchor='binary_sensor.fixture',ha={connection:{connected:true},user:{id:'actor'}};
  const admitted=[['light.lamp','Lamp'],['media_player.tv','TV'],['media_player.group','Group'],['media_player.tv','Duplicate forbidden by existing roster map'],['switch.socket','Socket'],['input_boolean.helper','Helper']];
  const data={zone:'Fixture',members:admitted.map(([entity,name])=>({entity,name})),thermostats:[{entity:'climate.stat',name:'Thermostat'}],readings:[],sensors:{items:[]}};
  const ctx={seq:0,anchor,ha,ownerDocument:doc,isConnected:true,offline:false,shadowRoot:root,setNativeWorkspaceView(){},draw(){},workspaceZoneMenuName:n=>n,mountWorkspaceLocationNav(){},async call(type,req){reads.push([type,req]);return data},workspaceSection(title,kind){const section=fake('section'),body=fake('body');section.kind=kind;section.append(body);root.append(section);return {section,body}},createWorkspaceDeviceControl(a,row,current,opts){assert.equal(a,anchor);assert(current());assert.deepEqual(opts,{guardParent:true,requireState:false,openDetails:true});const card=fake('original');card.entity=row.entity;cards.push(card);return card}};
  if(available)ha.mountBorrowedStockControl=req=>{assert.equal(req.anchor,anchor);assert(req.isCurrent(),'exact original and wrapper already attached');mounts.push(req);const card=cards.find(n=>n.entity===req.entity);assert.equal(card.parent.dataset.psBorrowedStockDomain,req.entity.split('.')[0]);return req.entity==='media_player.group'?null:fake('inline');};
  await render.call(ctx);return {ctx,root,cards,mounts,reads};
 }
 test(surface+' one common exact mounted control per supported domain, denied media still has original',async()=>{
  const f=await fixture(true),ids=f.mounts.map(x=>x.entity);assert.deepEqual(ids,['light.lamp','media_player.tv','media_player.group','climate.stat','switch.socket']);
  assert.equal(new Set(ids).size,ids.length);assert.equal(f.cards.length,6);assert.deepEqual(f.reads,[['workspace',{anchor:'binary_sensor.fixture'}]]);
  for(const card of f.cards){assert(card.isConnected);if(card.entity==='input_boolean.helper')assert.equal(card.parent.tag,'body');else assert.equal(card.parent.children.length,card.entity==='media_player.group'?1:2);}
  f.ctx.seq++;assert(f.mounts.every(req=>req.isCurrent()===false));
  const passive=await fixture(false);assert.deepEqual(passive.mounts,[]);assert(passive.cards.every(card=>card.parent.tag==='body'));assert.equal(passive.cards.length,6);
 });
 test(surface+' existing inline control geometry bounded, source select and 44px shared affordances',()=>{
  assert.match(s,/\.ps-borrowed-stock-card\{[^}]*min-inline-size:0[^}]*max-inline-size:100%/);
  assert.match(s,/\.ps-borrowed-stock-card\{[^}]*padding:1rem;border:1px solid var\(--divider-color[^}]*background:var\(--card-background-color/);
  assert.match(s,/\.ps-borrowed-stock-card>ps-zone-action\{[^}]*padding:0;border:0;border-radius:0;background:transparent\}/);
  assert.match(s,/\.ps-borrowed-stock-card>\.ps-direct-media-controls\{border-block-start:1px solid var\(--divider-color[^}]*padding-block-start:\.4rem\}/);
  assert.match(s,/\.ps-direct-media-controls label:has\(>select\)\{[^}]*display:grid[^}]*min-inline-size:0[^}]*max-inline-size:100%[^}]*overflow-wrap:anywhere/);
  assert.match(s,/\.ps-direct-media-controls select\{[^}]*box-sizing:border-box[^}]*inline-size:100%[^}]*min-inline-size:0[^}]*max-inline-size:100%[^}]*min-height:44px/);
  assert.match(s,/\.ps-direct-media-controls label:has\(>select\)\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
  assert.match(s,/\.ps-direct-media-controls select\{[^}]*overflow:hidden;text-overflow:ellipsis;white-space:nowrap/);
  assert.match(s,/\.ps-direct-media-controls label:has\(>select\)\{[^}]*overflow:hidden;overflow:clip\}/);
  assert.match(s,/\.ps-direct-media-controls label:has\(>select\)>select:focus-visible\{outline-offset:-3px\}/);
  assert.match(s,/\.ps-direct-media-controls select\{[^}]*background:var\(--card-background-color[^}]*color:var\(--primary-text-color/);
 });
}
