'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../custom_components/pilotsuite_single_action');
const load=file=>fs.readFileSync(path.join(root,file),'utf8');

class Node {
  constructor(tag){this.tagName=tag;this.textContent='';this.nodes=[];this.handlers={};this.style={};
    this.fields={};this.ownerDocument=doc;this.isConnected=true;this._open=false;}
  set open(value){const prior=this._open;this._open=!!value;if(prior!==this._open)this.onMutation?.([{oldValue:prior?'':null}]);}
  get open(){return this._open;}
  append(...nodes){this.nodes.push(...nodes);}
  replaceChildren(...nodes){this.nodes=nodes;}
  get childElementCount(){return this.nodes.filter(node=>node instanceof Node).length;}
  setAttribute(name,value){this.fields[name]=value;}
  addEventListener(name,fn){this.handlers[name]=fn;}
  remove(){this.isConnected=false;}
  contains(node){return this===node||this.nodes.some(child=>child instanceof Node&&child.contains(node));}
  focus(){doc.activeElement=this;}
}
const doc={createElement:tag=>new Node(tag),activeElement:null,visibilityState:'visible',addEventListener(){},removeEventListener(){}};
class MutationObserver{constructor(fn){this.fn=fn;}observe(node,options){assert.deepEqual(Array.from(options.attributeFilter),['open']);node.onMutation=this.fn;}disconnect(){}}
const find=(node,fn)=>[...(fn(node)?[node]:[]),...(node?.nodes||[]).flatMap(n=>find(n,fn))];
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {resolve,promise};};
const srcToModule=(file,names)=>vm.runInNewContext(
  load(file).replace(/^export /gm,'')+'\n({'+names.join(',')+'});'
);
const modules={
  './zone-activity-v2.js':srcToModule('zone_activity_panel.js',['mountZoneActivity']),
  './zone-scene-capture-v1.js':srcToModule('zone_scene_capture_view.js',['drawZoneSceneCapture']),
};
let Panel;
vm.runInNewContext(load('zone.js').replace(/\bimport\(/g,'loadImport('),{
  document:doc,MutationObserver,HTMLElement:class{},customElements:{get:()=>null,define:(_,value)=>{Panel=value;}},
  loadImport:async path=>{assert.ok(Object.hasOwn(modules,path),path);return modules[path];}
});
(async()=>{
  const anchor='binary_sensor.fake_zone',host=new Node('main'),log=[];
  const data={zone:anchor,revision:'recorder',timeline:[{at:'2026-01-01T10:00:00Z',label:'Bewegung'}],
    actions:[{at:'2026-01-01T10:00:00Z',id:'a',label:'Altlicht',reversible:true},
      {at:'2026-01-01T10:00:00Z',id:'b',label:'Zweites Altlicht',reversible:true}]};
  const scene={anchor,rows:[{name:'Aktuelles Licht',entity:'light.fixture',state:{state:'off'}}]};
  const connection={connected:true,addEventListener(){},removeEventListener(){}};
  const panel=Object.assign(Object.create(Panel.prototype),{seq:1,anchor,ha:{user:{id:'fixture',is_admin:true},connection},
    connection,shadowRoot:host,call:(op,scope)=>{
      log.push([op,scope.anchor]);const wait=deferred();pending.push(wait);return wait.promise;
    }});
  const pending=[];
  panel.mountNativeZoneActivity(anchor,{},1);
  panel.mountNativeSceneCapture(anchor,1);
  const [history,preview]=host.nodes;
  const toggle=(node,open)=>{node.open=open;return node.handlers.toggle?.()??Promise.resolve();};
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(log,[['zone_activity',anchor]],'initial timeline read, no proof or write');
  let sceneRead=toggle(preview,true);
  await toggle(history,false);
  panel.connection=panel.ha.connection={...connection};
  pending[0].resolve(data);pending[1].resolve(scene);
  await sceneRead;await settle();
  assert.equal(find(host,n=>n?.className==='ps-zone-activity').length,0);
  assert.equal(find(host,n=>n?.tagName==='fieldset').length,0);
  await toggle(preview,false);
  await toggle(history,true);await settle();
  assert.equal(log.length,2,'old timeline cannot read after connection identity changes');
  panel.mountNativeZoneActivity(anchor,{},1);
  const currentHistory=host.nodes.at(-1);
  sceneRead=toggle(preview,true);
  pending[2].resolve(data);pending[3].resolve(scene);
  await sceneRead;await settle();
  assert.equal(find(host,n=>n?.className==='ps-zone-activity').length,1);
  assert.equal(find(host,n=>n?.textContent==='Noch keine Schaltaktionen.').length,0);
  assert.deepEqual(find(currentHistory,n=>n?.tagName==='button').map(n=>n.textContent),['Zonenverlauf aktualisieren'],'only read-only refresh, no Undo or batch actions');
  assert.equal(find(preview,n=>n?.tagName==='button').length,0,'scene capture remains read-only');
  assert.match(find(preview,n=>n?.tagName==='textarea')[0].value,/"state": "off"/);
  assert.deepEqual(log,[['zone_activity',anchor],['scene_capture_preview',anchor],['zone_activity',anchor],['scene_capture_preview',anchor]]);
  console.log('native R5 same-zone fixture: concurrent reads, close, connection change, restoration, no write routes');
})().catch(err=>{console.error(err);process.exitCode=1;});
