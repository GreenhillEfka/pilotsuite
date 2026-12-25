'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const stopOnly=process.argv.includes('--stop');
  const stopCase=process.env.PS_MEDIA_STOP_CASE;
  if(stopCase&&(!stopOnly||!['native320','native1280','app320','app1280'].includes(stopCase)))throw Error('Invalid exact media STOP case');
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH}),missing=[];
  try{for(const app of [false,true])for(const width of [320,1280]){
    if(stopOnly&&stopCase&&stopCase!==(app?'app':'native')+width)continue;
    const text=await fs.readFile(path.join(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-media-detail-v1.js':'../custom_components/pilotsuite_single_action/zone_media_detail.js'));
    const page=await browser.newPage({viewport:{width,height:900}});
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
    if(stopOnly){
      const root=page.locator('.ps-media-detail'),name='Stoppen (HA-Funktion)';
      const stop=root.getByRole('button',{name,exact:true});
      const sent=()=>page.evaluate(()=>window.sent);
      const current=(status,attrs,capabilities,revision='r2')=>page.evaluate(({status,attrs,capabilities,revision})=>window.detail.update({anchor:'work',entity:'media_player.test',readable:true,name:'Player',revision,state:{entity_id:'media_player.test',state:status,attributes:attrs},capabilities}),{status,attrs,capabilities,revision});
      // STOP capability is supplied by the existing scoped server projection.
      // An unsupported provider has no STOP capability even with the bit. The
      // pure extracted backend tests separately establish provider denial.
      await current('playing',{supported_features:4096,media_title:'Aktueller Titel'},{stop:true});
      await root.getByText('Wiedergabe · Aktueller Titel',{exact:true}).waitFor();
      assert(await stop.isEnabled());assert.equal(await root.locator('[data-media-control]').count(),1);
      assert.deepEqual(await sent(),[]);
      const old=await stop.elementHandle();
      for(const [status,attrs,caps,revision] of [
        ['playing',{supported_features:4096},{},'r3'],
        ['playing',{supported_features:1},{stop:true},'r3'],
        ['playing',{supported_features:4096,group_members:['media_player.test','media_player.peer']},{stop:true},'r3'],
        ['playing',{supported_features:4096},{stop:true,sonos_group_singleton:true},'r3'],
        ['playing',{supported_features:4096,assumed_state:true},{stop:true},'r3'],
        ['playing',{supported_features:4096,restored:true},{stop:true},'r3'],
        ['playing',{supported_features:4096},{stop:true,universal_read_only:true},'r3'],
        ['idle',{supported_features:4096},{stop:true},'r3'],
        ['off',{supported_features:4096},{stop:true},'r3'],
        ['playing',{supported_features:4096},{stop:true},'']
      ]){
        await current(status,attrs,caps,revision);
        assert.equal(await root.locator('button:enabled,input:enabled,select:enabled').count(),0);
        await old.evaluate(el=>el.click());assert.deepEqual(await sent(),[]);
      }
      await current('playing',{supported_features:4096,media_title:'Aktueller Titel'},{stop:true},'r4');
      await old.evaluate(el=>el.click());assert.deepEqual(await sent(),[]);
      await page.evaluate(()=>window.delay=true);
      await stop.click();
      await page.getByRole('status').getByText('Befehl wird geprüft …',{exact:true}).waitFor();
      assert.equal(await stop.getAttribute('aria-disabled'),'true');
      await stop.evaluate(el=>el.click());assert.deepEqual(await sent(),[{anchor:'work',entity:'media_player.test',revision:'r4',kind:'stop'}]);
      await page.evaluate(()=>window.finish());
      await page.getByRole('status').getByText('Befehl gesendet.',{exact:true}).waitFor();
      // HA service acknowledgement is not proof of actual playback cessation.
      await root.getByText('Wiedergabe · Aktueller Titel',{exact:true}).waitFor();
      assert.equal(await root.getByRole('button',{name:/shell|ADB/i}).count(),0);
      assert.equal(await root.getByRole('group',{name:'Fernbedienung'}).count(),0);
      const final=await stop.elementHandle();
      await page.evaluate(()=>window.detail.destroy());
      await final.evaluate(el=>el.click());
      assert.deepEqual(await sent(),[{anchor:'work',entity:'media_player.test',revision:'r4',kind:'stop'}]);
      console.log('Media STOP '+(app?'App':'Native')+' '+width+' PASS: one exact scoped mock HA command, unsupported/assumed/group/stale inert, submitted not cessation, no arbitrary command');
      await page.close();continue;
    }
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
    const note=page.getByText('Für den aktuellen Zustand sind keine direkten Medienbefehle bestätigt.',{exact:true});
    const root=page.locator('.ps-media-detail');
    const current=(status,attrs,capabilities,revision='r2')=>page.evaluate(({status,attrs,capabilities,revision})=>window.detail.update({anchor:'work',entity:'media_player.test',readable:true,name:'Player',revision,state:{entity_id:'media_player.test',state:status,attributes:attrs},capabilities}),{status,attrs,capabilities,revision});
    for(const [name,status,attrs,caps,revision,label] of [
      ['PLAY only while playing','playing',{media_title:'Aktueller Titel'},{play:true},'r2','Wiedergabe · Aktueller Titel'],
      ['volume set without known level','paused',{}, {volume:true},'r2','Pausiert'],
      ['off with step only','off',{supported_features:1024},{volume_up:true,volume_down:true},'r2','Aus'],
      ['invalid singleton group','playing',{group_members:['media_player.test','media_player.peer']},{sonos_group_singleton:true,pause:true},'r2','Wiedergabe'],
      ['no confirmed revision','playing',{}, {pause:true},'','Wiedergabe'],
    ]){
      await current(status,attrs,caps,revision);await root.getByText(label,{exact:true}).waitFor();
      assert.equal(await root.locator('button:enabled,input:enabled,select:enabled').count(),0,name+' has no enabled direct command');
      assert.equal(await root.getByRole('slider').count(),0,name+' never invents known volume');
      const count=await note.count();if(count!==1||!await note.first().isVisible())missing.push({surface:app?'App':'Native',width,name,count});
      assert.equal(await page.evaluate(()=>window.sent.length),4,'read-only rendering sends no command');
    }
    await current('playing',{volume_level:0},{pause:true,volume:true});
    assert.equal(await note.count(),0,'confirmed enabled controls do not show contradictory note');
    assert.equal(await root.getByRole('button',{name:'Pause'}).isEnabled(),true);
    assert.equal(await root.getByRole('slider').inputValue(),'0','real zero remains known');
    await current('playing',{}, {universal_read_only:true,pause:true});
    assert.equal(await note.count(),0,'existing explicit universal Original-only path is not a second notice');
    await root.getByText('Konfigurierter Universal-Medienplayer: Steuerung im Home-Assistant-Originaldialog.',{exact:true}).waitFor();
    assert.equal(await root.locator('button:enabled,input:enabled,select:enabled').count(),0);
    await current('unavailable',{}, {pause:true});await root.getByText('Medienstatus nicht verfügbar.',{exact:true}).waitFor();assert.equal(await note.count(),0);
    await page.evaluate(()=>window.detail.destroy());
    assert.equal(await page.evaluate(()=>window.sent.length),4);
    console.log('WebKit '+(app?'App':'Native')+' '+width+': exact scope, trusted cover, title/source, zero volume, explicit controls, fixed remote keys, status-only cases, no open/close commands');
    await page.close();
  }}finally{await browser.close();}
  assert.deepEqual(missing,[],'valid status without actionable confirmed commands has a single truthful visible notice');
})().catch(err=>{console.error(err);process.exitCode=1;});
