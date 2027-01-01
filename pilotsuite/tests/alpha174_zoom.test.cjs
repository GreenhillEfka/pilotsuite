'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const renderer=()=>import('../pilotsuite/web/brain-scene-renderer.mjs');
const scope={zone_id:'z',snapshot_id:'s',revision:'r'};
const entities=[
  ['battery','sensor','fixture'],['lamp','light','fixture'],['timer','input_number'],
  ['diagnostic','sensor'],['report','binary_sensor','probe'],['other','sensor','probe']
];
function inventory(items){
  const rows=new Map(),devices=new Map();
  for(const [member_id,domain,device_id] of items){
    const row={member_id,domain,device_id,entity_id:domain+'.'+member_id,snapshot_id:scope.snapshot_id,
      label:member_id,status:'Aus',state:'off',quickTitle:domain==='light'?'Einschalten':null};
    rows.set(member_id,row);
    if(!device_id)continue;
    if(!devices.has(device_id))devices.set(device_id,{device_id,label:device_id,members:[]});
    devices.get(device_id).members.push(row);
  }
  return {rows,devices:[...devices.values()]};
}

// Use the existing renderer entry, delivered anatomy and both of its camera
// surfaces. Only the DOM, GL driver and HA action owner are test doubles.
async function mount(t,items=entities,change=()=>{},tools={},startAtHome=false){
  let contexts=0;
  const {renderBrainScene3D,connectBrainRules}=await renderer();
  const {BRAIN_DESIGN_MESH}=await import('../pilotsuite/web/brain-semantic-mesh.mjs');
  const {makeBrainGLProtocolFixture}=await import('./new_domain/brain-scene-renderer.test.mjs');
  const {rows,devices}=inventory(items);
  const gl=makeBrainGLProtocolFixture(assert),calls=[];
  const geometry=BRAIN_DESIGN_MESH.slots[0].geometry;
  const memberships=[...rows.keys()].map(id=>({id,basis:['direct']}));
  const scene={schema:'pilotsuite.passive-brain-scene/1',snapshot_id:'s',
    members:memberships.map(({id,basis})=>({id,snapshot_id:'s',memberships:[{...scope,basis}]})),
    zones:[{scope,zone:{...scope,memberships},geometry,geometry_status:'supplied',
      placements:memberships.map(membership=>({member_id:membership.id,membership,
        position_status:'supplied',position:geometry.center}))}]};
  t.mock.method(globalThis,'fetch',async url=>{
    const file=path.basename(url.pathname);
    assert.match(file,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',file)));
  });
  class Element extends EventTarget{
    children=[];style={setProperty(){}};dataset={};attrs={};value='';isConnected=true;
    scrollIntoView(){}
    get lastElementChild(){return this.children.at(-1);}
    append(...items){for(const i of items){i.parentElement=this;this.children.push(i);}}
    replaceChildren(...items){this.children=[];this.append(...items);}
    remove(){this.parentElement.children=this.parentElement.children.filter(i=>i!==this);}
    removeAttribute(k){delete this.attrs[k];}
    setAttribute(k,v){this.attrs[k]=v;}
    getBoundingClientRect(){return {width:600,height:500,left:0,top:0};}
    getContext(type){
      if(type==='webgl'){contexts++;return gl;}
      return {clearRect(){},drawImage(){},beginPath(){},arc(){},fillRect(){},
        moveTo(){},lineTo(){},fill(){},stroke(){}};
    }
    emit(type,args){this.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),args));}
    focus(){doc.activeElement=this;this.emit('focus');}
  }
  const doc={documentElement:{dataset:{brainAtlas:'anatomy-v1'}},
    defaultView:{Event,requestAnimationFrame(f){f();return 1;},cancelAnimationFrame(){}},
    createElement:()=>new Element()};
  const out=renderBrainScene3D(doc,scene,{selectedScope:scope,reducedMotion:true});
  t.after(()=>out.dispose());
  const host=new Element(),main=out.element;
  const walk=n=>[n,...n.children.flatMap(walk)],find=(n,cls)=>walk(n).find(e=>e.className===cls);
  const activate=id=>rows.get(id)?.quickTitle?{title:rows.get(id).quickTitle,invoke:()=>calls.push(id)}:null;
  change(rows);
  connectBrainRules(main,null,new Map(),rows,null,new Map([['z',[{id:'automation.x',refs:[rows.get('report')]}]]]),
    activate,{originalPoint:(id,origin,check)=>{assert.equal(check(),true);calls.push('ha:'+id);},...tools,host,devices,visit:id=>calls.push('card:'+id),original:id=>calls.push('original:'+id),
      more:id=>()=>calls.push('actions:'+id)});
  const ready=new Promise(resolve=>main.addEventListener('ps-atlas-ready',resolve,{once:true}));
  if(startAtHome){
    const show=surface=>{main.dataset.surface=surface;main.emit('ps-brain-surface');};
    show('none');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(contexts,0);
    assert.equal(fetch.mock.callCount(),0);
    show('segment');show('full');
    await ready;
    show('none');show('full');
    assert.equal(contexts,1);
  }else await ready;
  const initial=gl.matrices.at(-1);
  walk(main).find(e=>e.attrs['data-shape-id']).emit('click');
  return {initial,matrices:gl.matrices,walk,find,host,main,calls,rows,segment:find(host,'ps-segment-view'),
    canvas:find(main,'ps-brain-3d__canvas'),select:find(host,'ps-segment-select')};
}


test('HA labels are a second constraint and never replace zone membership',async()=>{
  const {brainPointFilter}=await renderer();
  const {rows}=inventory(entities);
  const badge={id:'reading',name:'Lesen'};
  rows.get('lamp').brainLabels={entity:[],device:[badge],directZone:false};
  rows.get('timer').brainLabels={entity:[badge],device:null,directZone:true};
  rows.get('other').brainLabels={entity:null,device:null,directZone:null};
  const inZone=[...rows.keys()].map(member_id=>({member_id}));
  const shown=(kind,key,positions=inZone)=>[...brainPointFilter(positions,rows,new Set(['timer']),kind,'',key)];
  assert.deepEqual(shown('all','id:reading'),['lamp','timer']);
  assert.deepEqual(shown('light','id:reading'),['lamp']);
  assert.deepEqual(shown('links','id:reading'),['timer']);
  assert.deepEqual(shown('all','indirect'),['lamp']);
  assert.deepEqual(shown('all','id:reading',[{member_id:'other'}]),[]);
  assert.deepEqual(shown('all','id:Lesen'),[]);
  const unclear=new Set();
  brainPointFilter(inZone,rows,new Set(),'all','','id:reading',unclear);
  assert.ok(unclear.has('other'));
  assert.ok(!unclear.has('timer')&&!unclear.has('lamp'));
  const unresolved=new Set();
  brainPointFilter(inZone,rows,new Set(),'all','','indirect',unresolved);
  assert.ok(unresolved.has('other')&&!unresolved.has('lamp'));
});

test('zone and Brain share the filter, point selection and quiet mode without firing actions',async t=>{
  const {captureBrainView,restoreBrainView}=await renderer();
  const {main,host,segment,walk,canvas,calls,select}=await mount(t,entities,rows=>{
    rows.get('lamp').brainLabels={entity:[{id:'reading',name:'Lesen'}],device:[],directZone:true,viaName:'Bridge West'};
  });
  const kind=(root,key)=>walk(root).find(e=>e.dataset.kind===key);
  const box=(root,key)=>walk(root).find(e=>e.dataset.display===key);
  const label=root=>walk(root).find(e=>e.className==='ps-brain-label');
  kind(main,'light').emit('click');
  label(host).value='id:reading';label(host).emit('change');
  assert.equal(label(main).value,'id:reading');
  assert.equal(kind(host,'light').attrs['aria-pressed'],'true');
  assert.equal(select.children.length,2);
  canvas.emit('keydown',{key:'+'});
  segment.emit('keydown',{key:'+'});
  assert.equal(host.dataset.points,'1');
  const quiet=box(main,'quick');
  quiet.checked=false;quiet.emit('change');
  assert.equal(box(host,'quick').checked,false);
  const point=walk(main).find(e=>e.className==='ps-brain-symbol'&&e.dataset.operable==='true');
  assert.ok(point);
  const xy={clientX:parseFloat(point.style.left)*6,clientY:parseFloat(point.style.top)*5};
  canvas.emit('click',xy);segment.emit('click',xy);
  assert.deepEqual(calls,['ha:lamp','ha:lamp']);
  assert.equal(walk(host).some(e=>e.dataset.directPart==='segment'),false);
  const primary=walk(main).find(e=>e.dataset.brainQuick==='');
  assert.equal(primary.hidden,true);
  primary.emit('click');
  assert.deepEqual(calls,['ha:lamp','ha:lamp']);
  const tags=box(main,'tags');
  tags.checked=true;tags.emit('change');
  assert.match(walk(main).find(e=>e.className==='ps-point-info').textContent,/Verbunden über Bridge West/);
  const saved=captureBrainView(main);
  quiet.checked=true;quiet.emit('change');
  assert.equal(primary.hidden,false);
  assert.equal(host.dataset.points,'1');
  kind(host,'all').emit('click');
  assert.equal(label(main).value,'');
  assert.equal(restoreBrainView(main,saved),true);
  assert.equal(captureBrainView(main).orbit.zoom,1.2);
  assert.equal(label(main).value,'id:reading');
  assert.equal(primary.hidden,true);
  assert.deepEqual(calls,['ha:lamp','ha:lamp']);
});

test('Alle Zonen startet ohne WebGL und Modellabruf, das erste Segment teilt den Kontext mit Brain',async t=>{
  const {main,calls}=await mount(t,entities,()=>{},{},true);
  assert.equal(main.dataset.geometry,'anatomy-v1');
  assert.deepEqual(calls,[]);
});

test('Favoriten folgen der Zone ohne ihre Entität zu verschieben',async t=>{
  let notify;
  const {main,walk,host,calls}=await mount(t,entities,()=>{},{watchPins:listener=>{
    notify=listener;listener(new Set(['diagnostic']));return ()=>{notify=null;};
  }});
  const stars=()=>walk(main).filter(n=>n.className==='ps-brain-symbol'&&n.dataset.favorite==='true');
  assert.equal(stars().length,1);
  assert.equal(stars()[0].dataset.large,'true');
  const position=()=>[stars()[0].style.left,stars()[0].style.top];
  const first=position();
  assert.equal(host.dataset.points,'4');
  notify(new Set(['outside']));
  assert.equal(stars().length,0);assert.equal(host.dataset.points,'3');
  notify(new Set(['diagnostic']));
  assert.deepEqual(position(),first);assert.deepEqual(calls,[]);
});

test('Start in Frontansicht und kürzere Kamerafahrt zur gegenüberliegenden Seite',async t=>{
  const {initial}=await mount(t);
  assert.ok(initial[3]>.65&&initial[11]<-.35,'Blick von der Stirn in Richtung Hinterkopf');
  const {interpolateSide}=await import('../pilotsuite/web/brain-orbit.mjs');
  const a=-.47,b=1;
  assert.equal(interpolateSide(a,b,0),a);
  assert.ok(interpolateSide(a,b,.5)<a);
  assert.ok(interpolateSide(b,a,.5)>b);
  assert.equal(interpolateSide(a,b,1),b);
  assert.equal(interpolateSide(0,1,.5),.5);
});

test('Gemeinsamer Gerätepunkt bleibt beim Wechsel der Entität stabil und folgt der sichtbaren Auswahl',async()=>{
  const {brainDeviceLayer,brainDeviceSpokes,brainCameraFrame}=await renderer();
  const c=[0,0,0],frame=brainCameraFrame({target:c,radius:1},1);
  const group={device_id:'a',label:'Licht'},other={device_id:'b',label:'Licht'};
  const groups=new Map([['x',group],['y',group],['z',group],['f',other]]);
  const points=['x','y','z','f'].map((member_id,i)=>({member_id,position:[i*.1,.2,.3],deviceCenter:c}));
  const layer=selected=>brainDeviceLayer(points,groups,null,null,null,{expanded:true,selected});
  const view=(sel,ids)=>brainDeviceSpokes(layer(sel),ids.map(id=>({id})),frame);
  const overview=brainDeviceLayer(points,groups,null,null);
  assert.equal(overview.markers[0].position,c);
  assert.ok(overview.links.every(p=>p.position===c));
  const result=view('x',['x','y','f']);
  assert.deepEqual(view('y',['x','y','f']),result);
  assert.deepEqual(result.lines,[c,points[0].position,c,points[1].position]);
  assert.equal(result.centres.length,1);
  assert.equal(result.centres[0].group,group);
  assert.deepEqual(view('y',['y','f']),{lines:[],centres:[]});
  const close=brainCameraFrame({target:points[2].position,radius:.05},1,[0,0,1]);
  const single=brainDeviceSpokes(layer('z'),[{id:'z'}],close,group);
  assert.deepEqual(single.centres,[],'cropped device centre has no hit area');
  assert.deepEqual(single.lines,[c,points[0].position,c,points[1].position,c,points[2].position],
    'only spokes to the zoomed family extend to the viewport edge');
});

test('Zone and Brain open with key groups and helpers, then reveal all local entities at 120%',async t=>{
  const {host,main,segment,canvas,walk,calls,select}=await mount(t);
  const markers=()=>walk(main).filter(x=>x.className==='ps-brain-symbol');
  assert.equal(host.dataset.points,'3'); // Fixture, referenced probe and timer. No diagnostic.
  assert.equal(markers().length,3);
  for(const screen of [segment,canvas])screen.emit('keydown',{key:'+'});
  assert.equal(host.dataset.points,'6');
  assert.equal(markers().length,6);
  assert.equal(select.children.length,7);
  for(const screen of [segment,canvas])screen.emit('keydown',{key:'Home'});
  assert.equal(host.dataset.points,'3');
  assert.equal(markers().length,3);
  assert.deepEqual(calls,[]);
});

test('A group with a single quick control selects the actual actuator, not its first sensor',async t=>{
  const {captureBrainView}=await renderer();
  const {host,main,walk,select,calls}=await mount(t);
  walk(host).find(x=>x.dataset.segmentDevice==='fixture').onclick();
  assert.equal(select.value,'lamp');
  const marker=walk(main).find(x=>x.className==='ps-brain-symbol'&&x.dataset.operable==='true');
  const canvas=walk(main).find(x=>x.className==='ps-brain-3d__canvas');
  canvas.emit('click',{clientX:parseFloat(marker.style.left)*6,clientY:parseFloat(marker.style.top)*5});
  assert.equal(captureBrainView(main).member_id,'lamp');
  assert.deepEqual(calls,[]);
  const quick=walk(main).find(x=>x.dataset.brainQuick==='');
  assert.equal(quick.hidden,false);
  quick.emit('click');
  assert.deepEqual(calls,['lamp']);
  walk(host).find(x=>x.dataset.directPart==='segment').onclick();
  assert.deepEqual(calls,['lamp','lamp']);
});

test('an explicit final point opens the HA original without reframing, the quick action only sends its command',async t=>{
  const {main,walk,canvas,calls}=await mount(t);
  canvas.emit('keydown',{key:'+'});
  assert.deepEqual(calls,[]);
  const lamp=walk(main).find(x=>x.className==='ps-brain-symbol'&&x.dataset.operable==='true');
  canvas.emit('click',{clientX:parseFloat(lamp.style.left)*6,clientY:parseFloat(lamp.style.top)*5});
  assert.deepEqual(calls,['ha:lamp']);
  const {captureBrainView}=await renderer();
  assert.equal(captureBrainView(main).orbit.zoom,1.2);
  assert.equal(canvas.attrs['data-card-origin'],'brain-point');
  walk(main).find(x=>x.dataset.brainQuick==='').emit('click');
  assert.deepEqual(calls,['ha:lamp','lamp']);
});

test('wheel finds the family from a painted expanded child and keeps the actuator in view at the limit',async t=>{
  const {captureBrainView,restoreBrainView}=await renderer();
  const members=Array.from({length:24},(_,i)=>[i===1?'report':i?'s'+i:'lamp',i?'sensor':'light','fixture']);
  const {main,canvas,walk,calls,matrices,segment,host}=await mount(t,members);
  const aim=()=>{
    const lamp=walk(main).find(x=>x.className==='ps-brain-symbol'&&x.dataset.operable==='true');
    assert.ok(lamp,'selected light is painted inside the frame');
    return {clientX:parseFloat(lamp.style.left)*6,clientY:parseFloat(lamp.style.top)*5};
  };
  canvas.emit('keydown',{key:'+'});
  canvas.emit('wheel',{...aim(),deltaY:-60});
  assert.equal(captureBrainView(main).device_id,'fixture');
  walk(host).find(x=>x.dataset.segmentDevice==='fixture').onclick();
  for(let i=0;i<10;i++)for(const c of [canvas,segment])c.emit('keydown',{key:'+'});
  const before=captureBrainView(main),position=aim();
  assert.equal(before.orbit.zoom,3.75);
  assert.equal(before.segment.zoom,3.75);
  assert.deepEqual(matrices.at(-1),matrices.at(-2));
  assert.deepEqual(calls,[]);
  canvas.emit('click',position);segment.emit('click',position);
  assert.deepEqual(calls,['ha:lamp','ha:lamp']);
  assert.deepEqual(aim(),position);
  assert.equal(captureBrainView(main).segment.zoom,3.75);
  assert.equal(restoreBrainView(main,JSON.parse(JSON.stringify(before))),true);
  assert.deepEqual(aim(),position);
  assert.deepEqual(calls,['ha:lamp','ha:lamp']);
});

test('Ambiguous device requires a choice; expanded selection preserves the exact entity and action scope',async t=>{
  const {host,select,segment,walk,calls,find}=await mount(t,[...entities,['lamp2','light','fixture']]);
  walk(host).find(x=>x.dataset.segmentDevice==='fixture').onclick();
  assert.equal(select.value,'');
  assert.equal(walk(host).some(x=>x.dataset.directPart==='segment'),false);
  find(host,'ps-segment-up').emit('click');
  segment.emit('keydown',{key:'+'});
  assert.ok(select.children.some(x=>x.value==='lamp2'));
  select.value='lamp2';select.emit('change');
  assert.equal(select.value,'lamp2');
  assert.equal(host.dataset.selectedDevice,'fixture');
  assert.deepEqual(calls,[]);
  walk(host).find(x=>x.dataset.directPart==='segment').onclick();
  assert.deepEqual(calls,['lamp2']);
  select.value='battery';select.emit('change');
  assert.equal(walk(host).some(x=>x.dataset.directPart==='segment'),false);
  walk(host).find(x=>x.dataset.cardOrigin==='segment').onclick();
  assert.deepEqual(calls,['lamp2','card:battery']);
});

test('A stale actuator cannot acquire controls via a group or the Brain point list',async t=>{
  const {main,walk,calls}=await mount(t,entities,rows=>rows.set('lamp',{...rows.get('lamp'),snapshot_id:'old'}));
  const quick=walk(main).find(x=>x.dataset.brainQuick==='');
  walk(main).find(x=>x.dataset.brainDevice==='fixture').emit('click');
  assert.equal(quick.hidden,true);
  walk(main).find(x=>x.attrs['data-brain-member']==='lamp').emit('click');
  assert.equal(quick.hidden,true);
  quick.emit('click');
  assert.deepEqual(calls,[]);
});

test('A retained shortcut cannot become the opposite action when the target state changes',async t=>{
  const {main,host,walk,calls,rows}=await mount(t);
  walk(host).find(x=>x.dataset.segmentDevice==='fixture').onclick();
  walk(main).find(x=>x.dataset.brainDevice==='fixture').emit('click');
  rows.get('lamp').quickTitle='Ausschalten';
  walk(main).find(x=>x.dataset.brainQuick==='').emit('click');
  walk(host).find(x=>x.dataset.directPart==='segment').onclick();
  assert.deepEqual(calls,[]);
});

test('Exact helper selection enters the existing HA catalog only on demand',async t=>{
  const {main,host,walk,calls,segment,select}=await mount(t);
  const more=root=>walk(root).find(x=>x.textContent==='Weitere HA-Aktionen');
  walk(host).find(x=>x.dataset.segmentMember==='timer').onclick();
  segment.emit('keydown',{key:'+'});
  assert.equal(select.value,'timer');
  walk(main).find(x=>x.attrs['data-brain-member']==='timer').emit('click');
  assert.deepEqual(calls,[]);
  more(main).emit('click');
  more(host).onclick();
  assert.deepEqual(calls,['actions:timer','actions:timer']);
});

test('Compact priority affects no link endpoints, and an explicit filter never shows a hidden sibling',async()=>{
  const {brainDeviceLayer}=await renderer();
  const {rows,devices}=inventory(entities);
  const points=[...rows.keys()].map((member_id,i)=>({member_id,position:[i/10,0,0]}));
  const groups=new Map(devices.flatMap(g=>g.members.map(m=>[m.member_id,g])));
  const highlights=new Set(['lamp','timer']);
  const layer=(visible,expanded=false)=>brainDeviceLayer(points,groups,null,visible,
    new Set(['lamp']),{highlights,expanded});
  const summary=layer(null);
  assert.deepEqual(summary.markers,[points[0],points[2]]);
  assert.equal(summary.links.length,6);
  assert.equal(summary.links[1].position,points[0].position);
  assert.deepEqual(layer(null,true).links,points);
  assert.deepEqual(layer(null,true).markers,points);
  const filtered=layer(new Set(['battery']));
  assert.deepEqual(filtered.markers,[points[0]]);
  assert.deepEqual(filtered.links,[points[0]]);
  assert.equal(filtered.large.size,0);
});

test('A native single climate target links to the existing HA command; sensor and ambiguous climate have no shortcut',async()=>{
  const {prepareHaZones}=await import('../pilotsuite/web/ha-zone-data.mjs');
  const {zoneFacts,climateIntent}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  const labels=['habitus_zone','z'].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[],add=(entity_id,state,attributes,anchor=false)=>{
    entities.push({entity_id,id:entities.length.toString(16).padStart(32,'0'),
      labels:anchor?['habitus_zone','z']:['z'],hidden_by:null,disabled_by:null,area_id:null});
    states.push({entity_id,state,attributes});
  };
  add('binary_sensor.z','on',{device_class:'occupancy'},true);
  add('climate.valid','heat',{temperature_unit:'°C',temperature:21});
  add('climate.range','heat_cool',{temperature_unit:'°C',target_temp_low:18,target_temp_high:21,temperature:20});
  add('climate.uncertain','heat',{temperature_unit:'°F',temperature:69,assumed_state:true});
  add('climate.wrongunit','heat',{temperature_unit:'°F',temperature:69,unit_of_measurement:'°C'});
  add('climate.unavailable','unavailable',{temperature_unit:'°C',temperature:21});
  add('sensor.room','21',{device_class:'temperature',unit_of_measurement:'°C',temperature:21});
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,programs:{}},'r1');
  const entries=zoneFacts(zones[0]).groups.climate;
  assert.equal(entries.length,6);
  for(const entry of entries){
    const intended=climateIntent(entry);
    if(entry.row.entity_id==='climate.valid'){
      assert.deepEqual(intended,{action:'climate.set_temperature',title:'Solltemperatur in HA einstellen',
        parameters:{temperature:21}});
    }else assert.equal(intended,null,entry.row.entity_id);
  }
});

test('The shared volume control requires a native capability and explicit apply; a stale or retired point cannot send',async()=>{
  const {mediaOptions}=await import('../pilotsuite/web/ha-profile.mjs');
  const {attachVolume}=await import('../pilotsuite/web/ha-zone-controls.mjs');
  class Element{
    children=[];style={};dataset={};isConnected=true;
    setAttribute(){}
    append(...items){this.children.push(...items);}
  }
  const host=new Element();host.ownerDocument={createElement:()=>new Element()};
  const row={entity_id:'media_player.test',domain:'media_player'},value={state:'playing'};
  const entry={row,value,options:mediaOptions(value.state,{supported_features:1,volume_level:.4})};
  const calls=[],actions={openQuick:(...args)=>{calls.push(args);}};
  let selected=true;
  const current=()=>selected;
  assert.equal(attachVolume(host,entry,actions,current,'Test'),null);
  entry.options=mediaOptions(value.state,{supported_features:4,volume_level:.4});
  const control=attachVolume(host,entry,actions,current,'Test','segment-volume');
  const [label,button]=control.box.children,[,slider]=label.children;
  assert.equal(slider.value,'40');
  slider.value='55';slider.oninput();
  assert.equal(calls.length,0);
  await button.onclick();
  assert.equal(calls.length,1);assert.equal(calls[0][0],row);
  assert.equal(calls[0][3],'media_player.volume_set');assert.deepEqual(calls[0][4],{volume_level:.55});
  slider.value='60';selected=false;await button.onclick();
  assert.equal(calls.length,1);
  selected=true;entry.options=mediaOptions('paused',{supported_features:4});control.refresh();
  assert.ok(control.box.hidden&&button.disabled&&slider.disabled);
  await button.onclick();assert.equal(calls.length,1);
});

test('The overview and the opened segment keep the same local centres, even for shared identities',async t=>{
  const {brainRegionMarkers,brainShapeKeys}=await renderer();
  t.mock.method(globalThis,'fetch',async url=>{
    const name=path.basename(url.pathname);
    assert.match(name,/^brain-anatomy-(?:indices-v1\.bin|vertices-v1\.bin|segments-v1\.json)$/);
    return new Response(fs.readFileSync(path.join(__dirname,'../pilotsuite/web/app-panel',name)));
  });
  const {forView}=await import('../pilotsuite/web/brain-atlas.mjs');
  const {rows,devices}=inventory(entities);
  const shapes=await forView(brainShapeKeys.slice(0,13));
  for(const [i,shape] of shapes.entries()){
    const local={...scope,zone_id:'zone'+i};
    const binding={scope:local,positions:[...rows.keys()].map(member_id=>({member_id}))};
    const overview=brainRegionMarkers(shape,binding,{scope:local,rows:[...rows.values()],devices});
    const detail=brainRegionMarkers(shape,binding,{scope:{...local},devices,rows:[...rows.values()].reverse()
      .map(row=>({...row,label:'Renamed',state:'on'}))});
    assert.ok(overview[0].deviceCenter);
    assert.deepEqual(overview[0].deviceCenter,overview[1].deviceCenter);
    assert.deepEqual(overview,detail);
    for(const foreign of [{zone_id:'other'},{snapshot_id:'other'},{revision:'old'}]){
      const loose=brainRegionMarkers(shape,binding,{scope:{...local,...foreign},rows:rows.values(),devices});
      assert.equal(loose.some(p=>p.deviceCenter),false);
    }
  }
});

test('Direct refresh carries only a star for the exact scoped identity, never a missing or replaced member',async()=>{
  const {profileFor,profilePinKey}=await import('../pilotsuite/web/ha-profile.mjs');
  const key='a'.repeat(64),identity='registry:'+'b'.repeat(32);
  const m={member_id:identity,entity_id:'light.ceiling',device_id:'one',domain:'light',label:'Lamp',snapshot_id:'s'};
  const make=(patch={},scopePatch={},owner=key,rows=true)=>{
    const current={...scope,tag:'zone',anchor:'binary_sensor.local',...scopePatch};
    const list=rows?[{...m,snapshot_id:current.snapshot_id,...patch}]:[];
    const zone={scope:current,input:{deviceContent:{entity_metadata:list}}};
    return {view_keys:{[current.zone_id]:owner},zones:[zone]};
  };
  const view=make(),star=profilePinKey(view,view.zones[0],m),pins=new Set([star]);
  assert.ok(star);
  const next=make({label:'Other name',state:'on'},{snapshot_id:'fresh',revision:'new'});
  assert.deepEqual(profileFor(next,pins).pinSelection(),pins);
  assert.deepEqual(profileFor(next).pinSelection(),new Set());
  for(const changed of [make({entity_id:'light.other'}),make({member_id:'registry:'+'c'.repeat(32)}),
    make({device_id:'elsewhere'}),make({snapshot_id:'old'}),make({domain:'switch'}),make({}, {zone_id:'other'}),
    make({}, {tag:'other'}),make({}, {anchor:'binary_sensor.new'}),make({},{},'c'.repeat(64)),
    make({},{},null),make({},{},key,false),{...next,draft_scope:'d'.repeat(64)}]){
    const empty=profileFor(changed,pins).pinSelection();
    assert.equal(empty.size,0);
    assert.equal(profileFor(next,empty).pinSelection().size,0);
  }
});

for(const size of [24,40,76])test('Ganzes Gerät preserves a selected child, rotation and every sibling at sizes '+size,async t=>{
  const {captureBrainView}=await renderer();
  const rows=Array.from({length:size},(_,i)=>[i?'s'+i:'report',i?'sensor':'light','fixture']);
  const {walk,main,host,canvas,segment,calls}=await mount(t,rows);
  walk(host).find(el=>el.dataset.segmentDevice==='fixture').onclick();
  walk(main).find(el=>el.dataset.brainDevice==='fixture').emit('click');
  const check=()=>{
    const all=walk(main).filter(el=>el.className==='ps-brain-symbol');
    assert.equal(all.length,size);
    for(const symbol of all){
      const x=parseFloat(symbol.style.left)*6,y=parseFloat(symbol.style.top)*5;
      assert.ok(x>=16&&x<=584&&y>=16&&y<=484,'retain border for the symbol');
    }
    const snap=captureBrainView(main);
    assert.equal(snap.member_id,'report');
    assert.equal(snap.segmentMember,'report');
    for(const root of [main,host])assert.equal(walk(root).find(el=>el.className==='ps-point-count').textContent,size+' im Gerät');
    return snap;
  };
  for(const surface of [canvas,segment])surface.emit('keydown',{key:'+'});
  for(let i=0;i<8;i++){
    for(const surface of [canvas,segment])surface.emit('keydown',{key:'ArrowRight'});
    check();
  }
  for(let i=0;i<8;i++)for(const surface of [canvas,segment])surface.emit('keydown',{key:'+'});
  const deep=captureBrainView(main);
  assert.equal(deep.orbit.zoom,3.75);assert.equal(deep.segment.zoom,3.75);
  for(const id of ['s'+(size-1),'report']){
    walk(main).find(el=>el.attrs['data-brain-member']===id).emit('click');
    const list=walk(host).find(el=>el.attrs['aria-label']==='Entität im Gerät');
    list.value=id;list.emit('change');
    const chosen=captureBrainView(main);
    assert.deepEqual(chosen.orbit,deep.orbit);
    assert.deepEqual(chosen.segment,deep.segment);
    for(const key of ['member_id','segmentMember','mainAnchor','segmentAnchor'])assert.equal(chosen[key],id,key);
  }
  for(const root of [main,host]){
    const back=walk(root).find(el=>el.className==='ps-whole-device');
    assert.equal(back.hidden,false);
    back.emit('click');
  }
  const full=check();
  for(const key of ['orbit','segment'])assert.deepEqual(full[key],{...deep[key],zoom:1});
  assert.deepEqual(calls,[]);
});

// Both views draw the actual device family at its original coordinates.
for(const [size,quick] of [[7,false],[8,false],[24,true]])test('Device entry frames all '+size+
  ' siblings on both surfaces'+(quick?' with one shortcut':''),async t=>{
  const items=Array.from({length:size},(_,i)=>[i?'part'+i:'report',i===0&&quick?'light':'sensor','fixture']);
  const {host,main,walk,calls,matrices}=await mount(t,items);
  walk(host).find(el=>el.dataset.segmentDevice==='fixture').onclick();
  walk(main).find(el=>el.dataset.brainDevice==='fixture').emit('click');
  const symbols=walk(main).filter(el=>el.className==='ps-brain-symbol');
  assert.equal(host.dataset.points,String(size));
  assert.equal(symbols.length,size);
  // Same heading and 6:5 aspect: both camera matrices must match.
  assert.deepEqual(matrices.at(-2),matrices.at(-1));
  const radii=symbols.map(el=>Math.hypot((parseFloat(el.style.left)-50)*6,(parseFloat(el.style.top)-50)*5));
  assert.ok(Math.max(...radii)<200,'room for icons at the edge');
  if(size>=8)assert.ok(Math.max(...radii)>110,'large family should use the available view');
  else assert.ok(Math.max(...radii)<100,'small family keeps its context');
  if(quick){
    const {captureBrainView,restoreBrainView}=await renderer();
    const saved=JSON.parse(JSON.stringify(captureBrainView(main))),family=matrices.at(-1);
    assert.equal(saved.member_id,'report');
    walk(main).find(el=>el.attrs['data-brain-member']==='report').emit('click');
    assert.notDeepEqual(matrices.at(-1),family,'explicit member selection zooms farther');
    assert.equal(restoreBrainView(main,saved),true);
    assert.deepEqual(matrices.at(-1),family,'restore keeps implicit selection at family scale');
  }
  assert.deepEqual(calls,[]);
});

test('A lit switch never turns the lamp marker on, even after live changes',async t=>{
  const items=[['report','light','fixture'],['relay','switch','fixture']];
  const {host,main,walk,calls,rows}=await mount(t,items,map=>Object.assign(map.get('relay'),{state:'on',status:'Ein'}));
  const {brainPointInfo,refreshBrainReadings}=await renderer();
  const group={device_id:'fixture',members:[...rows.values()]};
  const devices=[walk(host).find(el=>el.dataset.segmentDevice==='fixture'),
    walk(main).find(el=>el.dataset.brainDevice==='fixture')];
  const check=(power,pattern)=>{
    for(const button of devices){
      assert.equal(button.dataset.power,power);
      assert.match(button.textContent,pattern);
    }
    const symbol=walk(main).find(el=>el.className==='ps-brain-symbol');
    assert.equal(symbol.dataset.power,power);
    assert.equal(symbol.dataset.symbol,'device');
  };
  check('mixed',/Gemischt.*Licht aus.*Schalter ein/);
  assert.equal(brainPointInfo('report',null,rows,'s').power,'off');
  assert.equal(brainPointInfo('relay',null,rows,'s').power,'on');
  assert.equal(brainPointInfo('report',group,rows,'s',new Set(['report'])).power,'off');
  assert.equal(brainPointInfo('report',group,rows,'other').power,null);
  const update=(id,state,text)=>assert.equal(refreshBrainReadings(main,new Map([[id,{state,text}]])),true);
  update('report','on','Ein');
  check('on',/Licht ein.*Schalter ein/);
  update('report','unavailable','Nicht verfügbar');
  check('unknown',/Licht offen.*Schalter ein/);
  update('relay','off','Aus');
  update('report','on','Ein');
  check('mixed',/Gemischt.*Licht ein.*Schalter aus/);
  const kind=walk(host).find(e=>e.className==='ps-point-group');
  kind.value='switch';kind.emit('change');
  for(const state of ['off','on']){
    update('report',state,state==='off'?'Aus':'Ein');
    for(const button of [walk(host).find(el=>el.dataset.segmentDevice==='fixture'),
      walk(main).find(el=>el.dataset.brainDevice==='fixture'),walk(main).find(el=>el.className==='ps-brain-symbol')]){
      assert.equal(button.dataset.power,'off');
      assert.doesNotMatch(button.textContent||'',/Gemischt|Licht ein/);
    }
  }
  assert.deepEqual(calls,[]);
});

test('Dense Brain: choose the nearest centre or child, including narrow segment touch targets',async()=>{
  const {pickProjectedPoint}=await renderer();
  const centre={group:{device_id:'fixture'},x:.5,y:.5};
  const child={member_id:'sensor-13'};
  for(const [width,offset,near,radius] of [[393,.72,6.84,5],[320,1.26,5.28,4],[1280,.5,12,5]]){
    const gap=offset+near;
    const icon={id:child.member_id,x:.5+gap/width,y:.5,radius,large:width===1280};
    const at=(px,icons=[icon],centres=[centre])=>
      pickProjectedPoint(icons,[child],2*px/width,0,width,295,centres);
    assert.equal(at(offset),centre);
    assert.equal(at(gap),child);
    assert.equal(at(gap-.5),child);
    assert.equal(at(gap/2),null,'equidistant targets have no unambiguous winner');
    assert.equal(at(-9),null);
    assert.equal(at(offset,[icon],[]),child,'no hidden device hit');
    const sibling={...icon,id:'another',x:.5+(gap-2)/width};
    assert.equal(at(gap-1,[icon,sibling]),null,'two tied children do not fall through to the centre');
    assert.equal(at(gap-1,[sibling,icon]),null);
    assert.equal(at(0,[]),centre);
    assert.equal(at(0,[],[]),null);
  }
});
