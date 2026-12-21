'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    page.setDefaultTimeout(5000);
    await page.route('http://pilot-fixture.test/**',r=>r.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
    await page.goto('http://pilot-fixture.test/');
    await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
    await page.evaluate(()=>{
      const panel=document.querySelector('ps-zone-action');
      const connection=Object.assign(new EventTarget(),{connected:true});
      const key='binary_sensor.anchor';
      const original={connection,user:{id:'fixture',is_admin:false},states:{},
        entities:{[key]:{labels:['a','b']}},
        async callWS(message){
          window.requests.push(message);
          if(message.type.endsWith('/workspace'))return {zones:[{anchor:key,name:window.nameNext,state:'on'},
            ...Array.from({length:4},(_,i)=>({anchor:key+i,name:'Weitere Zone '+i,state:'on'}))]};
          throw Error('unexpected '+message.type);
        }};
      window.requests=[];window.nameNext='Vorher';panel.hass=original;
      window.snapshot=(labels,name)=>{window.nameNext=name;panel.hass={...original,entities:{[key]:{labels}}};};
    });
    const panel=page.locator('ps-zone-action');
    await panel.getByText('Vorher',{exact:true}).first().waitFor();
    await page.evaluate(()=>window.snapshot(['b','a'],'Kein Umbau'));
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>window.requests.length),1);
    const search=panel.getByRole('searchbox').first();
    // A normal focused control is not replaced. Blur with no edit permits refresh.
    await search.focus();
    await page.evaluate(()=>{window.snapshot(['a','c'],'Zwischen');window.snapshot(['a','d'],'Nachher');});
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>window.requests.length),1);
    await search.evaluate(el=>el.blur());
    await panel.getByText('Nachher',{exact:true}).first().waitFor();
    assert.equal(await page.evaluate(()=>window.requests.length),2);
    await search.fill('Nachher');
    await search.evaluate(el=>el.blur());
    await page.evaluate(()=>window.snapshot(['new'],'Nicht überschreiben'));
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>window.requests.length),2);
    assert.equal(await search.inputValue(),'Nachher');
    await page.evaluate(()=>{window.snapshot(['queued'],'Nicht mehr verbunden');document.querySelector('ps-zone-action').remove();});
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>window.requests.length),2);
    assert.equal(await page.evaluate(()=>window.requests.every(r=>r.type==='pilotsuite_single_action/workspace')),true);
    console.log('native workspace label refresh: stable order, debounced exact reads, focus/edits/disconnect protected');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
