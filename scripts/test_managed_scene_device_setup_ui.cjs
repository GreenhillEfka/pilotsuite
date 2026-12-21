'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
class Node {
  constructor(tag){this.tagName=tag;this.nodes=[];this.isConnected=true;}
  append(...nodes){this.nodes.push(...nodes);}
  replaceChildren(...nodes){this.nodes.forEach(node=>{node.isConnected=false;});this.nodes=nodes;}
  setAttribute(){}
  focus(){this.focused=true;}
}
let Panel;
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
  document:{createElement:tag=>new Node(tag)},HTMLElement:class{},
  customElements:{get:()=>null,define:(_,ctor)=>{Panel=ctor;}},
});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function run(){
  const p=Object.create(Panel.prototype),body=new Node('main'),calls=[];
  let pending=null;
  Object.assign(p,{seq:1,ha:{user:{id:'fixture',is_admin:true}},connection:{},
    workspaceSection:()=>({body}),
    call(op,msg){
      assert.equal(op,'managed_scene_device_setup');calls.push({...msg});
      return new Promise(resolve=>{pending=resolve;});
    }
  });
  const control=name=>body.nodes[1].nodes.find(node=>node.textContent===name);
  p.mountNativeSceneDeviceSetup(1);
  assert.deepEqual(calls,[]);
  control('Szenenaktionsgerät prüfen').onclick();pending({status:'not_provisioned'});await flush();
  control('Geräte-Einrichtung prüfen').onclick();pending({status:'preview',proof:'fixture'});await flush();
  assert.equal(control('Virtuelles Gerät anlegen').focused,true);
  control('Abbrechen').onclick();pending({status:'not_provisioned'});await flush();
  assert.deepEqual(calls.map(x=>x.operation),['status','preview','status']);
  control('Geräte-Einrichtung prüfen').onclick();pending({status:'preview',proof:'other'});await flush();
  const confirm=control('Virtuelles Gerät anlegen');
  confirm.onclick();confirm.onclick();
  pending({status:'provisioned'});await flush();
  assert.equal(calls.filter(x=>x.operation==='confirm').length,1);
  assert.equal(calls.at(-1).confirmed,true);assert.match(body.nodes[0].textContent,/Keine Szene/);
  const old=body.nodes.length;
  p.mountNativeSceneDeviceSetup(1);
  body.nodes.splice(0,old);
  control('Szenenaktionsgerät prüfen').onclick();
  p.connection={};pending({status:'not_provisioned'});await flush();
  assert.equal(control('Geräte-Einrichtung prüfen'),undefined);
  console.log('native scene device setup UI: explicit confirm, cancel, one shot and stale/connection fence');
}
run().catch(err=>{console.error(err);process.exitCode=1;});
