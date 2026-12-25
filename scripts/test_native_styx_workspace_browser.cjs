'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,393]){
   const page=await browser.newPage({viewport:{width,height:820}});
   await page.route('**/*',route=>route.abort());
   await page.setContent('<ps-zone-action></ps-zone-action>');
   await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    host.ha={user:{id:'fixture',is_admin:true},panels:{}};
    host.workspace=true;host.offline=false;
    window.reads=[];window.rejectStyx=false;
    host.call=async(kind,payload)=>{
     window.reads.push({kind,...payload});
     if(kind!=='dialog'||window.rejectStyx)throw Error('fixture');
     return {answer:'Büro: Das Präsenzsignal ist aktiv. Kein Geräteauftrag.',code:'presence',choices:[]};
    };
    host.draw('Habitus-Zonen','Fixture');
   });
   const nav=page.getByRole('navigation',{name:'PilotSuite',exact:true});
   const address=page.url();
   await nav.getByRole('button',{name:'Styx · Zonenauskunft',exact:true}).click();
   await page.getByText(/Freier Chat und Anbietereinstellungen sind nicht Teil/).waitFor();
   await page.getByText('Freier Textchat ist in dieser Home-Assistant-Anbindung nicht bestätigt. Die lokale Zonenauskunft bleibt verfügbar.',{exact:true}).waitFor();
   await page.locator('ps-zone-action').evaluate(host=>{
    const adjacent=document.createElement('output');
    adjacent.textContent='Unberührter Nachbarbereich';
    host.shadowRoot.append(adjacent);
    window.styxAdjacent=adjacent;
   });
   const field=page.getByRole('textbox',{name:'Frage zur Zone',exact:true});
   const send=page.getByRole('button',{name:'Auskunft prüfen',exact:true});
   const read=()=>page.evaluate(()=>window.reads);
   const example=page.getByRole('group',{name:'Beispielfragen einsetzen'});
   await example.getByRole('button',{name:'Lichtfunktionen',exact:true}).click();
   assert.equal(await field.inputValue(),'Was kann das Licht in [Bereich]?');
   assert.ok(await field.evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>=16),'mobile field avoids input focus zoom');
   await example.getByRole('button',{name:'Präsenzsignal',exact:true}).click();
   assert.equal(await field.inputValue(),'Ist die Präsenz in [Bereich] aktiv?');
   assert.equal(await field.evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'[Bereich]');
   assert.deepEqual(await read(),[],'example is an editable draft, not a request');
   await send.click();
   assert.deepEqual(await read(),[],'unchanged placeholder never leaves the form');
   assert.match(await field.evaluate(e=>e.validationMessage),/Name.*Home-Assistant-Bereich/);
   assert.ok(await example.evaluate(e=>[...e.querySelectorAll('button')].every(button=>{
    const rect=button.getBoundingClientRect();
    return rect.height>=44&&rect.right<=innerWidth+1;
   })));
   const question='Ist die Präsenz im Büro aktiv?';
   await field.fill(question);await send.click();
   await page.getByText(/Büro: Das Präsenzsignal ist aktiv/).waitFor();
   assert.equal(await page.evaluate(()=>window.styxAdjacent.isConnected),true,'local answer preserves adjacent UI');
   assert.deepEqual(await read(),[{kind:'dialog',question}]);
   await page.getByRole('button',{name:'Frage bearbeiten',exact:true}).click();
   assert.equal(await field.inputValue(),question);
   assert.equal(await field.evaluate(e=>e===e.getRootNode().activeElement),true);
   assert.equal((await read()).length,1,'editing the answer must not retry');
   await page.evaluate(()=>window.rejectStyx=true);
   await send.click();
   await page.getByText(/Auskunft derzeit nicht verfügbar/).waitFor();
   assert.equal(await page.evaluate(()=>window.styxAdjacent.isConnected),true,'local error preserves adjacent UI');
   await page.getByRole('button',{name:'Frage bearbeiten',exact:true}).click();
   assert.equal(await field.inputValue(),question);
   assert.equal(await field.evaluate(e=>e===e.getRootNode().activeElement),true);
   assert.deepEqual(await read(),[{kind:'dialog',question},{kind:'dialog',question}]);
   assert.equal(page.url(),address,'same native panel');
   assert.equal(await example.getByRole('button',{name:/Aktuelle Zone einsetzen/}).count(),0);
   await page.locator('ps-zone-action').evaluate(host=>{
    host.ha.connection={};
    host.anchor='binary_sensor.buero';
    window.reads=[];
    host.call=(kind,payload)=>{
      window.reads.push({kind,...payload});
      return new Promise(resolve=>{window.resolveExample=resolve;});
    };
    host.showNativeStyx({focus:true});
   });
   await field.fill('Was kann das Licht im Büro?');
   await field.evaluate(e=>{e.focus();e.setSelectionRange(13,18);});
   await page.evaluate(()=>window.resolveExample({styx_presence_example:{area:'Büro',draft:'„Büro“: Ist das Präsenzsignal aktiv?'}}));
   const contextual=example.getByRole('button',{name:'Aktuelle Zone einsetzen: Büro'});
   await contextual.waitFor();
   assert.equal(await field.inputValue(),'Was kann das Licht im Büro?');
   assert.equal(await field.evaluate(e=>e===e.getRootNode().activeElement&&e.selectionStart===13&&e.selectionEnd===18),true);
   await contextual.press('Enter');
   assert.equal(await field.inputValue(),'„Büro“: Ist das Präsenzsignal aktiv?');
   assert.equal(await field.evaluate(e=>e===e.getRootNode().activeElement&&e.selectionStart===e.value.length),true);
   assert.deepEqual(await read(),[{kind:'workspace',anchor:'binary_sensor.buero',include_styx_example:true}]);
   await example.getByRole('button',{name:'Temperatur',exact:true}).click();
   assert.equal(await field.inputValue(),'Wie ist die Temperatur in [Bereich]?');
   await contextual.press('Enter');
   assert.equal(await field.inputValue(),'Wie ist die Temperatur in „Büro“?');
   assert.equal(await field.evaluate(e=>e===e.getRootNode().activeElement&&e.selectionStart===e.value.length),true);
   assert.deepEqual(await read(),[{kind:'workspace',anchor:'binary_sensor.buero',include_styx_example:true}],'temperature draft uses existing receipt, no automatic dialog');
   await page.locator('ps-zone-action').evaluate(host=>{
    host.showNativeStyx({draft:'Meine eigene Frage',focus:true});
    host.anchor='binary_sensor.terrasse';
    window.resolveExample({styx_presence_example:{area:'Büro',draft:'„Büro“: Ist das Präsenzsignal aktiv?'}});
   });
   assert.equal(await contextual.count(),0,'a late result from another zone must not appear');
   assert.equal(await field.inputValue(),'Meine eigene Frage');
   await page.close();
   console.log(`native Styx ${width}px: optional examples, no placeholder request, read only on submit, original question restored after answer/error`);
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
