'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const width of [320,1280])for(const isAdmin of [false,true]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(5000);
      await page.route('http://pilot-fixture.test/**',r=>{
        const url=new URL(r.request().url());
        return r.fulfill({contentType:'text/html',body:url.pathname==='/'?'<ps-zone-action></ps-zone-action>':
          '<h1>Native test destination: '+url.pathname+'</h1>'});
      });
      await page.goto('http://pilot-fixture.test/');
      await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
      await page.evaluate(admin=>{
        const panel=document.querySelector('ps-zone-action');
        window.requests=[];
        panel.hass={connection:Object.assign(new EventTarget(),{connected:true}),states:{},
          user:{id:'fixture',is_admin:admin},panels:{'pilotsuite-zone':{title:'PilotSuite'}},
          async callWS(req){window.requests.push(req);return {zones:[]};}};
      },isAdmin);
      const panel=page.locator('ps-zone-action');
      await panel.getByRole('navigation',{name:'PilotSuite',exact:true}).getByRole('button',{name:'Einstellungen',exact:true}).click();
      await panel.getByText('Zone auswählen. Ein Öffnen oder Lesen ändert nichts.',{exact:true}).waitFor();
      const entry=panel.getByRole('button',{name:'Labels im Zonen-Editor verwalten',exact:true});
      assert.equal(await entry.count(),0,'the generic Settings shortcut is not duplicated on the canonical native menu');
      assert.equal(await panel.getByRole('link',{name:'Tags in Home Assistant verwalten'}).count(),0,'no duplicate global label administration in Settings');
      const branch=panel.getByRole('navigation',{name:'PilotSuite',exact:true}).locator('[data-ps-nav-branch="editor"]');
      await branch.locator('summary').press('Enter');
      const menu=branch.getByRole('button',{name:'Labels verwalten',exact:true});
      assert.equal(await menu.count(),isAdmin?1:0);
      if(isAdmin){
        await menu.press('Enter');
        assert.equal(await panel.getByRole('button',{name:'Labels verwalten',exact:true}).getAttribute('aria-pressed'),'true');
        assert.equal(await panel.getByRole('button',{name:'Geräte verwalten',exact:true}).getAttribute('aria-pressed'),'false');
        assert.equal(await panel.locator('[data-ps-section="zone-editor-devices"]').count(),0);
      }
      const labels=panel.getByRole('link',{name:'Tags in Home Assistant verwalten'});
      const entities=panel.getByRole('link',{name:'Tags an Home-Assistant-Entitäten zuweisen'});
      if(isAdmin){
        assert.equal(await labels.getAttribute('href'),'/config/labels');
        assert.equal(await entities.getAttribute('href'),'/config/entities');
        assert.deepEqual(await page.evaluate(()=>window.requests.map(r=>r.type)),[
          'pilotsuite_single_action/workspace','pilotsuite_single_action/workspace'
        ]);
        await labels.click();
        await page.waitForURL('http://pilot-fixture.test/config/labels');
        assert.equal(await page.getByRole('heading',{name:'Native test destination: /config/labels'}).count(),1);
      }else{
        assert.equal(await labels.count(),0);
        assert.equal(await entities.count(),0);
      }
      await page.close();
    }
    console.log('native Settings 320/1280: admin-only fixed HA links and same-origin label navigation; no writes');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
