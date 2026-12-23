'use strict';
const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const text=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/zone_camera_detail.js'));
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try {
    for(const width of [320,1280]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const requests=[];
    page.on('request',req=>requests.push(req.url()));
    await page.route('https://fixture.invalid/**',r=>r.fulfill({contentType:'text/html',body:'<main></main>'}));
    await page.goto('https://fixture.invalid/');
    await page.evaluate(async src=>{
      window.calls=[];window.revoke=[];
      const original=URL.revokeObjectURL;
      URL.revokeObjectURL=url=>{window.revoke.push(url);original.call(URL,url);};
      // Exercise app-managed HLS disposal rather than invoking a real codec.
      HTMLVideoElement.prototype.canPlayType=()=> '';
      HTMLVideoElement.prototype.play=()=>Promise.resolve();
      const {mountZoneCameraDetail}=await import('data:text/javascript;base64,'+src);
      window.detail=mountZoneCameraDetail(document.querySelector('main'),{
        anchor:'work',entity:'camera.test',
        loadSnapshot:async args=>{
          window.calls.push(['still',args.revision]);
          if(args.revision==='pending')await new Promise(resolve=>{window.resume=resolve;});
          const blob=new Blob([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZsAAAAASUVORK5CYII='),c=>c.charCodeAt(0))],{type:'image/png'});
          return {...args,anchor:args.revision==='foreign'?'foreign':args.anchor,
            authorized:args.revision!=='denied',blob};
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
    assert.equal(requests.filter(url=>url.includes('/api/')).length,0);
    console.log(width+': WebKit camera snapshot/explicit live/return to still, scope/denials, no outer fetch, unsafe stream fallback, URL revoke/shutdown, stale response dropped');
    await page.close();
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
