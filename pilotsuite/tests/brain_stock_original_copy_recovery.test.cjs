'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=raw.indexOf('  function originalButton('),end=raw.indexOf('  function showSensor(',start);assert(start>=0&&end>start);
 const make=new Function('stockOriginalOnly','canEntityDetails','canOpenOriginalEntity','onEntityDetails','onOriginalEntity','button','memberName','cameraAdapter','scopedCameras','cameraOriginalNotice','elem','scopedDevices','openCameraDevice',raw.slice(start,end)+'return originalButton;');
 test(file+' actual eligible stock original uses correct label, ordinary integrated details unchanged and denied stays disabled',()=>{
  for(const stock of [true,false]){
   let called=0;const controls=[],button=(_slot,text,click)=>{const item={text,click,attrs:{},setAttribute(k,v){this.attrs[k]=v;}};controls.push(item);return item;};
   const open=make(stock,entity=>entity==='light.fixture',()=>false,()=>called++,()=>assert.fail('wrong opener'),button,()=> 'Fixture',null,[],false);
   const item=open({},'light.fixture','Original');assert.equal(item.text,stock?'Original in Home Assistant öffnen: Fixture':'Details in PilotSuite: Fixture');
   assert.equal(item.attrs['aria-label'],item.text);item.click();assert.equal(called,1);
   const denied=open({},'light.foreign','Original');assert(denied.disabled);assert.equal(called,1);
  }
  assert.match(raw,/stockOriginalOnly\|\|inlineEntityDetailsMode==='native'\?'Originalkarte von Home Assistant':'Integrierte PilotSuite-Karte'/);
 });

 test(file+' stock camera goes to explicit camera card, warns live and only deliberate Original invokes host',()=>{
 const id='camera.fixture',buttons=[],notes=[],slot={append(n){notes.push(n)}},button=(_slot,text,click)=>{const item={text,click,attrs:{},setAttribute(k,v){this.attrs[k]=v;}};buttons.push(item);return item;};let opened=0,drilled=0;
 const open=make(true,entity=>entity===id,()=>false,()=>opened++,()=>assert.fail('wrong opener'),button,()=> 'Camera',null,[id],true,(_tag,_class,text)=>({text}));
 const item=open(slot,id,'Camera');assert.equal(item.text,'Kamera in Home Assistant öffnen: Camera');assert.equal(item.attrs['aria-description'],'Die HA-Ansicht kann Livebild starten.');assert.equal(notes[0].text,'Die HA-Ansicht kann Livebild starten.');assert.equal(opened,0);item.click();assert.equal(opened,1);
 const a=raw.indexOf('  const marker=(node,index)=>{'),b=raw.indexOf('    m.title=node.label;',a);assert(a>0&&b>a);
 const marker=new Function('regions','button','cameraAdapter','scopedCameras','stockOriginalOnly','cameraOriginalNotice','canEntityDetails','openCameraDevice','onEntityDetails','onOriginalEntity',raw.slice(a,b)+'return m;};return marker;')({},button,null,[id],true,true,entity=>entity===id,entity=>{assert.equal(entity,id);drilled++;},()=>opened++,()=>assert.fail('wrong opener'));
 marker({label:'Camera',original:true,key:id},0).click();assert.equal(drilled,1);assert.equal(opened,1);
 });

 test(file+' actual visible action included in exact accessible label, native/list/secondary/camera and disabled authority unchanged',()=>{
  const entity='light.fixture',camera='camera.fixture',name='Leuchte A',context='3 · Ziel · '+name,notes=[],slot={append(node){notes.push(node);}};
  const makeCase=({local=false,available=true,stock=false,notice=false,adapter=null,groups=[],nameLookup=()=>name}={})=>{
   const buttons=[],events=[];
   const button=(_slot,text,callback)=>{const item={text,disabled:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;},activate(){if(!this.disabled)callback();}};buttons.push(item);return item;};
   const open=make(stock,()=>local,()=>available,(id,origin)=>events.push(['local',id,origin]),(id,origin)=>events.push(['original',id,origin]),button,nameLookup,adapter,[camera],notice,(_tag,_class,text)=>({text}),groups,id=>events.push(['camera',id]));
   return {buttons,events,open};
  };
  const names=[['Original in Home Assistant öffnen',name,'Original in Home Assistant öffnen: '+name],
    ['In Home Assistant öffnen',name,'In Home Assistant öffnen: '+name],['Originalentität öffnen',name,'Originalentität öffnen: '+name],
    [name,name,name+': in Home Assistant öffnen'],[context,context,context+': in Home Assistant öffnen']];
  for(const [visible,detail,accessible] of names){
   const f=makeCase();const control=f.open(slot,entity,visible,detail);assert.equal(control.text,visible);assert.equal(control.attrs['aria-label'],accessible);
   assert(accessible.includes(visible));assert.equal(f.events.length,0);control.activate();assert.deepEqual(f.events,[['original',entity,control]]);
  }
  for(const stock of [false,true])for(const detail of [name,context]){
   const f=makeCase({stock,local:true});const target=f.open(slot,entity,'Original in Home Assistant öffnen',detail);
   assert.equal(f.buttons.length,2);const primary=f.buttons[0];
   assert.equal(primary.text,(stock?'Original in Home Assistant öffnen: ':'Details in PilotSuite: ')+name);
   assert.equal(primary.attrs['aria-label'],primary.text);assert.equal(target.text,'Original in Home Assistant öffnen (neuer Tab)');
   assert.equal(target.attrs['aria-label'],target.text+': '+detail);
   assert.equal(target.attrs['aria-description'],'Öffnet die Originalansicht in einem neuen Home-Assistant-Tab.');
   assert.equal(f.events.length,0);primary.activate();target.activate();assert.deepEqual(f.events,[['local',entity,primary],['original',entity,target]]);
  }
  for(const detail of [null,name]){
   let looked=0;const f=makeCase({available:false,nameLookup:()=>{looked++;return 'Unbestätigter Name';}});
   const target=f.open(slot,'light.denied','Original in Home Assistant öffnen',detail);
   assert.equal(target.text,'Originaldialog hier nicht verfügbar');assert.equal(target.disabled,true);
   assert.equal(target.attrs['aria-label'],detail===null?undefined:target.text+': '+detail);
   target.activate();assert.deepEqual(f.events,[]);assert.equal(looked,0,'no new unauthorized name resolution');
  }
  const localOnly=makeCase({local:true,available:false});const only=localOnly.open(slot,entity,'Original in Home Assistant öffnen',name);
  assert.equal(localOnly.buttons.length,1);assert.equal(only.text,'Details in PilotSuite: '+name);only.activate();assert.deepEqual(localOnly.events,[['local',entity,only]]);
  const actualCamera=makeCase({notice:true,nameLookup:()=>name});const original=actualCamera.open(slot,camera,'Kamera in Home Assistant öffnen',context);
  assert.equal(original.text,'Kamera in Home Assistant öffnen');assert.equal(original.attrs['aria-label'],original.text+': '+name);
  assert.equal(original.attrs['aria-description'],'Die HA-Ansicht kann Livebild starten.');original.activate();assert.deepEqual(actualCamera.events,[['original',camera,original]]);
  for(const groups of [[{entities:[camera]}],[{entities:[camera]},{entities:[camera]}]]){
   const f=makeCase({adapter:{},groups});const target=f.open(slot,camera,'Kamera in Home Assistant öffnen',context);
   assert.equal(target.text,'Kamera in PilotSuite ansehen: '+name);assert.equal(target.disabled,groups.length!==1);target.activate();
   assert.deepEqual(f.events,groups.length===1?[['camera',camera]]:[]);
  }
 });
}
