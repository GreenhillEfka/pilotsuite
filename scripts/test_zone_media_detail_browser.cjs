'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const text=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone_media_detail.js'));
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage({viewport:{width:320,height:900}});
    await page.route('https://fixture.invalid/**',r=>r.fulfill({
      contentType:r.request().resourceType()==='image'?'image/svg+xml':'text/html',
      body:r.request().resourceType()==='image'?'<svg xmlns="http://www.w3.org/2000/svg"/>':'<main></main>'
    }));
    await page.goto('https://fixture.invalid/');
    await page.evaluate(async src=>{
      window.sent=[];
      const {mountZoneMediaDetail}=await import('data:text/javascript;base64,'+src);
      window.detail=mountZoneMediaDetail(document.querySelector('main'),{
        anchor:'work',entity:'media_player.test',onAction:async action=>{
          window.sent.push(action);
          if(window.delay)await new Promise(resolve=>{window.finish=resolve;});
          return {submitted:true};
        }
      });
      window.data={anchor:'work',entity:'media_player.test',readable:true,name:'Player',revision:'r1',
        state:{entity_id:'media_player.test',state:'playing',attributes:{source:'HDMI 1',
          media_title:'Testtitel',entity_picture:'/api/media_player_proxy/media_player.test?token=sample',
          volume_level:0}},
        capabilities:{play:true,pause:true,volume:true,remote:{authorized:true,anchor:'work',
          player:'media_player.test',entity:'remote.test',registry_id:'a'.repeat(32),keys:['left','select','shell','select']}}};
      window.detail.update(window.data);
    },text.toString('base64'));
    await page.getByText('Wiedergabe · Testtitel · Quelle: HDMI 1').waitFor();
    assert.match(await page.getByRole('img',{name:'Albumcover'}).getAttribute('src'),/token=sample/);
    assert.equal(await page.getByRole('slider').inputValue(),'0');
    assert.equal(await page.getByRole('slider',{name:'Lautstärke',exact:true}).getAttribute('aria-valuetext'),'0 Prozent');
    assert.equal(await page.getByRole('button',{name:'shell'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'OK',exact:true}).count(),1);
    assert.deepEqual(await page.evaluate(()=>window.sent),[]);
    await page.getByRole('button',{name:'Pause'}).click();
    await page.getByRole('status').getByText('Befehl gesendet.').waitFor();
    await page.getByRole('button',{name:'OK',exact:true}).click();
    await page.getByRole('status').getByText('Befehl gesendet.').waitFor();
    await page.getByRole('slider').press('ArrowRight');
    await page.getByRole('status').getByText('Befehl gesendet.').waitFor();
    assert.equal(await page.getByRole('slider').evaluate(el=>document.activeElement===el),true);

    assert.deepEqual((await page.evaluate(()=>window.sent))[1],{anchor:'work',entity:'media_player.test',revision:'r1',kind:'remote',key:'select',remote_entity:'remote.test',remote_registry_id:'a'.repeat(32)});
    assert.deepEqual((await page.evaluate(()=>window.sent)).map(({kind,key,value})=>[kind,key??value??null]),
      [['pause',null],['remote','select'],['volume',0.01]]);
    await page.evaluate(()=>{
      window.data.state.attributes.entity_picture='https://unauthorized.invalid/cover.png';
      window.data.capabilities.remote.anchor='foreign';
      window.detail.update(window.data);
    });
    assert.equal(await page.getByRole('img').count(),0);
    assert.equal(await page.getByRole('group',{name:'Fernbedienung'}).count(),0);
    await page.evaluate(()=>{window.delay=true;});
    await page.getByRole('button',{name:'Pause'}).click();
    await page.getByRole('status').getByText('Befehl wird geprüft …').waitFor();
    await page.getByRole('slider').evaluate(el=>{
      el.value='3';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    });
    assert.equal(await page.getByRole('slider').inputValue(),'0');
    assert.equal(await page.evaluate(()=>window.sent.length),4);
    await page.evaluate(()=>window.detail.update({...window.data,entity:'media_player.foreign'}));
    await page.getByText('Medienstatus nicht verfügbar.').waitFor();
    assert.equal(await page.getByRole('button').count(),0);
    await page.evaluate(()=>window.detail.update(window.data));
    assert.equal(await page.getByRole('button',{name:'Pause'}).isDisabled(),true);
    await page.evaluate(async()=>{window.finish();await new Promise(resolve=>setTimeout(resolve,0));});
    assert.equal(await page.getByRole('status').textContent(),'');
    assert.equal(await page.getByRole('button',{name:'Pause'}).isEnabled(),true);
    await page.evaluate(()=>window.detail.destroy());
    assert.equal(await page.evaluate(()=>window.sent.length),4);
    console.log('WebKit: exact scope, trusted cover, title/source, zero volume, explicit controls, fixed remote keys, no open/close commands');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
