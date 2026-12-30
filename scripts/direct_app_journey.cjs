// Real packaged UI in both stock browser jobs. Only fictional responses can leave the route.
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const root=path.dirname(__dirname);
const web=path.join(root,'pilotsuite/pilotsuite/web');
const base='https://pilotsuite.invalid/api/hassio_ingress/fictitious/';
const fixture=()=>JSON.parse(execFileSync(process.env.PYTHON||'python3',['-B','-c',String.raw`
import sys,json
sys.path[:0]=['pilotsuite','pilotsuite/tests/new_domain']
import pilotsuite_runtime as rt
from check_ha_bundle import program_case
from test_app_access import AppAccess
case=AppAccess()
case.setUp()
try:
    snapshot=program_case(case)
    catalog=case.request('/catalog',{})
    assert catalog['can_execute'] and not case.client.writes
    print(json.dumps(dict(snapshot=snapshot,catalog=catalog,assets=rt.ASSET_FILES)))
finally:
    case.doCleanups()
`],{cwd:root,encoding:'utf8'}));

module.exports=async function directJourney(browser){
  const samples=fixture();
  for(const width of [320,393,1280]){
    const page=await browser.newPage({viewport:{width,height:800},serviceWorkers:'block'});
    const trips=[],faults=[];
    page.on('pageerror',e=>faults.push(e.message));
    try{
      await page.route('**/*',async route=>{
        const req=route.request(),name=req.url().startsWith(base)?req.url().slice(base.length):null;
        if(req.method()==='POST'&&['snapshot','catalog'].includes(name)){
          trips.push(name);
          return route.fulfill({json:samples[name]});
        }
        const file=name===''?'index.html':name;
        if(req.method()==='GET'&&samples.assets.includes(file)){
          const body=await fs.readFile(path.join(web,file==='index.html'?'ha-index.html':file));
          const contentType=file.endsWith('.html')?'text/html; charset=utf-8':
            file.endsWith('.css')?'text/css':'text/javascript; charset=utf-8';
          return route.fulfill({contentType,body});
        }
        faults.push('unexpected request');return route.abort();
      });
      page.setDefaultTimeout(11000);
      await page.goto(base);
      await page.locator('#picker:enabled').waitFor();
      const picker=page.locator('#picker'),status=page.locator('#pilotsuite-start-status');
      const checkSize=async()=>assert.ok(await page.evaluate(()=>
        document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'horizontal overflow '+width);
      assert.equal(await picker.locator('option').count(),13);
      assert.match(await status.textContent(),/Raum 00/);
      const graph=page.locator('article[data-rule-id="automation.evening"]');
      assert.equal(await graph.locator('.ps-rule-flow__edge').count(),3);
      await checkSize();
      await picker.selectOption({index:1});
      assert.match(await status.textContent(),/Raum 01/);
      assert.equal(await graph.count(),0);
      await picker.selectOption({index:0});
      assert.equal(await graph.locator('.ps-rule-flow__edge').count(),3);
      const rules=page.locator('#ps-rules');
      const toggle=rules.locator(':scope > summary');
      await toggle.press('Enter');
      const fields=rules.locator('fieldset select');
      await fields.nth(1).waitFor();
      const names=await fields.nth(1).locator('option').allTextContents();
      const target=names.findIndex(name=>name.includes('Abendbeleuchtung')&&name.includes('scene.evening'));
      assert.ok(target>0);
      await fields.nth(1).selectOption({index:target});
      await fields.nth(2).selectOption('sensor.lux');
      assert.match(await fields.nth(2).locator('option:checked').textContent(),/Helligkeit am Fenster/);
      await checkSize();
      assert.ok(await fields.evaluateAll(rows=>rows.every(s=>{
        const rect=s.getBoundingClientRect();
        return rect.left>=0 && rect.right<=document.documentElement.clientWidth+1 &&
          s.parentElement.scrollWidth<=s.parentElement.clientWidth+1;
      })),'rule selectors fit the available space at '+width);
      await toggle.press('Enter');
      await page.locator('#brain-options summary').click();
      await page.locator('#brain-markers').check();
      assert.equal(await page.locator('.ps-brain-3d').count(),1);
      const jump=page.locator('#ps-jumps').getByRole('button',{name:'Szenen · 1',exact:true});
      await jump.press('Enter');
      const scene=page.locator('[data-native-id="scene.evening"]');
      const origin=scene.getByRole('button',{name:'In Aktionen öffnen'});
      await origin.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#ha-action').value==='scene.turn_on');
      assert.deepEqual(JSON.parse(await page.locator('#ha-target').inputValue()),{entity_id:'scene.evening'});
      await checkSize();
      await page.locator('#ha-return').press('Enter');
      assert.ok(await origin.evaluate(b=>b===document.activeElement));
      assert.deepEqual(trips,['snapshot','catalog']);
      assert.deepEqual(faults,[]);
      console.log('PilotSuite installed page',width,'13 zones A/B/A, 3 edges, Brain, scene target, focus, no service call');
    }catch(error){
      console.error('PilotSuite fictional browser',width,await page.locator('#pilotsuite-start-status').textContent({timeout:1500}).catch(()=>''),faults);
      throw error;
    }finally{await page.close();}
  }
};
module.exports.fixture=fixture;
