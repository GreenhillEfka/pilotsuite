'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..');
const serverCode=`
import asyncio,tempfile
from pathlib import Path
from aiohttp import web
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
async def main():
 with tempfile.TemporaryDirectory() as directory:
  base=Path(directory)
  app=create_app(Settings(data_dir=base,options_path=base/"options.json",supervisor_token="",
                         refresh_interval_seconds=3600,ingress_allowed_peers=("127.0.0.1",)))
  runner=web.AppRunner(app)
  await runner.setup()
  site=web.TCPSite(runner,"127.0.0.1",0)
  await site.start()
  print(site._server.sockets[0].getsockname()[1],flush=True)
  await asyncio.Event().wait()
asyncio.run(main())
`;
(async()=>{
  const process=spawn('python',['-c',serverCode],{cwd:root,env:{...global.process.env,
    PYTHONPATH:path.join(root,'pilotsuite'),PYTHONDONTWRITEBYTECODE:'1'},stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    const lines=readline.createInterface({input:process.stdout})[Symbol.asyncIterator]();
    const port=(await lines.next()).value;
    assert.match(port,/^\d+$/);
    const origin='http://127.0.0.1:'+port, prefix='/api/hassio_ingress/fixture/';
    browser=await webkit.launch({executablePath:global.process.env.PILOTSUITE_WEBKIT_PATH});
    const page=await browser.newPage({viewport:{width:Number(global.process.env.PILOTSUITE_API_WIDTH)||1024,height:850}});
    page.setDefaultTimeout(6000);
    const requests=[],errors=[];
    page.on('pageerror',err=>errors.push(String(err)));
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      assert.equal(url.origin,origin);
      assert(url.pathname.startsWith(prefix),url.pathname);
      requests.push([route.request().method(),url.pathname]);
      return route.fulfill({response:await route.fetch({url:origin+'/'+url.pathname.slice(prefix.length)})});
    });
    await page.goto(origin+prefix+'dokumentation');
    await page.getByRole('heading',{name:'PilotSuite · Dokumentation',exact:true}).waitFor();
    assert(requests.every(([,url])=>!url.endsWith('/openapi.json')&&!url.endsWith('/version')));
    const wikiSwagger=page.getByRole('link',{name:'Swagger UI öffnen'});
    assert.equal(await wikiSwagger.getAttribute('href'),'swagger');
    await wikiSwagger.click();
    await page.waitForURL(origin+prefix+'swagger');
    await page.locator('.opblock').first().waitFor({timeout:15000});
    assert(requests.every(([,url])=>!url.endsWith('/version')));
    await page.goto(origin+prefix+'swagger?url=https://invalid.example/api.json');
    await page.locator('.opblock').first().waitFor({timeout:15000});
    assert((await page.locator('.opblock').count())>7);
    const apply=page.locator('.opblock').filter({has:page.locator('.opblock-summary-path',{hasText:'/api/v1/transactions/{plan_id}/apply'})});
    await apply.locator('.opblock-summary-control').click();
    assert.equal(await apply.getByRole('button',{name:'Try it out'}).count(),0);
    await page.getByRole('button',{name:'Geprüfte REST-Lesetests'}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.opblock').length===7);
    assert.equal(await apply.count(),0);
    assert(requests.every(([,url])=>!url.endsWith('/version')));
    const version=page.locator('.opblock').filter({has:page.locator('.opblock-summary-path',{hasText:'/version'})});
    await version.locator('.opblock-summary-control').click();
    await version.getByRole('button',{name:'Try it out'}).click();
    assert(requests.every(([,url])=>!url.endsWith('/version')));
    await version.getByRole('button',{name:'Execute'}).click();
    await version.locator('.live-responses-table').getByText('200',{exact:true}).waitFor();
    assert.deepEqual(requests.filter(([,url])=>url.endsWith('/version')),[['GET',prefix+'version']]);
    assert(requests.every(([method])=>method==='GET'));
    await page.getByRole('button',{name:'API-Referenz'}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.opblock').length>7);
    assert.deepEqual(errors,[]);
    console.log('Wiki → Swagger → explicit GET: isolated aiohttp, mocked Ingress prefix, no automatic or external calls');
  }finally{await browser?.close();process.kill();}
})().catch(err=>{console.error(err);global.process.exitCode=1;});
