'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{
  for(const width of [1280,320]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(7500);
   page.on('pageerror',error=>console.error('fixture page error:',error));
   page.on('console',message=>{if(message.type()==='error')console.error('fixture console:',message.text());});
   let requests=[];
   await page.route('http://styx-design.test/**',request=>{
    const route=new URL(request.request().url()).pathname;requests.push(route);
    return request.fulfill({contentType:'text/html',body:'<main></main>'});
   });
   await page.goto('http://styx-design.test/pilotsuite-zone');
   const source=require('node:fs').readFileSync(path.join(__dirname,'../custom_components/pilotsuite_single_action/styx_conversation_workspace.js'),'utf8');
   await page.addScriptTag({content:source.replace('export function','function')});
   await page.addScriptTag({content:`
      window.calls=[];window.resolve=null;window.reject=null;
      window.make=(mode)=>{
        const local=document.createElement('section');
        local.innerHTML='<h2>Styx · Zonenauskunft</h2><label>Lokale Frage<input></label>';
        const available=mode!=='off';
        const providers=[
          {id:'private',name:'Testanbieter',scope:'local',agents:[{id:'conversation.one',name:'Ein Agent',textOnly:true}]},
          {id:'remote',name:'Testanbieter',scope:'external',agents:[{id:'conversation.two',name:'Zwei Agent',textOnly:true},
            {id:'conversation.admin',name:'Geräte steuern',textOnly:false}]}
        ];
        window.widget=createStyxConversationWorkspace({document,local,
          conversation:{available,providers,send:packet=>{window.calls.push(packet);
            return new Promise((resolve,reject)=>{window.resolve=resolve;window.reject=reject;});}}});
        document.querySelector('main').replaceChildren(widget.element);
      };
      make('off');
   `});
   await page.getByRole('heading',{name:'Styx · Zonenauskunft',exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Chat',exact:true}).count(),0);
   await page.evaluate(()=>window.make('available'));
   const chat=page.getByRole('button',{name:'Chat',exact:true});
   const local=page.getByRole('button',{name:'Zonenauskunft',exact:true});
   await page.getByRole('textbox',{name:'Lokale Frage'}).fill('Wohnbereich bleibt nur lokal');
   await chat.click();
   assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Styx · Chat');
   const send=page.getByRole('button',{name:'Nachricht senden',exact:true});
   const draft=page.getByRole('textbox',{name:'Deine Nachricht'});
   const provider=page.getByRole('combobox',{name:'Anbieter',exact:true});
   const agent=page.getByRole('combobox',{name:'Agent',exact:true});
   for(const el of [draft,provider,agent,send]){
    const rect=await el.boundingBox();
    assert.ok(rect.height>=44&&rect.x>=0&&rect.x+rect.width<=width,'chat controls fit within viewport');
   }
   await draft.fill('Nur diese Nachricht');
   assert.ok(await send.isDisabled());
   await provider.selectOption('remote');
   await page.getByText(/verlässt ausschließlich der eingegebene Text/).waitFor();
   assert.equal(await agent.getByRole('option',{name:'Geräte steuern'}).count(),0);
   await agent.selectOption('conversation.two');
   await page.getByRole('button',{name:'Zur Zonenauskunft',exact:true}).click();
   assert.equal(await local.evaluate(el=>document.activeElement===el),true);
   assert.equal(await page.getByRole('textbox',{name:'Lokale Frage'}).inputValue(),'Wohnbereich bleibt nur lokal');
   await chat.click();
   assert.equal(await draft.inputValue(),'Nur diese Nachricht');
   assert.deepEqual(await page.evaluate(()=>window.calls),[],'opening, choices, local draft and Back send nothing');
   await send.click();
   await page.getByText('Nachricht wird gesendet …',{exact:true}).waitFor();
   assert.deepEqual(await page.evaluate(()=>window.calls),[{provider:'remote',agent:'conversation.two',text:'Nur diese Nachricht'}]);
   assert.ok(await send.isDisabled());
   await page.evaluate(()=>window.reject(new Error('not known')));
   await page.getByText(/Es wurde nichts automatisch erneut gesendet/).waitFor();
   assert.equal(await draft.inputValue(),'Nur diese Nachricht');
   await provider.selectOption('private');
   await page.getByText(/lokalen Anbieter Testanbieter/).waitFor();
   assert.ok(await send.isDisabled(),'switching provider never picks an agent automatically');
   await agent.selectOption('conversation.one');
   await send.click();
   await page.evaluate(()=>window.resolve({text:'<b>Antwort</b>'}));
   await page.getByText('<b>Antwort</b>',{exact:true}).waitFor();
   assert.equal(await page.getByRole('strong').count(),0);
   assert.equal(await draft.inputValue(),'');
   await draft.fill('Entwurf beim Moduswechsel');
   await send.click();
   await page.getByText('Nachricht wird gesendet …',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Zur Zonenauskunft',exact:true}).click();
   await chat.click();
   assert.ok(await send.isDisabled(),'returning keeps the original request lock');
   assert.equal(await page.evaluate(()=>window.calls.length),3,'return does not resend');
   await page.evaluate(()=>window.resolve({text:'Verspätet nach Moduswechsel'}));
   await page.waitForFunction(()=>!document.querySelector('.ps-styx-chat-form button').disabled);
   assert.equal(await page.getByText('Verspätet nach Moduswechsel',{exact:true}).count(),0);
   assert.equal(await draft.inputValue(),'Entwurf beim Moduswechsel');
   assert.equal(await page.evaluate(()=>window.calls.length),3);

   await send.click(); // explicit second attempt, never an automatic retry
   assert.equal(await page.evaluate(()=>window.calls.length),4);
   // Simulate the host replacing target options while a request is pending.
   // Even if it returns to the original target, that response is stale.
   await provider.evaluate(el=>{
    el.value='remote';el.dispatchEvent(new Event('change'));
    el.value='private';el.dispatchEvent(new Event('change'));
   });
   await agent.evaluate(el=>{el.value='conversation.one';el.dispatchEvent(new Event('change'));});
   assert.ok(await send.isDisabled());
   await page.evaluate(()=>window.resolve({text:'Verspätet nach Zielwechsel'}));
   await page.waitForFunction(()=>!document.querySelector('.ps-styx-chat-form button').disabled);
   assert.equal(await page.getByText('Verspätet nach Zielwechsel',{exact:true}).count(),0);
   assert.equal(await draft.inputValue(),'Entwurf beim Moduswechsel');
   assert.equal(await page.evaluate(()=>window.calls.length),4);

   await send.click();
   await page.getByText('Nachricht wird gesendet …',{exact:true}).waitFor();
   await page.evaluate(async()=>{
    window.widget.dispose();
    window.resolve({text:'Veraltete Antwort'});
    await Promise.resolve();
   });
   assert.equal(await draft.inputValue(),'');
   assert.equal(await page.getByText('Veraltete Antwort',{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.calls.length),5);
   assert.deepEqual(requests,['/pilotsuite-zone'],'widget does not fetch or request another login');
   console.log(width+': optional mode absent if unavailable, explicit text-only provider+agent, same-view focus, late mode/target reply ignored, no auto data or retry');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
