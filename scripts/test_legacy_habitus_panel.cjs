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
        const panel=document.createElement('ps-zone-action');
        panel.start=()=>{};
        document.body.append(panel);
        const connection=Object.assign(new EventTarget(),{connected:true});
        const calls=[];
        let last,expire;
        const originalTimeout=window.setTimeout,originalClear=window.clearTimeout;
        window.setTimeout=(callback,ms)=>{expire=callback;calls.push(['timeout',ms]);return -1;};
        window.clearTimeout=id=>{if(id===-1)expire=null;else originalClear(id);};
        try{
          panel.ha={user:{id:'fixture'},connection,panelContract:{legacy:true},
            callWS(){throw Error('observation must not call native WS');},
            beginLegacyHabitusObservation(options){
              calls.push(['start',options.anchor,...options.ids,options.durationMs]);last=options;
              return {finish(){calls.push(['finish']);return {presenceStarts:4,lightOns:3,
                completePresenceWindows:3,windowsWithLightOn:1};},cancel(){calls.push(['cancel']);}};
            }};
          const anchor='binary_sensor.room',entity='light.fixture',seq=panel.seq;
          panel.mountManualLightObservation(anchor,{members:[{entity}]},seq);
          const denied=panel.shadowRoot.querySelector('select')===null;
          let proof=[entity,'light.outside'];
          panel.ha.prepareLegacyHabitusObservation=({anchor:zone,isCurrent})=>{
            if(zone!==anchor||!isCurrent())throw Error('wrong zone');
            calls.push(['prepare',zone]);return proof;
          };
          panel.mountManualLightObservation(anchor,{members:[{entity}]},seq);
          const byText=text=>[...panel.shadowRoot.querySelectorAll('button')].find(row=>row.textContent===text);
          const before=calls.length;
          const duration=panel.shadowRoot.querySelector('select');
          const offered=Array.from(duration.options,option=>option.value);duration.value='5';
          const start=byText('Beobachtung starten'),cancel=byText('Beobachtung abbrechen'),
            verify=byText('Zugeordnete Leuchten prüfen');
          if(!start.hidden)throw Error('Missing opt-in proof');
          verify.click();await Promise.resolve();
          if(!start.hidden)throw Error('Foreign light widened scope');
          proof=[entity];verify.click();await Promise.resolve();
          if(start.hidden)throw Error('Valid light not accepted');
          start.click();await Promise.resolve();
          const timer=expire;await timer();
          const status=panel.shadowRoot.querySelector('[role=status]').textContent;
          start.click();await Promise.resolve();
          cancel.click();
          const invalidAfterCancel=!last.isCurrent();
          start.click();await Promise.resolve();
          panel.shadowRoot.replaceChildren();await Promise.resolve();await Promise.resolve();
          return {denied,offered,before,status,invalidAfterCancel,invalidAfterRoute:!last.isCurrent(),calls};
        }finally{window.setTimeout=originalTimeout;window.clearTimeout=originalClear;}
      });
      assert(result.denied&&result.invalidAfterCancel&&result.invalidAfterRoute);
      assert.deepEqual(result.offered,['5','15','30']);
      assert.equal(result.before,0);
      assert.match(result.status,/Anwesenheitsbeginn: 4.*Gemeldete Licht-Einschaltungen insgesamt: 3.*Vollständige 120-Sekunden-Fenster: 3.*Davon mit beobachteter Einschaltung: 1/);
      assert.match(result.status,/Davon ohne beobachtete Einschaltung \(Gegenbeispiele\): 2.*Nicht vollständig beobachtete Fenster \(unklar\): 1/);
      assert.match(result.status,/heißt nicht, dass es dunkel war.*keine automatische Empfehlung/);
      assert.equal(result.calls.filter(([op])=>op==='finish').length,1);
      assert.equal(result.calls.filter(([op])=>op==='cancel').length,3);
      assert.deepEqual(result.calls.slice(0,3),[['prepare','binary_sensor.room'],
        ['prepare','binary_sensor.room'],['start','binary_sensor.room','light.fixture',300000]]);
      await page.close();
      console.log(width+': scoped opt-in, aggregate, cancel and route discard verified');
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
