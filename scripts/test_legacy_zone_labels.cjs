'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    for(const width of [1280,320]){
      const page=await browser.newPage({viewport:{width,height:900}});
      await page.goto('about:blank');
      await page.addScriptTag({path:path.resolve(__dirname,'../custom_components/pilotsuite_single_action/zone.js')});
      const result=await page.evaluate(async()=>{
        const panel=document.createElement('ps-zone-action'),anchor='binary_sensor.room',entity='light.fixture';
        panel.start=()=>{};panel.dataset.pilotAppShell='true';panel.anchor=anchor;
        const connection=Object.assign(new EventTarget(),{connected:true}),calls=[];
        let fresh=true;
        const data={zone:'Zimmer',members:[{entity,name:'Lampe'},{entity:'light.unreadable'},
          {entity:'light.duplicate'},{entity:'light.duplicate'}]};
        panel.ha={user:{id:'fixture',is_admin:true},connection,panelContract:{legacy:true},
          states:{[entity]:{},'light.duplicate':{}},
          callWS:async req=>{calls.push(req);return {entity_id:req.entity_id};}};
        panel.call=async (op,req)=>{calls.push([op,req]);return fresh?data:{...data,members:[]};};
        document.body.append(panel);
        panel.mountNativeZoneMembership(anchor,data,panel.seq);
        panel.mountNativeLabelAdministration({editor:true});
        const root=panel.shadowRoot,select=root.querySelector('select'),verify=root.querySelector('button'),
          link=root.querySelector('a[target="_blank"]');
        const before=calls.length,visibleBefore=!link.hidden,editor=panel.nativeZoneEditorAvailable();
        select.value=entity;select.dispatchEvent(new Event('change'));
        verify.click();await Promise.resolve();await Promise.resolve();await Promise.resolve();
        const href=link.getAttribute('href'),focused=root.activeElement===link;
        fresh=false;verify.click();await Promise.resolve();await Promise.resolve();
        return {eligible:[...select.options].map(x=>x.value),before,visibleBefore,href,focused,editor,
          labelRoute:!!root.querySelector('a[href="/config/labels"]'),stillShown:!link.hidden,calls};
      });
      assert.deepEqual(result,{eligible:['','light.fixture'],before:0,visibleBefore:false,
        href:'/config/entities?more-info-entity-id=light.fixture',focused:true,editor:true,labelRoute:true,stillShown:false,
        calls:[['workspace',{anchor:'binary_sensor.room'}],{type:'config/entity_registry/get',entity_id:'light.fixture'},
          ['workspace',{anchor:'binary_sensor.room'}]]});
      await page.close();
      console.log(width+': exact entity, registry read on click, HA labels route, focus and stale denial');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
