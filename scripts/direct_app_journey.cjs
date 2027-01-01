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
from check_ha_bundle import ANATOMY, program_case
from test_app_access import AppAccess
case=AppAccess()
case.setUp()
try:
    snapshot=program_case(case)
    # Two distinct players, each shared once outside the selected zone.
    import copy
    rows=snapshot['rows']
    for group in ('entities','states'):
        twin=copy.deepcopy(next(r for r in rows[group] if r['entity_id']=='media_player.portable'))
        twin['entity_id']='media_player.other'
        if group=='entities':
            twin.update(id='b'*32,labels=['z00','z02'])
        rows[group].append(twin)
    catalog=case.request('/catalog',{})
    assert catalog['can_execute'] and not case.client.writes
    print(json.dumps(dict(snapshot=snapshot,catalog=catalog,assets=rt.ASSET_FILES,
                          anatomy=list(ANATOMY),contentTypes=rt.CONTENT_TYPES)))
finally:
    case.doCleanups()
`],{cwd:root,encoding:'utf8'}));

// HA Core adds no-referrer to its small HTML responses. Reproduce this
// on an intercepted, fictional LAN origin. No request goes to a network.
async function localEntry(browser,samples){
  const origin='http://192.168.3.8:8123',ingress=origin+'/api/hassio_ingress/fictitious/';
  const page=await browser.newPage({viewport:{width:393,height:852},serviceWorkers:'block'});
  const faults=[],reads=[];
  try{
    await page.routeWebSocket('**/*',ws=>{faults.push('unexpected socket');ws.close()});
    await page.route('**/*',async route=>{
      const req=route.request(),url=req.url();
      const headers={'Referrer-Policy':'no-referrer'};
      if(url===origin+'/app'&&req.method()==='GET')return route.fulfill({contentType:'text/html',
        headers,body:'<link rel="icon" href="data:,"><iframe src="'+ingress+'"></iframe>'});
      const name=url.startsWith(ingress)?url.slice(ingress.length):null;
      if(req.method()==='POST'&&['snapshot','events'].includes(name)){
        const h=await req.allHeaders();
        reads.push([name,h.origin===origin,h.referer===origin+'/',h['x-pilotsuite-view']==='zones']);
        if(name==='events')return route.fulfill({json:{status:'events',events:{connected:false}}});
        const events={connected:true,signal:'a'.repeat(64),structure:'b'.repeat(64),revision:'c'.repeat(64)};
        return route.fulfill({json:{...samples.snapshot,events}});
      }
      const file=name===''?'index.html':name;
      if(req.method()==='GET'&&samples.assets.includes(file)){
        const source=file==='index.html'?'ha-index.html':
          samples.anatomy.includes(file)?path.join('app-panel',file):file;
        return route.fulfill({contentType:samples.contentTypes[path.extname(file)],
          headers,body:await fs.readFile(path.join(web,source))});
      }
      faults.push('unexpected request');return route.abort();
    });
    const checked=page.waitForResponse(ingress+'events',{timeout:15000});
    await Promise.all([page.goto(origin+'/app'),checked]);
    assert.deepEqual(reads,[['snapshot',true,true,true],['events',true,true,true]]);
    assert.deepEqual(faults,[]);
    console.log('Local HA panel: snapshot and watch carry the browser origin only');
  }finally{await page.close();}
}

module.exports=async function directJourney(browser){
  const samples=fixture();
  await localEntry(browser,samples);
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
        if(req.method()==='POST'&&name==='history'){
          trips.push(name);
          const {entity_id}=req.postDataJSON();
          if(entity_id!=='sensor.t0'){faults.push('wrong history');return route.abort();}
          return route.fulfill({json:{status:'history',entity_id,unit:'°C',
            window:{start_us:1000000,end_us:7201000000},samples:[
              {timestamp_us:1000000,value:0,unit:'°C',status:'recorded'},
              {timestamp_us:2000000,value:null,unit:null,status:'unavailable'},
              {timestamp_us:3000000,value:2,unit:'°C',status:'recorded'}]}});
        }
        const file=name===''?'index.html':name;
        if(req.method()==='GET'&&samples.assets.includes(file)){
          const source=file==='index.html'?'ha-index.html':
            samples.anatomy.includes(file)?path.join('app-panel',file):file;
          const body=await fs.readFile(path.join(web,source));
          const contentType=samples.contentTypes[path.extname(file)];
          assert.ok(contentType,file);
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
      assert.equal(await picker.locator('option:not([value=""])').count(),13);
      assert.equal(await picker.inputValue(),'');
      assert.equal(await picker.locator('option:checked').textContent(),'Alle Zonen');
      assert.match(await status.textContent(),/Alle Zonen/);
      assert.equal(await page.locator('.ps-z-tile[aria-current=true]').count(),0);
      assert.equal(await page.locator('.ps-presentation-root__selected:visible').count(),0);
      await picker.selectOption({index:0});
      assert.match(await status.textContent(),/Raum 00/);
      assert.equal(await page.locator('.ps-zone-detail:visible').count(),1);
      await page.locator('.ps-z-back').click();
      assert.equal(await picker.inputValue(),'');
      // One shared speaker in the house, separate routes in its two zones.
      // Reopening a paginated result must retain the exact ID and filter.
      const group=page.locator('.ps-house-overview__report-group[data-group="readings"]');
      const filter=group.locator('.ps-report-filter');
      const speaker='media_player.portable';
      const speakerId='registry:'+samples.snapshot.rows.entities.find(e=>e.entity_id===speaker).id;
      const otherZone=samples.snapshot.slots.find(s=>s.label_id==='z01').zone_id;
      const report=group.locator('details[data-member-id="'+speakerId+'"]');
      const toCard=report.locator('li[data-report-zone="'+otherZone+'"] [data-report-action="card"]');
      const speakerCard=page.locator('li.ps-device-inventory__member-row[data-member-id="'+speakerId+'"]');
      assert.equal(await group.evaluate(g=>g.open),false);
      assert.equal(await group.locator('details[data-member-id]').count(),12);
      await group.locator(':scope > summary').press('Enter');
      await filter.fill(speaker);
      assert.equal(await report.count(),1);
      assert.doesNotMatch(await report.locator(':scope > summary').textContent(),/registry:/);
      await report.locator(':scope > summary').press('Enter');
      await toCard.click();
      assert.equal(await picker.inputValue(),otherZone);
      assert.ok(await speakerCard.evaluate(c=>c.ownerDocument.activeElement===c));
      if(await speakerCard.evaluate(c=>typeof c.showPopover==='function'))
        assert.ok(await speakerCard.evaluate(c=>c.matches(':popover-open')));
      const favorite=speakerCard.locator('button.ps-pin-star');
      const favoriteName=await favorite.getAttribute('aria-label');
      assert.equal(favoriteName,'Tragbarer Testlautsprecher · Favorit');
      await favorite.press('Space');
      assert.equal(await favorite.getAttribute('aria-pressed'),'true');
      assert.equal(await favorite.getAttribute('aria-label'),favoriteName);
      await favorite.press('Enter');
      assert.equal(await favorite.getAttribute('aria-pressed'),'false');
      await speakerCard.locator('.ps-return-link button').press('Enter');
      assert.equal(await filter.inputValue(),speaker);
      assert.ok(await toCard.evaluate(b=>b===b.ownerDocument.activeElement));
      await checkSize();
      await picker.selectOption({index:0});
      assert.deepEqual(trips,['snapshot']);
      const graph=page.locator('article[data-rule-id="automation.evening"]');
      assert.equal(await graph.locator('.ps-rule-flow__edge').count(),3);
      const finder=page.locator('#ps-jumps .ps-member-search');
      assert.equal(await finder.count(),1,'one finder in the selected zone');
      await finder.locator('summary').press('Enter');
      const q=finder.getByRole('searchbox');
      await q.fill('tRagBarer Testlautsprecher');
      const results=finder.getByRole('button');
      assert.equal(await results.count(),2);
      const pick=results.filter({hasText:'media_player.other'});
      await pick.press('Enter');
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.memberId),'registry:'+'b'.repeat(32));
      await page.locator('.ps-return-link button').press('Enter');
      assert.ok(await pick.evaluate(node=>document.activeElement===node));
      await q.fill('does not exist');
      assert.equal(await results.count(),0);
      assert.match(await finder.innerText(),/Kein Treffer/);
      await q.fill('sensor.t0');
      await checkSize();
      assert.equal(await results.count(),1);
      assert.deepEqual(trips,['snapshot']);
      await results.press('Enter');
      const foundCard=page.locator('li.ps-device-inventory__member-row').filter({has:page.locator('.ps-return-link')});
      await foundCard.getByRole('button',{name:/Messverlauf/}).press('Enter');
      await foundCard.locator('.ps-device-inventory__history').waitFor();
      const captions=foundCard.locator('svg .ps-device-inventory__history-annotation');
      assert.deepEqual(await captions.allTextContents(),['zuletzt','2 °C','· 00:00 UTC']);
      assert.ok(await captions.evaluateAll(labels=>labels.every(label=>{
        const svg=label.ownerSVGElement.getBoundingClientRect(),r=label.getBoundingClientRect();
        return r.width>0&&r.left>=svg.left-1&&r.right<=svg.right+1&&r.top>=svg.top-1&&r.bottom<=svg.bottom+1;
      })),'last recorded value fits in the chart');
      await checkSize();
      await foundCard.locator('.ps-return-link button').press('Enter');
      assert.ok(await results.evaluate(node=>document.activeElement===node));
      assert.equal(await q.inputValue(),'sensor.t0');
      assert.deepEqual(trips,['snapshot','history']);
      await checkSize();
      await picker.selectOption({index:1});
      if(await finder.count()){
        assert.equal(await finder.evaluate(el=>el.open),false);
        assert.equal(await finder.locator('input').inputValue(),'');
        assert.equal(await finder.locator('button').count(),0);
      }
      assert.match(await status.textContent(),/Raum 01/);
      assert.equal(await graph.count(),0);
      await picker.selectOption({index:0});
      assert.equal(await graph.locator('.ps-rule-flow__edge').count(),3);
      const rules=page.locator('#ps-rules');
      const toggle=rules.locator(':scope > summary');
      await toggle.press('Enter');
      const fields=rules.locator('fieldset select');
      const targetField=rules.getByRole('group',{name:'Aktion & Medien',exact:true}).getByRole('combobox',{name:'Ziel und Aktion',exact:true});
      const luxField=rules.getByRole('group',{name:'Helligkeit & Zeit',exact:true}).getByRole('combobox',{name:'Helligkeit',exact:true});
      await targetField.waitFor();
      await luxField.waitFor();
      const names=await targetField.locator('option').allTextContents();
      const target=names.findIndex(name=>name.includes('Abendbeleuchtung')&&name.includes('scene.evening'));
      assert.ok(target>0);
      await targetField.selectOption({index:target});
      assert.equal(await targetField.locator('option:checked').textContent(),names[target]);
      await luxField.selectOption('sensor.lux');
      assert.equal(await luxField.inputValue(),'sensor.lux');
      assert.match(await luxField.locator('option:checked').textContent(),/Helligkeit am Fenster/);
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
      // Probe the packaged anatomy independently of the older native panel.
      const spatial=await page.evaluate(()=>{
        const gl=document.createElement('canvas').getContext('webgl',{depth:true});
        return Boolean(gl?.getContextAttributes()?.depth);
      });
      const brain=page.locator('.ps-brain-3d');
      assert.equal(await brain.isVisible(),false,'the zone detail does not duplicate the Brain tab');
      assert.equal(await page.locator('.ps-mini, .ps-zone-map').count(),0);
      if(spatial)await page.locator('.ps-segment-view').waitFor();
      await page.locator('#ps-jumps [data-brain-jump]').press('Enter');
      assert.ok(await brain.isVisible());
      assert.equal(await page.locator('.ps-segment-view:visible').count(),0);
      if(spatial){
        await page.locator('.ps-brain-3d[data-geometry="anatomy-v1"]').waitFor();
        const dots=brain.locator('.ps-brain-inspector button[aria-pressed]');
        assert.doesNotMatch(await brain.innerText(),/Mini-Brain/i);
        await dots.press('Enter');
        assert.equal(await dots.getAttribute('aria-pressed'),'false');
        assert.ok(await dots.evaluate(node=>document.activeElement===node));
        await dots.press('Enter');
        assert.equal(await dots.getAttribute('aria-pressed'),'true');
        await page.locator('.ps-brain-3d[data-geometry="anatomy-v1"]').waitFor();
        const shapes=brain.locator('[data-shape-id]');
        assert.equal(await shapes.count(),13);
        assert.equal(await brain.locator('canvas:visible').count(),1);
        assert.equal(await brain.locator('.ps-brain-inspector canvas').count(),0);
        const camera=brain.locator('.ps-brain-3d__canvas');
        await camera.press('ArrowLeft');
        await camera.press('=');
        assert.match(await brain.locator('.ps-orbit output').textContent(),/120 %/);
        await camera.press('Home');
        assert.equal(await brain.locator('.ps-orbit output').textContent(),'100 %');
        const before=await picker.inputValue();
        const active=await picker.locator('option:checked').textContent();
        await shapes.filter({hasText:active}).first().click();
        await page.locator('.ps-brain-3d[data-level="zone"]').waitFor();
        const players=await brain.locator('[data-brain-member]').filter({hasText:'Tragbarer Testlautsprecher'}).allTextContents();
        assert.deepEqual(players.sort(),['Tragbarer Testlautsprecher (media_player.other) · Wiedergabe','Tragbarer Testlautsprecher (media_player.portable) · Wiedergabe']);
        const marker=brain.locator('[data-brain-member]').filter({hasText:'sensor.t0'}).first();
        const id=await marker.getAttribute('data-brain-member');
        await marker.press('Enter');
        assert.equal(await brain.getAttribute('data-level'),'member');
        await brain.getByRole('button',{name:/^Gerätekarte ·/}).press('Enter');
        assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.memberId),id);
        const card=page.locator('li.ps-device-inventory__member-row').filter({has:page.locator('.ps-return-link')});
        await card.getByRole('button',{name:/Messverlauf/}).press('Enter');
        await page.locator('.ps-device-inventory__history').first().waitFor();
        assert.ok(await page.evaluate(()=>document.activeElement?.textContent?.includes('Verlauf · 2 Stunden')));
        assert.equal(await page.locator('.ps-return-link button').count(),1);
        await page.locator('.ps-return-link button').press('Enter');
        await page.locator('.ps-brain-3d[data-level="member"]').waitFor();
        assert.ok(await marker.evaluate(node=>node===document.activeElement));
        const back=brain.locator('.ps-brain-3d__controls > button').first();
        await back.press('Enter');
        assert.equal(await brain.getAttribute('data-level'),'zone');
        await back.press('Enter');
        assert.equal(await brain.getAttribute('data-level'),'full');
        const other=shapes.filter({hasNotText:active}).first();
        const otherName=await other.textContent();
        await other.click();
        await page.locator('.ps-brain-3d[data-level="zone"]').waitFor();
        assert.equal(await picker.locator('option:checked').textContent(),otherName);
        assert.notEqual(await picker.inputValue(),before);
        await shapes.filter({hasText:active}).first().click();
        await page.locator('.ps-brain-3d[data-level="zone"]').waitFor();
        assert.equal(await picker.inputValue(),before);
        await checkSize();
      }else{
        assert.match(await brain.innerText(),/3D-Darstellung nicht verfügbar/);
        assert.ok(await picker.isEnabled());
        await brain.getByRole('button',{name:'Zu den Geräten',exact:true}).press('Enter');
        assert.ok(await q.evaluate(field=>field===document.activeElement));
        assert.equal(await q.inputValue(),'');
        assert.ok(await results.count()>0);
        assert.equal(await page.locator('[data-in-place]').count(),0);
        await q.fill('Tragbarer Testlautsprecher');
        assert.equal(await results.count(),2);
        await pick.press('Enter');
        assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.memberId),'registry:'+'b'.repeat(32));
        await page.locator('.ps-return-link button').press('Enter');
        assert.ok(await pick.evaluate(node=>document.activeElement===node));
        await checkSize();
      }
      console.log(width,spatial?'Single Brain, segment, zoom, zone/member/card, return, A/B/A':'no WebGL, list fallback');
      assert.deepEqual(trips,spatial?['snapshot','history','catalog','history']:['snapshot','history','catalog']);
      assert.deepEqual(faults,[]);
      console.log('PilotSuite installed page',width,'13 zones A/B/A, 3 edges, Brain, scene target, focus, no service call');
    }catch(error){
      console.error('PilotSuite fictional browser',width,await page.locator('#pilotsuite-start-status').textContent({timeout:1500}).catch(()=>''),faults);
      throw error;
    }finally{await page.close();}
  }
};
module.exports.fixture=fixture;
