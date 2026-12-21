const assert=require('node:assert/strict'), fs=require('node:fs/promises'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const source=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/afterrun_review_view.js'));
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent('<main><input aria-label="Originalregler" value="10"><div></div></main>');
   await page.evaluate(async src=>{
    const {mountAfterrunEditorComparison}=await import('data:text/javascript;base64,'+src);
    const anchor='binary_sensor.demo',rule='automation.demo',helper='input_number.demo',path='action/0/choose/0/sequence/0';
    window.reads=[];
    mountAfterrunEditorComparison(document.querySelector('main div'),{
      anchor,rule,helper,path,minutes:10,isCurrent:()=>true,
      scope:()=>[{kind:'afterrun_minutes',minutes:10,rule,entity:helper,step_paths:[path]}],
      readReview:async request=>{reads.push(request);return {...request,baseline:10,replay:{eligible:0,sufficient_coverage:false,counts:{}}};}
    });
   },source.toString('base64'));
   assert.equal(await page.evaluate(()=>reads.length),0);
   await page.getByRole('spinbutton',{name:'Vergleichswert (Minuten)'}).fill('12');
   await page.getByRole('button',{name:'Nachlauf simulieren'}).click();
   await page.getByText('Ausgangswert: 10 Min. · Variante: 12 Min.').waitFor();
   await page.getByText('Zu wenig vergleichbare Fälle. Keine Empfehlung.').waitFor();
   assert.equal(await page.getByRole('textbox',{name:'Originalregler'}).inputValue(),'10');
   assert.equal(await page.evaluate(()=>reads.length),1);
   await page.getByRole('spinbutton',{name:'Vergleichswert (Minuten)'}).fill('31');
   await page.getByRole('button',{name:'Nachlauf simulieren'}).click();
   await page.getByText('Wähle einen ganzen Wert zwischen 5 und 30 Minuten.').waitFor();
   assert.equal(await page.evaluate(()=>reads.length),1);
   await page.close();
  }
  console.log('WebKit: explicit read-only comparison attached to original-value control; no recommendation without evidence.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
