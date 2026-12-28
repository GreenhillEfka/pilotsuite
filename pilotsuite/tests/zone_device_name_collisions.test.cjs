'use strict';
// Exact shipped Zone renderers, inert DOM only. Identity labels never add a
// candidate, a query, a control action or a different navigation target.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const repo=path.resolve(__dirname,'../..'),anchor='binary_sensor.fixture';
const first={entity:'light.first',name:'Lampe'},second={entity:'light.second',name:'Lampe'},
  unique={entity:'light.unique',name:'Küche'},third={entity:'switch.third',name:'Lampe'},
  unknown={entity:'light.foreign',name:'Küche'},wrong={entity:'sensor.hidden',name:'Lampe'};
function cut(source,start,end,offset=0){const a=source.indexOf(start,offset),b=source.indexOf(end,a+start.length);assert(a>=offset&&b>a);return source.slice(a,b);}
function memoryDOM(){
  let root;const make=tag=>new Node(tag);
  class Node{
    constructor(tag){this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.attrs={};this.events={};this.hidden=false;this.open=false;this.value='';this.textContent='';}
    get isConnected(){return this===root||!!this.parent?.isConnected}
    append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
    prepend(node){node.parent=this;this.children.unshift(node);}
    insertBefore(node,before){const i=this.children.indexOf(before);assert(i>=0);node.parent=this;this.children.splice(i,0,node);}
    replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
    setAttribute(k,v){this.attrs[k]=String(v);}
    addEventListener(k,fn){this.events[k]=fn;}
    contains(n){return this===n||this.children.some(c=>c.contains(n));}
    get firstElementChild(){return this.children[0]??null;}
    querySelector(tag){return this.children.find(n=>n.tag===tag);}
    focus(){root.activeElement=this;}
    click(){this.onclick?.();}
  }
  root=make('shadow');root.activeElement=null;
  return {root,make,document:{createElement:make},all:function all(n){return [n,...n.children.flatMap(all)];}};
}
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
  const raw=fs.readFileSync(path.join(repo,file),'utf8');
  const overviewSrc=cut(raw,'      if(overview&&scopeSearchCurrent())','      if(overview&&Array.isArray(row.search_rooms)',raw.indexOf('  workspaceZoneCards('));
  const finderSrc=cut(raw,'  mountWorkspaceDeviceFinder(','  historyDescriptor('),collisionSrc=cut(raw,'function psWorkspaceDeviceCollisionRows(','function psZoneGlyph()');
  const searchKey=new Function('return ({'+cut(raw,'  workspaceSearchKey(','  workspaceFavorites(')+'}).workspaceSearchKey;')();
  function overview(row,{borrowed=true,allowed=[first,second,unique,third]}={}){
    const mem=memoryDOM(),entry=mem.make('entry'),devices=[],opticalItems=new Set(),events=[];mem.root.append(entry);
    let live=true;
    const receipt={current:()=>live,canSearch:(id,d)=>live&&id===row.anchor&&allowed.includes(d)};
    const panel={ha:{panelContract:{borrowedOriginalOnly:borrowed}},workspaceSearchKey:searchKey,historySource:()=>false,offline:false,
      selectWorkspaceLocation:(...args)=>events.push(args),showNativeBrain(){throw Error('no unrelated navigation');},call(){throw Error('no query');}};
    new Function('overview','row','entry','devices','document','borrowedOptical','overviewOptical','opticalItems','scopeSearchCurrent','lightSourceCurrent',overviewSrc).call(panel,true,row,entry,devices,mem.document,borrowed,receipt,opticalItems,()=>receipt.current(),null);
    return {entry,devices,links:devices.flat().map(d=>d.link),events,panel,retire(){live=false;} ,opticalItems};
  }
  test(file+' overview collisions count only admitted distinct identities in this zone, preserve kind and exact target',()=>{
    const row={anchor,name:'Zone',search_lights:[first,first,second,unique,unknown,wrong],search_outlets:[third]};
    for(const borrowed of [true,false]){
      const f=overview({...row,search_lights:borrowed?row.search_lights:[first,first,second,unique,wrong]},{borrowed});
      assert.deepEqual(f.devices.map(g=>g.map(t=>t.link.textContent)),[['Lampe (light.first)','Lampe (light.second)','Küche'],['Lampe (switch.third)']]);
      assert.deepEqual(f.devices.map(g=>g.map(t=>t.name)),[['lampe','lampe','kuche'],['lampe']],'search keys unchanged');
      assert.deepEqual(f.links.map(l=>l.attrs['aria-label']),['Lichtkarte öffnen: Lampe (light.first) · Zone','Lichtkarte öffnen: Lampe (light.second) · Zone','Lichtkarte öffnen: Küche · Zone','Steckdosenkarte öffnen: Lampe (switch.third) · Zone']);
      f.links[1].click();f.links[3].click();assert.deepEqual(f.events,[[anchor,null,second.entity],[anchor,null,third.entity]]);
      f.panel.offline=true;f.links[0].click();f.panel.offline=false;
      f.links[1].parent=null;f.links[1].click();
      if(borrowed){f.retire();f.links[0].click();}
      assert.equal(f.events.length,2);
    }
    const f=overview(row,{allowed:[first,unique]});
    assert.deepEqual(f.links.map(l=>l.textContent),['Lampe','Küche']);
    const other=overview({anchor:'binary_sensor.other',name:'Andere Zone',search_lights:[first]});
    assert.deepEqual(other.links.map(l=>l.textContent),['Lampe']);
  });
  test(file+' overview visually identical NFC/whitespace labels use original exact IDs, same-ID repeat does not collide',()=>{
    const a={entity:'light.a',name:'Le\u0301uchte  A'},b={entity:'light.b',name:'Léuchte A'};
    const mixed=overview({anchor,name:'Zone',search_lights:[a,b]},{allowed:[a,b]});
    assert.deepEqual(mixed.links.map(l=>l.textContent),[a.name+' (light.a)',b.name+' (light.b)']);
    const one=overview({anchor,name:'Zone',search_lights:[a,a]},{allowed:[a]});
    assert.deepEqual(one.links.map(l=>l.textContent),[a.name]);
  });
  function finder(rows,initiallyEligible=rows){
    const mem=memoryDOM(),section=mem.make('section');section.append(mem.make('h2'),mem.make('body'));mem.root.append(section);
    const events=[],allowed=new Set(initiallyEligible),receipt={current:()=>true},shortcuts={seq:1,anchor,data:{},receipt:{get:()=>receipt,listen:()=>{}}};
    const panel={anchor,room:null,seq:1,isConnected:true,nativeView:null,offline:false,shadowRoot:mem.root,workspaceSearchKey:searchKey,
      deviceObservation:()=>({current:true,text:''}),workspaceShortcutIdentity:(_d,_a,r)=>r.entity.startsWith('light.')?{registry_id:'registry:'+r.entity}:null,call(){throw Error('no query');}};
    const run=new Function('document',collisionSrc+'return ({'+finderSrc+'}).mountWorkspaceDeviceFinder')(mem.document);
    const detail=run.call(panel,section,'Licht',rows,row=>events.push(row.entity),shortcuts,{rowCurrent:row=>allowed.has(row)});
    detail.open=true;const input=mem.all(detail).find(n=>n.tag==='input'),results=detail.children.at(-1),pins=detail.children[1].children[1],hint=mem.all(detail).find(n=>n.className==='ps-device-finder-enter-hint');
    const search=value=>{input.value=value;input.events.input();};
    const names=()=>results.children.map(item=>item.children[0].children[0].textContent);
    return {panel,detail,input,results,pins,hint,events,allowed,search,names,enter(){let prevented=false;input.events.keydown({key:'Enter',preventDefault(){prevented=true;}});return prevented;}};
  }
  test(file+' finder and session pins distinguish only exact same-name eligible rows, tap and Enter retain original target',()=>{
    const f=finder([first,second,unique,unknown],[first,second,unique]);
    f.search('Küche');assert.deepEqual(f.names(),['Küche']);assert(f.enter());assert.deepEqual(f.events,[unique.entity]);
    f.search('Lampe');assert.deepEqual(f.names(),['Lampe (light.first)','Lampe (light.second)']);assert(!f.enter());
    assert.equal(f.results.children[0].children[1].attrs['aria-label'],'Lampe (light.first) für diese Ansicht anheften oder lösen');
    f.results.children[0].children[1].click();f.results.children[1].children[1].click();
    assert.deepEqual(f.pins.children.map(li=>li.children[0].textContent),['Lampe (light.first)','Lampe (light.second)']);
    assert.equal(f.pins.children[1].children[1].attrs['aria-label'],'Lampe (light.second) Sprungmarke lösen');
    f.pins.children[1].children[0].click();f.results.children[0].children[0].click();
    assert.deepEqual(f.events,[unique.entity,second.entity,first.entity]);
    const old=f.results.children[1].children[0];f.allowed.delete(second);old.click();
    assert.equal(f.events.length,3);assert.deepEqual(f.names(),['Lampe']);assert.equal(f.pins.children.length,0,'revoked pin receipt retained');
    old.click();assert.equal(f.events.length,3);assert(f.enter());assert.deepEqual(f.events,[unique.entity,second.entity,first.entity,first.entity]);
    f.panel.offline=true;assert(!f.enter());f.results.children[0].children[0].click();assert.equal(f.events.length,4);
  });
  test(file+' finder ignores duplicate same identity and malformed identity in collision count, does not alter match cap',()=>{
    const malformed={entity:'light./private',name:'Lampe'},duplicate={...first};
    const f=finder([first,duplicate,malformed]);f.search('Lampe');assert.deepEqual(f.names(),['Lampe','Lampe','Lampe']);
    const many=Array.from({length:13},(_,i)=>({entity:'light.same_'+i,name:'Lampe'}));
    const capped=finder(many);capped.search('Lampe');
    assert.equal(capped.results.children.length,12);assert.deepEqual(capped.names(),many.slice(0,12).map(row=>row.name+' ('+row.entity+')'));assert(!capped.enter());
    capped.search('same_0');assert.equal(capped.results.children.length,0,'IDs are display-only; no search expansion');
  });
}
