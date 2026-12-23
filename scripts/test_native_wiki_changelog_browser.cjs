'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engine=process.env.PILOTSUITE_BROWSER_ENGINE||'webkit';
const browserType=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright')[engine];
const root=path.resolve(__dirname,'..');
const files=path.join(root,'custom_components/pilotsuite_single_action');
const bundled=JSON.parse(fs.readFileSync(path.join(files,'project_wiki.json')));
assert.equal(bundled.changelog,fs.readFileSync(path.join(root,'CHANGELOG.md'),'utf8'));
(async()=>{
 const browser=await browserType.launch({executablePath:process.env.PILOTSUITE_WIKI_BROWSER_PATH||process.env.PILOTSUITE_WEBKIT_PATH,
   ...(engine==='chromium'?{args:['--no-sandbox']}:{})});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:820}}),seen=[];
   page.setDefaultTimeout(7500);
   await page.route('http://wiki.test/**',r=>{
    const route=new URL(r.request().url()).pathname;seen.push(route);
    return route.endsWith('project-wiki-v1.json')?r.fulfill({json:bundled}):
      r.fulfill({contentType:'text/html',body:'<ps-native-wiki></ps-native-wiki>'});
   });
   const token='a'.repeat(32);
   await page.goto('http://wiki.test/pilotsuite-dokumentation?ps-return='+token);
   await page.addScriptTag({path:path.join(files,'native_wiki.js')});
   const wiki=page.locator('ps-native-wiki');
   const jump=wiki.getByRole('link',{name:'Änderungsverlauf',exact:true});await jump.focus();await jump.press('Enter');
   assert(await wiki.getByRole('heading',{name:'Änderungsverlauf',exact:true}).evaluate(el=>el===el.getRootNode().activeElement));
   const summary=wiki.locator('summary').filter({hasText:'Vollständigen Changelog anzeigen'});
   assert.equal(await wiki.locator('pre').textContent(),'');
   await summary.focus();await summary.press('Enter');
   await page.waitForFunction(()=>Boolean(document.querySelector('ps-native-wiki').shadowRoot.querySelector('pre').textContent));
   assert.equal(await wiki.locator('pre').textContent(),bundled.changelog);
   assert(await wiki.locator('pre').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.equal(await wiki.getByRole('link',{name:/zurück zu pilotsuite/i}).first().getAttribute('href'),'/pilotsuite-zone?ps-return='+token);
   assert.deepEqual(seen,['/pilotsuite-dokumentation','/pilotsuite-single-action/project-wiki-v1.json']);
   seen.length=0;const nextToken='b'.repeat(32);
   await page.goto('http://wiki.test/pilotsuite-dokumentation?ps-return='+nextToken+'#aenderungsverlauf');
   await page.addScriptTag({path:path.join(files,'native_wiki.js')});
   await wiki.locator('pre').waitFor({state:'visible'});assert.equal(await wiki.locator('pre').textContent(),bundled.changelog);
   assert(await wiki.getByRole('heading',{name:'Änderungsverlauf',exact:true}).evaluate(el=>el===el.getRootNode().activeElement));
   assert.equal(await wiki.getByRole('link',{name:/zurück zu pilotsuite/i}).first().getAttribute('href'),'/pilotsuite-zone?ps-return='+nextToken);
   assert.deepEqual(seen,['/pilotsuite-dokumentation','/pilotsuite-single-action/project-wiki-v1.json']);
   console.log(width+': document index focus, full changelog, no horizontal overflow/extra fetch, scoped return intact');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
