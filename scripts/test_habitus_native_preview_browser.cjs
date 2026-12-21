const fs=require('node:fs/promises'),assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const src=await fs.readFile(path.join(__dirname,'../custom_components/pilotsuite_single_action/habitus_native_preview.js'));
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [320,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent('<main></main>');
   await page.evaluate(async src=>{
    const {mountHabitusNativePreview}=await import('data:text/javascript;base64,'+src);
    window.zone='work';window.waits=[];
    window.checked={status:'preview',apply_supported:false,definition:{
      triggers:[{trigger:'state',entity_id:'binary_sensor.presence',from:'off',to:'on'}],
      conditions:[{condition:'state',entity_id:'binary_sensor.dark',state:'on'}],
      actions:[{action:'light.turn_on',target:{entity_id:['light.a','light.b']}}],
    }};
    window.panel=mountHabitusNativePreview(document.querySelector('main'),{
      getCurrentZone:()=>window.zone,readPreview:()=>new Promise(r=>window.waits.push(r)),
      labelFor:id=>id==='light.b'?'<img src=oops>':id});
   },src.toString('base64'));
   assert.equal(await page.evaluate(async()=>{const p=panel.show(zone,'one');waits[0](checked);return p;}),true);
   for(const name of ['Auslöser','Bedingungen','Lichter einschalten'])await page.getByRole('heading',{name}).waitFor();
   await page.getByText('Ungespeichert · reine Vorschau').waitFor();
   await page.getByText('<img src=oops>',{exact:true}).waitFor();
   assert.equal(await page.locator('img,button,form').count(),0);
   assert.equal(await page.evaluate(async()=>{
    const old=panel.show(zone,'old');window.zone='kitchen';panel.invalidate();
    const current=panel.show(zone,'new');waits[2]({status:'possible_conflict',apply_supported:false});
    if(await current)return false;
    waits[1](checked);return !await old;
   }),true);
   await page.getByText('Für diesen Vorschlag ist keine geprüfte Vorschau verfügbar.').waitFor();
   assert.equal(await page.getByText('light.a',{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.close();
  }
  console.log('WebKit: read-only blocks, conflict, stale zone, no action controls or markup injection; 320 and 1280');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
