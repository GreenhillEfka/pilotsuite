'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=file=>'data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action',file)).toString('base64');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:820}});
   page.setDefaultTimeout(7500);
   const transport=[];
   await page.route('**/*',r=>{transport.push(r.request().url());return r.abort();});
   await page.setContent('<button id="outside">Außerhalb der Zeitleiste</button><main id="fixture"></main>');
   await page.evaluate(async({proofSource,activitySource})=>{
    const {createZoneTimelineRunProof}=await import(proofSource);
    const {mountZoneActivity}=await import(activitySource);
    const root=document.querySelector('#fixture').attachShadow({mode:'open'});
    const where='2026-12-21T11:00:00+00:00';
    const a={at:where,label:'Bürolampe eingeschaltet',kind:'Zustand'};
    const b={at:where,label:'Manuelle Steckdose im Büro',kind:'Zustand'};
    const zone='binary_sensor.buero',other='binary_sensor.nebenzone';
    const make=letter=>letter.repeat(32);
    window.testView={calls:[],resolve:[],tokens:{first:make('A'),second:make('B'),third:make('C'),other:make('D')}};
    const view=mountZoneActivity(root,{timeZone:'Europe/Berlin',
      proofFactory:createZoneTimelineRunProof,
      readRunReceipt:payload=>{
       testView.calls.push(payload);
       return new Promise(resolve=>testView.resolve.push(resolve));
      }});
    testView.update=(variant)=>{
     const rows={
      first:[{...a,run_receipt:testView.tokens.first},b],
      second:[b,{...a,run_receipt:testView.tokens.second}],
      noToken:[b,a],
      noRow:[b],
      duplicate:[a,{...a,run_receipt:testView.tokens.second}],
      third:[{...a,run_receipt:testView.tokens.third},b],
      other:[{...a,run_receipt:testView.tokens.other}]
     };
     view.update({zone:variant==='other'?other:zone,revision:'r-'+variant,timeline:rows[variant]});
    };
    testView.finish=(index,action)=>testView.resolve[index]({status:'verified',action});
    testView.destroy=()=>view.destroy();
    testView.focus=()=>root.activeElement;
    testView.update('first');
   },{proofSource:source('zone_timeline_run_proof.js'),activitySource:source('zone_activity_panel.js')});
   const row=page.getByRole('listitem').filter({hasText:'Bürolampe eingeschaltet'});
   const button=row.getByRole('button',{name:'Laufbeleg öffnen',exact:true});
   const heading=page.getByRole('heading',{name:'Ereigniszeitleiste',exact:true});
   const read=()=>page.evaluate(()=>testView.calls);
   const focused=locator=>locator.evaluate(el=>el.getRootNode().activeElement===el);
   assert.deepEqual(await read(),[]);
   await button.press('Enter');
   assert.equal((await read()).length,1);
   await page.evaluate(()=>testView.update('second'));
   assert.ok(await focused(button),'same zone and same row restore exact replacement even after reorder');
   assert.equal(await button.getAttribute('aria-expanded'),'false');
   await page.evaluate(()=>testView.finish(0,'turn_off'));
   assert.equal(await page.getByText('Die Regelspur belegt einen Ausschalt-Schritt.',{exact:true}).count(),0);
   assert.equal((await read()).length,1,'row refresh never rereads a proof');
   await button.press('Enter');
   await page.evaluate(()=>testView.finish(1,'turn_on'));
   await page.getByText('Die Regelspur belegt einen Einschalt-Schritt.',{exact:true}).waitFor();
   assert.ok(await focused(page.getByRole('heading',{name:'Laufbeleg',exact:true})));
   await page.evaluate(()=>testView.update('noToken'));
   assert.equal(await button.count(),0);
   assert.ok(await focused(row),'same row remains focused after token withdrawal; no proof trigger');
   await page.evaluate(()=>testView.update('noRow'));
   assert.ok(await focused(heading),'removed row falls back to the timeline heading');
   assert.equal((await read()).length,2);

   await page.evaluate(()=>testView.update('first'));
   await button.focus();
   await page.evaluate(()=>testView.update('duplicate'));
   assert.ok(await focused(heading),'a duplicate displayed identity cannot choose an arbitrary row');

   await page.evaluate(()=>testView.update('third'));
   await button.press('Enter');
   assert.equal((await read()).length,3);
   await page.evaluate(()=>testView.update('other'));
   await page.evaluate(()=>testView.finish(2,'turn_off'));
   assert.equal(await page.getByText('Die Regelspur belegt einen Ausschalt-Schritt.',{exact:true}).count(),0);
   assert.equal(await button.getAttribute('aria-expanded'),'false');
   assert.equal(await focused(row),false);
   assert.equal(await focused(button),false,'even identical displayed row in another zone does not receive old focus');
   assert.equal((await read()).length,3,'zone switch does not open a proof');

   const outside=page.getByRole('button',{name:'Außerhalb der Zeitleiste'});
   await outside.focus();
   await page.evaluate(()=>testView.update('other'));
   assert.ok(await focused(outside),'refresh does not steal focus from outside the timeline');
   const expected=await page.evaluate(()=>[testView.tokens.first,testView.tokens.second,testView.tokens.third].map(receipt=>({receipt})));
   assert.deepEqual(await read(),expected);
   const dom=await page.locator('#fixture').evaluate(el=>el.shadowRoot.innerHTML);
   for(const {receipt} of expected)assert.ok(!dom.includes(receipt),'receipt stays in closure, not DOM');
   assert.deepEqual(transport,[]);
   console.log(width+': same-zone focus/stale guard, no auto read on render or scope change, opaque token only');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
