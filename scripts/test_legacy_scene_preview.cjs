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
      const report=await page.evaluate(async()=>{
        const panel=document.createElement('ps-zone-action'),anchor='binary_sensor.room';
        panel.start=()=>{};panel.anchor=anchor;
        const connection=Object.assign(new EventTarget(),{connected:true}),calls=[];
        const rows=[{entity:'light.desk',state:'on',brightness:128},{entity:'light.shelf',state:'off'}];
        const data={members:[{entity:'light.desk',name:'Tischlampe'},{entity:'light.shelf',name:'Regallampe'}]};
        let mode='valid',deferred,request;
        panel.ha={user:{id:'fixture',is_admin:true},connection,panelContract:{legacy:true},states:{
          'light.desk':{state:'on',attributes:{brightness:128}},'light.shelf':{state:'off',attributes:{brightness:90}}
        },captureLegacyScene(options){
          request=options;calls.push(options.anchor);
          if(mode==='stale')return new Promise(resolve=>{deferred=resolve;});
          return mode==='foreign'?[...rows,{entity:'light.foreign',state:'off'}]:rows;
        }};
        panel.call=()=>{throw Error('Legacy UI must not call native WS');};
        document.body.append(panel);
        panel.mountNativeSceneCapture(anchor,panel.seq,data);
        const root=panel.shadowRoot,details=root.querySelector('details'),read=root.querySelector('button'),
          getResults=()=>[...root.querySelectorAll('li')].map(li=>li.textContent);
        const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
        details.open=true;await flush();
        const passive=calls.length===0;
        read.click();await flush();
        const summary=getResults(),onlyButton=root.querySelectorAll('button').length===1;
        mode='foreign';read.click();await flush();
        const foreignDenied=getResults().length===0;
        mode='stale';read.click();details.open=false;details.open=true;await flush();
        const staleDenied=!request.isCurrent();deferred(rows);await flush();
        return {passive,summary,onlyButton,foreignDenied,staleDenied,staleResults:getResults(),calls};
      });
      assert.deepEqual(report,{passive:true,summary:['Tischlampe · Ein · 50 %','Regallampe · Aus'],
        onlyButton:true,foreignDenied:true,staleDenied:true,staleResults:[],
        calls:['binary_sensor.room','binary_sensor.room','binary_sensor.room']});
      await page.close();
      console.log(width+': explicit scoped scene read, verified OFF + brightness, no action and stale discard');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
