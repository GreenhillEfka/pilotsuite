'use strict';
// Actual native/shared zone renderer, isolated HA browser fixture only.
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  try{
   const modules=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
   await page.route('http://layout.fixture/**',route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
    return route.abort();
   });
   await page.route(url=>url.hostname!=='layout.fixture',route=>route.abort());await page.goto('http://layout.fixture/');
   await page.addScriptTag({path:path.join(modules,'zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    const anchor='binary_sensor.layout_zone',connection=Object.assign(new EventTarget(),{connected:true});
    const kinds=['temperature','humidity','illuminance','coverage'],units=['°C','%','lx','%'];
    const states={[anchor]:{entity_id:anchor,state:'on',attributes:{device_class:'occupancy'}},'light.layout_light':{entity_id:'light.layout_light',state:'off',attributes:{supported_color_modes:['onoff']}}};
    const readings=kinds.map((kind,i)=>{const entity='sensor.layout_'+kind;states[entity]={entity_id:entity,state:String(20+i),attributes:{unit_of_measurement:units[i],device_class:kind},last_updated:'2026-12-23T09:00:00+00:00'};return {entity,kind,value:20+i,name:kind,unit:units[i]};});
    window.fixture={host,anchor,connection,offered:false,logs:[],hold:false,release:null,actor:{id:'fixture',is_admin:true},layout:null,states};
    window.layoutValue=(version,order,density)=>({version:'0.1.0-alpha.'+version,layout:{schema:'pilotsuite/zone-summary-layout/1',order,density}});
    window.fixture.hass={connection,user:fixture.actor,states,callWS:async req=>{
      const op=req.type.split('/').pop();fixture.logs.push(op);
      if(op==='workspace')return req.anchor?{zone:'Fixture',presence:'on',readings,members:[{entity:'light.layout_light',name:'Leuchte'}],sensors:{items:[]},scenes:[],presentation_zone_layout:fixture.offered}:{zones:[{anchor,name:'Fixture',state:'on'}]};
      if(op==='presentation_zone_layout'){
        if(Object.keys(req).length!==1)throw Error('unexpected layout fields');
        if(fixture.hold)return new Promise(resolve=>fixture.release=()=>resolve(fixture.layout));return fixture.layout;
      }
      if(op==='inspect')return {entity:'light.layout_light',name:'Leuchte',zone:'Fixture',value:'off',revision:'fixture',reported:'fixture-time',aggregate:false,context:'fixture-off',action:'turn_on'};
      return {};
    }};
    host.hass=fixture.hass;window.openZone=()=>host.openView('zones',{anchor});openZone();
   });
   const host=page.locator('ps-zone-action'),grid=host.locator('.ps-zone-summary .metric-grid');
   const order=()=>grid.locator(':scope > div').evaluateAll(nodes=>nodes.map(el=>el.dataset.psMetricKind));
   const defaults=['illuminance','temperature','humidity','coverage'],approvedPrior=['temperature','humidity','illuminance','coverage'],changed=['illuminance','temperature','coverage','humidity'];
   await grid.waitFor();assert.deepEqual(await order(),defaults);assert.equal(await page.evaluate(()=>fixture.logs.filter(op=>op==='presentation_zone_layout').length),0);
   // A and B arrive via the same in-page native renderer. First paint is
   // always default; applying a later approved layout moves existing nodes.
   await page.evaluate(()=>{fixture.offered=true;fixture.layout=layoutValue(138,['temperature','humidity','illuminance','coverage'],'standard');openZone();});
   await grid.locator('xpath=self::*[@data-ps-presentation-version="0.1.0-alpha.138"]').waitFor();
   assert.deepEqual(await order(),approvedPrior,'explicit publisher profile still overrides default order');
   await page.evaluate(()=>{fixture.hold=true;fixture.layout=layoutValue(139,['illuminance','temperature','coverage','humidity'],'compact');openZone();});
   await page.waitForFunction(()=>!!fixture.release);assert.deepEqual(await order(),defaults);
   await grid.evaluate(el=>window.metricOriginals=[...el.children]);
   await page.evaluate(()=>{fixture.hold=false;fixture.release();fixture.release=null;});
   await grid.locator('xpath=self::*[@data-ps-presentation-version="0.1.0-alpha.139"]').waitFor();
   assert.deepEqual(await order(),changed);assert.equal(await grid.getAttribute('data-ps-summary-density'),'compact');
   assert(await grid.evaluate(el=>[...el.children].every(card=>metricOriginals.includes(card))));
   const light=host.getByRole('group',{name:'Leuchte',exact:true});await light.waitFor();await light.getByRole('button',{name:'Einschalten',exact:true}).waitFor();
   await page.evaluate(()=>{window.moreInfo=[];document.addEventListener('hass-more-info',event=>moreInfo.push(event.detail.entityId));});
   await light.getByRole('button',{name:'Entitätsdetails: Leuchte',exact:true}).click();
   assert.deepEqual(await page.evaluate(()=>moreInfo),['light.layout_light']);assert.equal(page.url(),'http://layout.fixture/');
   // Removing the actual native role invalidates applied presentation only.
   await page.evaluate(()=>{fixture.actor={...fixture.actor,is_admin:false};fixture.hass={...fixture.hass,user:fixture.actor};fixture.host.hass=fixture.hass;});
   assert.deepEqual(await order(),defaults);assert.equal(await grid.getAttribute('data-ps-presentation-version'),null);
   await page.evaluate(()=>{fixture.actor={...fixture.actor,is_admin:true};fixture.hass={...fixture.hass,user:fixture.actor};fixture.host.hass=fixture.hass;fixture.layout=layoutValue(140,['temperature','humidity','coverage','evil'],'compact');openZone();});
   await page.waitForFunction(()=>fixture.logs.filter(op=>op==='presentation_zone_layout').length===3);assert.deepEqual(await order(),defaults);assert.equal(await grid.getAttribute('data-ps-presentation-version'),null);
   // A selected metric remains focused and is not moved by a delayed update.
   await page.evaluate(()=>{fixture.hold=true;fixture.layout=layoutValue(141,['illuminance','temperature','coverage','humidity'],'compact');openZone();});
   await page.waitForFunction(()=>!!fixture.release);
   const focused=grid.locator(':scope > div').first();await focused.evaluate(el=>{el.tabIndex=-1;el.focus({preventScroll:true});});
   await page.evaluate(()=>{fixture.hold=false;fixture.release();fixture.release=null;});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.deepEqual(await order(),defaults);assert.equal(await grid.getAttribute('data-ps-presentation-version'),null);
   assert(await focused.evaluate(el=>el.getRootNode().activeElement===el));
   // Late answer from the previous view cannot affect the new one.
   await page.evaluate(()=>{fixture.hold=true;fixture.layout=layoutValue(141,['illuminance','temperature','coverage','humidity'],'compact');openZone();});
   await page.waitForFunction(()=>!!fixture.release);
   await page.evaluate(()=>{fixture.offered=false;fixture.hold=false;openZone();fixture.release();fixture.release=null;});
   await grid.waitFor();assert.deepEqual(await order(),defaults);assert.equal(await grid.getAttribute('data-ps-presentation-version'),null);
   assert(await grid.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
   assert.deepEqual(await page.evaluate(()=>fixture.logs.filter(op=>['confirm','preview','change','call_service','zone_media_command'].includes(op))),[]);
   console.log(`PASS actual native zone layout ${width}: A→B existing cards, density, fallback on invalid/role/late, no write or new page`);
  }finally{await page.close();}
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
