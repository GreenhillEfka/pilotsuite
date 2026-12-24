'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try {
    for(const app of [false,true])for(const width of [320,1280]){
    const text=await fs.readFile(path.join(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-camera-detail-v1.js':'../custom_components/pilotsuite_single_action/zone_camera_detail.js'));
    const page=await browser.newPage({viewport:{width,height:900}});
    const requests=[];
    page.on('request',req=>requests.push(req.url()));
    await page.route('https://fixture.invalid/**',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
    await page.goto('https://fixture.invalid/');
    await page.evaluate(async src=>{
      window.calls=[];window.revoke=[];window.scopeValid=true;
      const original=URL.revokeObjectURL;
      URL.revokeObjectURL=url=>{window.revoke.push(url);original.call(URL,url);};
      // Exercise app-managed HLS disposal rather than invoking a real codec.
      HTMLVideoElement.prototype.canPlayType=()=> '';
      HTMLVideoElement.prototype.play=()=>window.holdPlay?new Promise((resolve,reject)=>{window.resolvePlay=resolve;window.rejectPlay=reject;}):Promise.resolve();
      window.clockReceipt=Date.now()-4000;
      const {mountZoneCameraDetail}=await import('data:text/javascript;base64,'+src);
      window.detail=mountZoneCameraDetail(document.querySelector('main'),{
        anchor:'work',entity:'camera.test',scopeCurrent:()=>window.scopeValid,
        loadSnapshot:async args=>{
          window.calls.push(['still',args.revision]);
          if(args.revision==='pending')await new Promise(resolve=>{window.resume=resolve;});
          const blob=new Blob([args.revision==='invalid-image'?new Uint8Array([1,2,3]):Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAJElEQVR4nGMQ2bKTpohh1IJRC0YtGLVg1IJRC0YtGLVgaFgAAPG2gz2WlWA3AAAAAElFTkSuQmCC'),c=>c.charCodeAt(0))],{type:'image/png'});
          return {...args,anchor:args.revision==='foreign'?'foreign':args.anchor,
            authorized:args.revision!=='denied',blob,...(args.revision==='valid-receipt'?{receivedAt:clockReceipt}:args.revision==='future-receipt'?{receivedAt:Date.now()+60000}:args.revision==='bad-receipt'?{receivedAt:NaN}:args.revision==='live-receipt'?{receivedAt:clockReceipt}:{})};
        },
        loadStream:async args=>{
          window.calls.push(['stream',args.revision]);
          return {...args,authorized:args.revision!=='denied',
            path:args.revision==='bad'?'/api/hls/../outside':('/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8')};
        },
        attachHls:(video,path,{signal})=>{
          window.calls.push(['attach',path.startsWith('/api/hls/')]);
          return ()=>window.calls.push(['dispose',signal.aborted]);
        }
      });
      window.openCamera=(revision,authorized=true,canStream=true)=>window.detail.show({
        depth:'camera-detail',authorized,revision,canStream});
    },text.toString('base64'));
    await page.evaluate(()=>window.detail.show({depth:'outer',authorized:true,revision:'r1',canStream:true}));
    assert.deepEqual(await page.evaluate(()=>window.calls),[]);
    assert.equal(requests.length,1);
    await page.evaluate(()=>window.openCamera('no',false));
    assert.deepEqual(await page.evaluate(()=>window.calls),[]);
    await page.evaluate(()=>window.openCamera('denied'));
    assert.equal(await page.locator('img,video').count(),0);
    await page.evaluate(()=>window.openCamera('foreign'));
    assert.equal(await page.evaluate(()=>window.calls.some(([kind,rev])=>kind==='stream'&&['foreign','denied'].includes(rev))),false);
    assert.equal(await page.locator('img,video').count(),0);
    await page.evaluate(()=>window.openCamera('bad'));
    assert.equal(await page.getByRole('img',{name:'Standbild der Kamera'}).count(),1);
    assert.equal(await page.locator('video').count(),0);
    await page.evaluate(()=>window.detail.show({depth:'camera-preview',authorized:true,revision:'preview',canStream:true}));
    assert.equal(await page.getByRole('img',{name:'Standbild der Kamera'}).count(),1);
    assert.equal(await page.locator('video').count(),0);
    assert.equal(await page.evaluate(()=>window.calls.some(([kind,rev])=>kind==='stream'&&rev==='preview')),false);
    await page.evaluate(()=>window.openCamera('live'));
    assert.match(await page.getByRole('status').textContent(),/Live-Wiedergabe gestartet/);
    assert.equal(await page.locator('video').count(),1);
    await page.evaluate(()=>window.detail.show({depth:'camera-preview',authorized:true,revision:'back',canStream:true}));
    assert.equal(await page.locator('video').count(),0);
    assert.equal(await page.getByRole('img',{name:'Standbild der Kamera'}).count(),1);
    assert.equal(await page.evaluate(()=>window.calls.some(([kind,rev])=>kind==='stream'&&rev==='back')),false);
    await page.evaluate(()=>window.detail.hide());
    assert.equal(await page.locator('img,video').count(),0);
    assert.deepEqual(await page.evaluate(()=>window.calls.filter(row=>row[0]==='dispose')),[['dispose',true]]);
    assert.equal(await page.evaluate(()=>window.revoke.length),4);
    await page.evaluate(()=>{window.inflight=window.openCamera('pending');});
    await page.evaluate(async()=>{window.detail.hide();window.resume();await window.inflight;});
    assert.equal(await page.locator('img,video').count(),0);
    assert.equal(await page.evaluate(()=>window.calls.some(([kind,rev])=>kind==='stream'&&rev==='pending')),false);
    const status=page.locator('.ps-camera-detail [role=status]');
    const receipt=await page.evaluate(()=>new Intl.DateTimeFormat('de-DE',{dateStyle:'short',timeStyle:'medium'}).format(new Date(clockReceipt)));
    async function still(revision){await page.evaluate(revision=>window.detail.show({depth:'camera-preview',authorized:true,revision,canStream:true}),revision);}
    await still('valid-receipt');assert.equal(await page.locator('img').count(),1);
    assert.equal(await status.textContent(),'Standbild (kein Livebild) · Abruf im Browser: '+receipt+' · Aufnahmezeit unbekannt.');
    const beforeFixed=await page.evaluate(()=>calls.length);await page.waitForTimeout(100);
    assert.equal(await status.textContent(),'Standbild (kein Livebild) · Abruf im Browser: '+receipt+' · Aufnahmezeit unbekannt.');
    assert.equal(await page.evaluate(()=>calls.length),beforeFixed);
    for(const mode of ['missing','future-receipt','bad-receipt']){await still(mode);assert.equal(await page.locator('img').count(),1);assert.equal(await status.textContent(),'Standbild (kein Livebild) · Abrufzeit im Browser unbekannt · Aufnahmezeit unbekannt.');}
    const invalidRevoke=await page.evaluate(()=>revoke.length);await still('invalid-image');
    assert.equal(await page.locator('img,video').count(),0);assert.equal(await status.textContent(),'Kein Kamerabild verfügbar.');
    assert.equal(await page.evaluate(()=>revoke.length),invalidRevoke+2); // previous valid image and invalid URL
    // Decoding is asynchronous; revoking a scope while decode is pending
    // must not append the image or commit a timestamp afterward.
    const beforeLate=await page.evaluate(()=>revoke.length);
    await page.evaluate(()=>{window.realDecode=HTMLImageElement.prototype.decode;HTMLImageElement.prototype.decode=()=>new Promise(resolve=>window.finishDecode=resolve);window.inflight=window.detail.show({depth:'camera-preview',authorized:true,revision:'late-decode',canStream:true});});
    await page.waitForFunction(()=>typeof window.finishDecode==='function');assert.equal(await page.locator('img').count(),0);
    await page.evaluate(async()=>{window.detail.hide();window.finishDecode();await window.inflight;HTMLImageElement.prototype.decode=window.realDecode;});
    assert.equal(await page.locator('img,video').count(),0);assert.equal(await status.textContent(),'');assert.equal(await page.evaluate(()=>revoke.length),beforeLate+1);
    for(const reason of ['scope','detach']){
      const before=await page.evaluate(()=>revoke.length);
      await page.evaluate(reason=>{window.finishDecode=null;window.realDecode=HTMLImageElement.prototype.decode;HTMLImageElement.prototype.decode=()=>new Promise(resolve=>window.finishDecode=resolve);window.inflight=window.detail.show({depth:'camera-preview',authorized:true,revision:'late-'+reason,canStream:true});},reason);
      await page.waitForFunction(()=>typeof window.finishDecode==='function');
      await page.evaluate(async reason=>{const main=document.querySelector('main');if(reason==='scope')window.scopeValid=false;else main.remove();window.finishDecode();await window.inflight;window.scopeValid=true;if(reason==='detach')document.body.append(main);HTMLImageElement.prototype.decode=window.realDecode;},reason);
      assert.equal(await page.locator('img,video').count(),0);assert(!/Abruf im Browser/.test(await status.textContent()));assert.equal(await page.evaluate(()=>revoke.length),before+1);
      await page.evaluate(()=>window.detail.hide());
    }
    // play() request is not a confirmed playback; failure retains the
    // verified fallback (not a false fresh/live picture).
    await page.evaluate(()=>{window.holdPlay=true;return window.openCamera('live-receipt');});
    assert.match(await status.textContent(),/Live-Wiedergabe angefordert/);assert.match(await status.textContent(),/Abruf im Browser/);
    await page.evaluate(()=>window.rejectPlay(Error('fixture refused')));await status.getByText(/Live-Wiedergabe nicht bestätigt/).waitFor();
    await page.evaluate(()=>document.querySelector('video').onerror());assert.equal(await page.locator('video').count(),0);
    assert.equal(await status.textContent(),'Standbild (kein Livebild) · Abruf im Browser: '+receipt+' · Aufnahmezeit unbekannt. Livebild nicht verfügbar.');
    await page.evaluate(()=>{window.detail.hide();return window.openCamera('live-late');});
    assert.match(await status.textContent(),/Live-Wiedergabe angefordert/);
    await page.evaluate(async()=>{window.detail.hide();window.resolvePlay();await Promise.resolve();window.holdPlay=false;});
    assert.equal(await status.textContent(),'');assert.equal(await page.locator('img,video').count(),0);
    assert.equal(requests.filter(url=>url.includes('/api/')).length,0);
    console.log((app?'App ':'Native ')+width+': WebKit camera receipt/unknown/decode/late revoke and live requested vs confirmed; snapshot/explicit live/return to still, scope/denials, no outer fetch, unsafe stream fallback, URL revoke/shutdown, stale response dropped');
    await page.close();
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
