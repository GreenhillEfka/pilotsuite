'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
for(const file of ['../../custom_components/pilotsuite_single_action/native_brain.js','../pilotsuite/web/app-panel/brain-v7.js']){
 const raw=fs.readFileSync(path.resolve(__dirname,file),'utf8'),start=raw.indexOf('  function originalButton('),end=raw.indexOf('  function showSensor(',start);assert(start>=0&&end>start);
 const make=new Function('stockOriginalOnly','canEntityDetails','canOpenOriginalEntity','onEntityDetails','onOriginalEntity','button','memberName','cameraAdapter','scopedCameras','cameraOriginalNotice','elem',raw.slice(start,end)+'return originalButton;');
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
}
