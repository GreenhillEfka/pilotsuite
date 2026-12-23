'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const http=require('node:http');
const fs=require('node:fs');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||process.env.PLAYWRIGHT||'playwright');
const source=path.resolve(__dirname,'../custom_components/pilotsuite_single_action');
const modules=new Set(['styx_native_text_panel.js','styx_native_text_client.js',
 'styx_conversation_workspace.js','styx_provider_disclosure.js']);
(async()=>{
 const server=http.createServer((req,res)=>{
  const name=req.url.split('/').pop();
  if(req.url==='/pilotsuite-zone')return res.writeHead(200,{'content-type':'text/html'}).end('<ps-zone-action></ps-zone-action>');
  if(req.url==='/pilotsuite-single-action/'+name&&modules.has(name)){
   res.writeHead(200,{'content-type':'text/javascript'});return fs.createReadStream(path.join(source,name)).pipe(res);
  }
  res.writeHead(404).end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:820}});
   const blocked=[];
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){blocked.push(url.origin);return route.abort();}
    return route.continue();
   });
   await page.goto(origin+'/pilotsuite-zone');
   await page.addScriptTag({path:path.join(source,'zone.js')});
   await page.locator('ps-zone-action').evaluate(host=>{
    window.calls=[];window.reads=[];
    host.ha={user:{id:'fixture',is_admin:true},connection:{},panels:{'pilotsuite-zone':
      {title:'PilotSuite',config:{pilotsuite_styx_text_preview:true}}},
      callWS:packet=>{
        window.calls.push(packet);
        if(packet.type.endsWith('/styx_text_catalogue'))return Promise.resolve({available:true,catalogue:'a'.repeat(32),
          providers:[{id:'ollama',name:'Testanbieter',scope:'external',
            agents:[{id:'conversation.fixture',name:'Testagent',textOnly:true}]}]});
        if(packet.type.endsWith('/styx_text_send'))return new Promise(resolve=>window.reply=resolve);
        throw Error('unexpected command');
      }};
    host.call=async(kind,payload)=>{
      window.reads.push({kind,...payload});
      return {answer:'Lokale Antwort',code:'presence',choices:[]};
    };
    host.workspace=true;host.offline=false;host.showNativeStyx();
   });
   const check=page.getByRole('button',{name:'Verfügbare Textanbieter prüfen',exact:true});
   await check.waitFor();
   await page.getByText(/Hermes Agent: nur separater manueller Anschluss geplant/).waitFor();
   assert.equal(await page.locator("[data-ps-hermes-manual-boundary]").count(),1);
   assert.deepEqual(await page.evaluate(()=>window.calls),[]);
   await check.click();
   await page.getByRole('button',{name:'Chat',exact:true}).click();
   const message=page.getByRole('textbox',{name:'Deine Nachricht'});
   await page.getByRole('combobox',{name:'Anbieter',exact:true}).selectOption('ollama');
   await page.getByRole('combobox',{name:'Agent',exact:true}).selectOption('conversation.fixture');
   await message.fill('Testchat ohne Hausdaten');
   const lookup=page.getByRole('textbox',{name:'Frage zur Zone'});
   await lookup.fill('LOKALMARKER');
   await page.getByRole('button',{name:'Auskunft prüfen',exact:true}).click();
   await page.getByText('Lokale Antwort',{exact:true}).waitFor();
   assert.equal(await message.inputValue(),'Testchat ohne Hausdaten');
   assert.equal((await page.evaluate(()=>window.calls)).length,1);
   await page.getByRole('button',{name:'Nachricht senden',exact:true}).click();
   const calls=await page.evaluate(()=>window.calls);
   assert.equal(calls.length,2);
   const {request_id,...payload}=calls[1];assert.match(request_id,/^[0-9a-f]{32}$/);
   assert.deepEqual(payload,{type:'pilotsuite_single_action/styx_text_send',catalogue:'a'.repeat(32),
     provider:'ollama',agent:'conversation.fixture',text:'Testchat ohne Hausdaten',confirmed:true});
   await page.locator('ps-zone-action').evaluate(host=>host.draw('Andere Ansicht','Fixture'));
   await page.evaluate(()=>window.reply({text:'SPÄTE ANTWORT'}));
   assert.equal(await page.getByText('SPÄTE ANTWORT',{exact:true}).count(),0);
   assert.deepEqual(blocked,[]);
   await page.close();
   console.log(width+': same HA session, deliberate provider check/send; local draft stays separate and late chat response discarded');
  }
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
