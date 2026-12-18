/* Real isolated Core frontend with native username/password. No credential injection. */
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const path=require('node:path');
const {webkit,devices}=require(process.env.PLAYWRIGHT||'playwright');

(async()=>{
  const child=spawn(process.env.HA_PROTOCOL_PYTHON,
    [path.join(__dirname,'disposable_ha_fixture.py'),'--native-browser'],
    {stdio:['pipe','pipe','inherit']});
  let browser;
  try{
    const line=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Disposable Core startup timeout')),150000);
      child.once('exit',()=>{clearTimeout(timer);reject(Error('Disposable Core exited'));});
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(line.startsWith('PILOTSUITE_PROTOCOL:')){clearTimeout(timer);resolve(line);}
      });
    });
    const data=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
    assert(data.version.startsWith('2026.12.'));
    browser=await webkit.launch();
    const page=await browser.newPage({...devices['iPhone 13'], locale:'en-US'});
    page.setDefaultTimeout(20000);
    const origin='http://127.0.0.1:'+data.port;
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue():route.abort());
    await page.goto(origin+'/pilotsuite-zone');
    await page.locator('input[name="username"]').fill(data.browser.username);
    await page.locator('input[name="password"]').fill(data.browser.password);
    await page.locator('input[name="password"]').press('Enter');
    await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await page.getByRole('button',{name:/native presence 0/i}).tap();
    await page.getByRole('heading',{name:/native light 0/i}).waitFor();
    await page.getByRole('button',{name:'Einschalten',exact:true}).tap();
    await page.getByText(/Zustand im Auftragskontext bestätigt/).waitFor();
    assert.equal(await page.getByRole('button',{name:'Jetzt bestätigen'}).count(),0);
    const audit=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Light receipt timeout')),10000);
      readline.createInterface({input:child.stdout}).on('line',line=>{
        if(!line.startsWith('PILOTSUITE_PROTOCOL:'))return;
        const receipt=JSON.parse(line.slice('PILOTSUITE_PROTOCOL:'.length));
        if('native_light_calls' in receipt){clearTimeout(timer);resolve(receipt);}
      });
      child.stdin.write('{"operation":"native_light_audit"}\n');
    });
    assert.deepEqual(audit,{native_light_calls:1,matching_readback:true});
    await page.getByText('Habitus-Zonen wechseln',{exact:true}).tap();
    await page.getByRole('navigation',{name:'Andere Habitus-Zone öffnen'}).getByRole('button',{name:/native presence 1$/i}).tap();
    await page.getByRole('heading',{name:/native light 1$/i}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/pilotsuite-zone');
    await page.getByRole('button',{name:'Alle Zonen',exact:true}).tap();
    await page.getByRole('heading',{name:'Habitus-Zonen',exact:true}).waitFor();
    console.log('PASS: genuine isolated HA login, registered panel, zone switcher and one inert light command, exact Core readback');
  }finally{
    await browser?.close();
    if(child.exitCode===null){
      child.stdin.end('{"operation":"stop"}\n');
      await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
      if(child.exitCode===null)child.kill();
    }
  }
})().catch(err=>{console.error(err.message);process.exitCode=1;});
