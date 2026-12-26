'use strict';
// Extract both shipped renderers. Only the DOM, stock controls and workspace response are inert.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const labels=['Licht','Medien','Klima','Schalter und Steckdosen','Lüftung'];
function fixture(src,admin,{climate=true,switchDevice=true,fan=false,empty=false,hiddenClimate=false,lease=true}={}){
 const state={reads:0,opens:0,samples:0,originals:[],stock:[]};
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.hidden=false}
  get parentElement(){return this.parentNode}
  get childElementCount(){return this.children.length}
  get isConnected(){return this===root||!!this.parentNode?.isConnected}
  getClientRects(){return this.isConnected&&!this.hidden&&!this.noLayout?[{}]:[]}
  append(...nodes){for(const node of nodes){assert(!node.parentNode);node.parentNode=this;this.children.push(node)}}
  remove(){if(this.parentNode)this.parentNode.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null}
  after(node){node.remove();this.parentNode.children.splice(this.parentNode.children.indexOf(this)+1,0,node);node.parentNode=this.parentNode}
  insertBefore(node,before){assert(!node.parentNode);assert.equal(before.parentNode,this);this.children.splice(this.children.indexOf(before),0,node);node.parentNode=this}
  setAttribute(key,v){this.attrs[key]=v}
  matches(q){return q.split(',').some(x=>x.startsWith('.')?(this.className||'').split(' ').includes(x.slice(1)):x===this.tag)}
  querySelectorAll(q){return this.children.flatMap(c=>[...(c.matches(q)?[c]:[]),...c.querySelectorAll(q)])}
  querySelector(q){return this.querySelectorAll(q)[0]}
  focus(){state.focus=this}
  scrollIntoView(){state.scrolled=this}
 }
 const root=new Node('shadow'),doc={createElement:t=>new Node(t),hidden:false};
 const Panel=new Function('document','psZoneGlyph','return class {'+src+'}')(doc,()=>new Node('glyph'));
 const members=Array.from({length:12},(_,i)=>({entity:'light.demo_'+i,name:'Lampe '+i}));
 members.push({entity:'media_player.radio',name:'Radio'});
 if(switchDevice)members.push({entity:'switch.plug',name:'Stecker'});
 if(fan)members.push({entity:'fan.vent',name:'Lüfter'});
 const data={zone:'Test',presence:'on',members,thermostats:climate?[{entity:'climate.heat',name:'Heizung'}]:[],
  readings:[{kind:'illuminance',entity:'sensor.lux',name:'Fenster',value:0,unit:'lx'}]};
 const ha={user:{id:'a',is_admin:admin},canOpenBorrowedBrainZone:()=>true,panelContract:{borrowedOriginalOnly:true},connection:{connected:true},
  get states(){state.samples++;return {}},
  registerBorrowedBinarySnapshot({onReady,onRetire}){
   if(!lease)return false;
   state.retire=onRetire;onReady(null,{current:()=>true,watchState:()=>({stop(){}})});return true;
  },
  mountBorrowedStockControl({entity}){const node=new Node('stock');node.entity=entity;state.stock.push(node);return node}
 };
 const ctx=Object.assign(new Panel(),{ha,anchor:'binary_sensor.test',seq:0,isConnected:true,offline:false,shadowRoot:root,ownerDocument:doc,
  setNativeWorkspaceView(view){this.nativeView=view},draw(t,msg){assert(!msg.includes('nicht bestätigt'),msg)},
  workspaceZoneMenuName:t=>t,workspacePresence:()=>new Node('p'),syncWorkspacePresence(){},
  workspaceSection(title,kind,options){const created=Panel.prototype.workspaceSection.call(this,title,kind,options);if(hiddenClimate&&kind==='climate')created.body.noLayout=true;return created;},
  mountWorkspaceReading(el,row){el.textContent=row.value+' '+row.unit},mountWorkspaceInlineHistory(){},
  async call(type){assert.equal(type,'workspace');state.reads++;return data},
  createWorkspaceDeviceControl(a,row,current,options){
   if(empty&&row.entity==='climate.heat')return null;
   assert(current()&&options.openDetails);const node=new Node('original');node.entity=row.entity;
   node.embedded={openDetails(){state.opens++}};state.originals.push(node);return node;
  },mountBorrowedMini(){root.append(new Node('mini'))}
 });
 return {state,root,ctx};
}
for(const [surface,file] of [['Native','custom_components/pilotsuite_single_action/zone.js'],['App mirror','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']]){
 const s=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const part=(a,b)=>{const x=s.indexOf('  '+a+'('),y=s.indexOf('  '+b+'(',x);assert(x>0&&y>x);return s.slice(x,y)};
 const src=part('workspaceSection','workspaceLocation')+part('mountWorkspaceLocationNav','workspaceShortcutInstance')+part('async showBorrowedWorkspace','sceneFavorites');
 test(surface+' native room keeps the original threshold, full section list and stale guard',()=>{
  const {ctx,root,state}=fixture(src,true);
  const refresh=ctx.mountWorkspaceJumps(ctx.seq,{path:'room'});
  ctx.workspaceSection('Licht','light');ctx.workspaceSection('Reinigung','vacuum');
  const extra=ctx.workspaceSection('Szenen','scene',{hidden:true}).section;
  const nav=root.querySelector('.ps-zone-jumps');refresh();assert(nav.hidden);
  extra.hidden=false;refresh();assert(!nav.hidden);assert.equal(nav.attrs['aria-label'],'Bereiche dieses Teilraums');
  const buttons=nav.querySelectorAll('button');assert.deepEqual(buttons.map(b=>b.textContent),['Licht','Reinigung','Szenen']);
  buttons[2].onclick();assert.equal(state.focus,extra.querySelector('h2'));
  root.querySelector('.ps-zone-jump-return').onclick();assert.equal(state.focus,buttons[2]);
  ctx.seq++;buttons[0].onclick();assert.equal(state.focus,buttons[2]);
 });
 for(const admin of [false,true]){
  const name=surface+(admin?' admin':' member');
  for(const [suffix,options,wanted,cardCount] of [
   ['original three',{switchDevice:false},labels.slice(0,3),14],
   ['full four',{},labels.slice(0,4),15],
   ['three without climate',{climate:false},[labels[0],labels[1],labels[3]],14],
   ['all five',{fan:true},labels,16],
   ['empty climate excluded',{empty:true},[labels[0],labels[1],labels[3]],14],
   ['nonpainted climate excluded',{hiddenClimate:true},[labels[0],labels[1],labels[3]],15]
  ])test(name+' '+suffix+' exact mounted primary groups jump in place and restore focus',async()=>{
   const {ctx,root,state}=fixture(src,admin,options);await ctx.showWorkspace();
   const allSections=root.querySelectorAll('.ps-workspace-section'),sections=allSections.filter(c=>c.getClientRects().length&&c.children[1]?.getClientRects().length&&c.children[1]?.childElementCount>0),headings=sections.map(c=>c.querySelector('h2'));
   assert.deepEqual(headings.map(h=>h.textContent),wanted);
   const nav=root.querySelector('.ps-location-nav');
   assert.deepEqual(nav.querySelectorAll('button').map(b=>b.textContent),['Alle Zonen','Diese Zone im Brain',...(admin?['Automationen','Szenen','Habitus-Engine']:[])]);
   const menus=root.querySelectorAll('.ps-zone-jumps').filter(c=>!c.hidden);
   assert.equal(menus.length,1,'one visible group menu');
   const menu=menus[0],buttons=menu.querySelectorAll('button');
   assert.equal(menu.attrs['aria-label'],'Bereiche dieser Zone');assert.deepEqual(buttons.map(b=>b.textContent),wanted);
   assert.deepEqual(root.children,[nav,root.querySelector('.ps-zone-presence-first'),root.querySelector('.metric-grid'),menu,...allSections,root.querySelector('mini')]);
   assert.equal(state.focus,undefined);
   for(const [i,button] of buttons.entries()){
    assert.equal(button.type,'button');button.onclick();
    assert.equal(state.focus,headings[i]);assert.equal(state.scrolled,headings[i]);assert.equal(headings[i].tabIndex,-1);
    const back=root.querySelector('.ps-zone-jump-return');assert.equal(back.textContent,'Zur Bereichsauswahl');
    assert.equal(root.children[root.children.indexOf(sections[i])+1],back);back.onclick();
    assert.equal(state.focus,button);assert.equal(state.scrolled,button);assert(!back.isConnected);
   }
   for(const [tag,nodes] of [['original',state.originals],['stock',state.stock]]){
    assert.equal(nodes.length,cardCount);assert.equal(root.querySelectorAll(tag).length,cardCount);
    assert(root.querySelectorAll(tag).every((node,i)=>node===nodes[i]));
   }
   const stale=buttons[2];state.focus=null;
   ctx.ha.user.id='b';stale.onclick();assert.equal(state.focus,null);ctx.ha.user.id='a';
   sections[0].hidden=true;stale.onclick();assert.equal(state.focus,null);sections[0].hidden=false;
   ctx.anchor='binary_sensor.elsewhere';stale.onclick();assert.equal(state.focus,null);
   ctx.anchor='binary_sensor.test';stale.onclick();const back=root.querySelector('.ps-zone-jump-return');assert(back.isConnected);
   // Both current jump and return must revalidate exact attached, visible,
   // nonempty section/body/heading identities, not only the old labels.
   const selected=sections[2],body=selected.children[1],heading=headings[2];
   const blocked=()=>{state.focus=null;state.scrolled=null;stale.onclick();back.onclick();assert.equal(state.focus,null);assert.equal(state.scrolled,null);assert(back.isConnected)};
   body.hidden=true;blocked();body.hidden=false;
   body.noLayout=true;blocked();body.noLayout=false;
   const stock=body.children.slice();for(const child of stock)child.remove();blocked();body.append(...stock);
   body.remove();const foreign=new root.constructor('div');foreign.append(new root.constructor('original'));selected.append(foreign);blocked();foreign.remove();selected.append(body);
   heading.remove();const replacement=new root.constructor('h2');replacement.textContent=heading.textContent;selected.insertBefore(replacement,body);blocked();replacement.remove();selected.insertBefore(heading,body);
   assert.equal(state.reads,1);assert.equal(state.opens,0);back.onclick();assert.equal(state.focus,stale);assert(!back.isConnected);
   stale.onclick();assert(back.isConnected);state.retire();assert(!menu.isConnected&&!back.isConnected);state.focus=null;back.onclick();stale.onclick();
   assert.equal(state.focus,null);assert.equal(state.reads,1);assert.equal(state.opens,0);assert.equal(state.samples,0);
  });
  test(name+' no menu for fewer than three nonempty or unconfirmed device groups',async()=>{
   for(const options of [{climate:false,switchDevice:false},{empty:true,switchDevice:false},{hiddenClimate:true,switchDevice:false},{lease:false}]){
    const {ctx,root,state}=fixture(src,admin,options);await ctx.showWorkspace();
    assert.equal(root.querySelectorAll('.ps-zone-jumps').length,0);
    assert(root.querySelector('mini')||options.lease===false);assert.equal(state.reads,1);assert.equal(state.opens,0);
   }
  });
 }
}
