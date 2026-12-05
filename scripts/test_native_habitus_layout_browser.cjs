// Standalone Chromium verification of the declarative layout handoff; not a product mount.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const {once} = require('node:events');
const path = require('node:path');
const {chromium,devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const source = readFileSync(path.join(__dirname,'../pilotsuite/pilotsuite/web/native-habitus-layout.js'));
const pages = {
  '/': ['overview', [['atlas','content','atlas'],['hero','content','hero'],['house-controls','content','house']]],
  '/regular/': ['zone', [['measurements','content','measure'],['presence','content','present'],['hero','content','hero'],['settings','link','settings'],['quick','content','status']]],
  '/special/': ['zone', [['special','content','special'],['media','content','media'],['hero','content','hero'],['settings','link','settings'],['exception','content','warn']]],
  '/regular/settings/': ['settings', [['manuals','link','manual'],['light','unavailable','light'],['hero','content','hero'],['guide','content','guide']]],
  '/special/settings/': ['settings', [['apple','content','apple'],['devices','link','device'],['media','link','media'],['hero','content','hero'],['guide','content','guide']]],
  '/existing-module/': ['settings', [['hero','content','Canonical module']]],
};
const routes = {
  '/': [['regular/','Regelzone'],['special/','Sonderzone']], '/regular/': [['settings/','Einstellungen']],
  '/special/': [['settings/','Einstellungen']], '/regular/settings/': [['../','Zur Zone']],
  '/special/settings/': [['../','Zur Zone'],['/existing-module/','Bestehendes Gerätemodul']],
};
const server = createServer((req,res) => {
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (req.url === '/layout.js') return res.writeHead(200,{'Content-Type':'text/javascript'}).end(source);
  if (req.url === '/browser.js') return res.writeHead(200,{'Content-Type':'text/javascript'}).end(`
    const [surface, slots] = ${JSON.stringify(pages)}[location.pathname];
    const byRole = new Map(slots.map(([role,,text])=>[role,text]));
    for (const item of PilotSuiteNativeHabitusLayout.plan(surface,slots.map(([role,kind])=>({role,kind})))) {
      const node = document.createElement(item.collapsed?'details':'section');
      node.dataset.slot = item.id;
      node.dataset.kind = item.kind;
      const label = document.createElement(item.collapsed?'summary':'h2');
      label.textContent = byRole.get(item.id);
      node.append(label); document.querySelector('main').append(node);
    }`);
  if (!Object.hasOwn(pages, req.url)) return res.writeHead(404).end();
  const links=(routes[req.url]||[]).map(([url,label])=>`<a href="${url}">${label}</a>`).join(' ');
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><nav>${links}</nav><main></main><script src="/layout.js"></script><script src="/browser.js"></script>`);
});

(async()=>{
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}/`;
  let browser;
  try {
    browser=await chromium.launch();
    for (const [label,opts] of [['Desktop',{viewport:{width:1440,height:960}}],['iPhone 13',devices['iPhone 13']]]) {
      const page=await browser.newPage(opts);
      page.setDefaultTimeout(5000);
      const requests=[], errors=[];
      page.on('request',req=>requests.push([req.method(),req.url()]));
      page.on('pageerror',err=>errors.push(err.message));
      const order=()=>page.locator('main [data-slot]').evaluateAll(nodes=>nodes.map(el=>el.dataset.slot));
      const enter=async (name,href)=>{
        await page.getByRole('link',{name,exact:true}).focus();
        await Promise.all([page.waitForURL(new URL(href,base).href),page.keyboard.press('Enter')]);
        await page.locator('main [data-slot]').first().waitFor();
      };
      await page.goto(base);
      assert.deepEqual(await order(),['hero','atlas','house-controls']);
      assert.equal(await page.locator('details[data-slot="house-controls"]').evaluate(el=>el.open),false);
      await enter('Regelzone','regular/');
      assert.deepEqual(await order(),['hero','settings','quick','presence','measurements']);
      await enter('Einstellungen','regular/settings/');
      assert.deepEqual(await order(),['hero','guide','light','manuals']);
      assert.equal(await page.locator('[data-slot="light"]').getAttribute('data-kind'),'unavailable');
      await enter('Zur Zone','regular/');
      await page.goto(base);
      await enter('Sonderzone','special/');
      assert.deepEqual(await order(),['hero','settings','exception','media','special']);
      await enter('Einstellungen','special/settings/');
      await page.reload();
      assert.deepEqual(await order(),['hero','guide','media','devices','apple']);
      assert.equal(await page.getByRole('link',{name:'Bestehendes Gerätemodul',exact:true}).count(),1);
      await enter('Bestehendes Gerätemodul','existing-module/');
      assert.equal(await page.locator('form,input,button').count(),0);
      assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
      assert.deepEqual(errors,[]);
      assert(requests.every(([m,url])=>m==='GET' && url.startsWith(base)));
      console.log(`${label}: overview → both scoped settings paths, reload, back and canonical link; ${requests.length} GET, no controls or persistence added`);
      await page.close();
    }
  } finally { if(browser) await browser.close(); await new Promise(resolve=>server.close(resolve)); }
})().catch(err=>{console.error(err); process.exitCode=1;});
