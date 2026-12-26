'use strict';
// Actual showOverview, existing inventory name helpers and presence renderer;
// narrow fake DOM (no browser, no HA/transport).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
for(const file of ['../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/pilotsuite/web/app-panel/brain-v7.js']){
 const source=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const excerpt=(from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert(a>=0&&b>a);return source.slice(a,b);};
 const overview=excerpt('  function showOverview(focus=false){','  let scopedDevices='),helpers=excerpt('  function inventoryNameCollisions(rows){','  function mountCompleteInventory('),
  presence=excerpt('  function refreshOverviewPresence(){','  function timerActive('),
  focusDelivery=excerpt('function brainOverviewFocusDelivery(','// Local presentation continuity');
 const elem=(tag,classes,text='')=>({tag,className:classes,textContent:text,children:[],dataset:{},attrs:{},events:{},isConnected:true,hidden:false,
  append(...children){this.children.push(...children);},prepend(...children){this.children.unshift(...children);},
  setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;},toggleAttribute(k,v){if(v)this.attrs[k]='';else delete this.attrs[k];},
  addEventListener(k,fn){this.events[k]=fn;},focus(){this.events.focus?.();},scrollIntoView(){},querySelector(){return null;}});
 const clean=[{key:'binary_sensor.office_a',label:'Arbeitsbereich'},{key:'binary_sensor.office_b',label:'Arbeitsbereich'},{key:'binary_sensor.bath',label:'Badbereich'}];
 const env={elem,clean,stage:elem('div',''),list:elem('ul',''),regions:elem('div',''),mapActions:elem('div',''),status:elem('p',''),title:elem('h2',''),indexTitle:elem('summary',''),index:elem('details',''),instructions:elem('p',''),overviewRows:new Map(),view:{isConnected:true,dataset:{brainLevel:'overview'}},
  pins:[],drills:[],operates:[],reveals:[],highlights:[],latestStates:Object.fromEntries(clean.map(r=>[r.key,{entity_id:r.key,state:'off',attributes:{}}]))};
 const build=Function('env',`const {elem,clean,stage,list,regions,mapActions,status,title,indexTitle,index,instructions,overviewRows,view,pins,drills,operates,reveals,highlights,latestStates}=env;
 const no=()=>{},doc={createTextNode:text=>({tag:'#text',textContent:text}),activeElement:null};
 const presenceArrival={update(pin,was,state){if(was==='off'&&state==='on')throw Error('initial named overview does not create arrival');}};
 const scene={zoomTransfer:null,scope:{spatialOverview:true},manualCameraRevision:0,setSemanticGraph:no,highlightRegion:key=>highlights.push(key),setZonePresence:no,cancelFlight:no,cancelGesture:no,
 flyTo:key=>{reveals.push(key);return false;}};
 stage.getRootNode=()=>({activeElement:null});stage.querySelector=()=>null;
 regions.contains=pin=>regions.children.includes(pin);
 const button=(container,label,action)=>{const b=elem('button','',label);b.onclick=action;container.append(b);return b;};
 const marker=node=>{const pin=elem('button','',node.label);pin.title=node.label;pin.dataset.brainKey=node.key;pin.onclick=node.open;pins.push(pin);regions.append(pin);return pin;};
 const zoneSwatch=key=>elem('svg',''),onDrill=key=>drills.push(key),onSelect=key=>operates.push(key),cancelSearchFlight=no,flyToArrivedZone=no,
 withdrawDenseCoverage=no,clearPassiveTimers=no,clearSceneSearchCard=no,onOverview=no,resetActivePaths=no,reset=no,crumb=no,refreshSearch=no,setCameraScope=no,refreshLegend=no,focusMapOrList=no,
 searchKey=s=>s,brainSearchRomanized=s=>s,defaultAnatomy=false,embedded=false,mapFailed=false;
 let denseWithdrawn=false,scopedScenes=[],scopedSearchRuleBindings=[],ruleListReturn=null,rawEntityLabels=null,zone=null,rules=[],sensors=[],lights=[],fans=[],lightPage=0,
 selected=null,selectedSensor=null,selectedDevice=null,scopedPlayers=[],scopedCameras=[],scopedCovers=[],scopedConcrete=new Set(),scopedNames=new Map(),scopedStandaloneInventory=new Map(),manual=null,links=null,currentNodes=[],searchGeneration=0;
 ${helpers}${focusDelivery}${presence}${overview}showOverview();`);
 build(env);
 const rows=env.list.children,labels=rows.map(row=>row.children[0]),actions=rows.map(row=>row.children[3].children.filter(el=>el.tag==='button'));
 assert.equal(rows.length,3);assert.equal(env.pins.length,3);
 for(let i=0;i<2;i++){
  const id=clean[i].key,name=clean[i].label,qualified=name+' ('+id+')';
  assert.equal(labels[i].children.find(el=>el.className==='brain-inventory-identity')?.textContent,id,'exact visible secondary zone identity');
  assert.equal(env.pins[i].dataset.brainZoneName,name,'unchanged visible map caption and geometry basis');
  assert.equal(env.pins[i].getAttribute('aria-label'),qualified);
  assert.equal(env.pins[i].title,qualified+' · Nicht anwesend','presence refresh preserves identity');
  assert.deepEqual(actions[i].map(el=>el.getAttribute('aria-label')),['In '+qualified+' zoomen',qualified+' bedienen',qualified+' auf Karte zeigen']);
  env.pins[i].events.pointerenter({pointerType:'mouse'});assert.equal(env.stage.children.find(el=>el.className==='brain-zone-focus').textContent,qualified);
  env.pins[i].events.pointerleave();actions[i][0].focus();assert.equal(env.stage.children.find(el=>el.className==='brain-zone-focus').textContent,qualified);
  actions[i][0].onclick({isTrusted:false});actions[i][1].onclick();actions[i][2].onclick();assert.equal(env.stage.children.find(el=>el.className==='brain-zone-focus').textContent,qualified+' – auf der Karte nicht erreichbar; Namensliste nutzen.');
 }
 assert.deepEqual(env.drills,['binary_sensor.office_a','binary_sensor.office_b']);assert.deepEqual(env.operates,env.drills);assert.deepEqual(env.reveals,env.drills);
 assert.equal(labels[2].children.find(el=>el.className==='brain-inventory-identity'),undefined);
 assert.equal(env.pins[2].dataset.brainZoneName,'Badbereich');assert.equal(env.pins[2].getAttribute('aria-label'),null);assert.equal(env.pins[2].title,'Badbereich · Nicht anwesend');
 assert.deepEqual(actions[2].map(el=>el.getAttribute('aria-label')),['In Badbereich zoomen','Badbereich bedienen','Badbereich auf Karte zeigen']);
 console.log(file,'actual named overview distinct anchor identity and exact existing actions; unique zone/caption unchanged');
}
