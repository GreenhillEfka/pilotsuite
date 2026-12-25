'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/chat.js'),'utf8');
const start=source.indexOf("  const hermesTest=byId('styx-hermes-test')"),end=source.indexOf("  styxOllamaForm.addEventListener('submit'",start);
assert(start>=0&&end>start);
const block=source.slice(start,end);
const harness=()=>{
 const clicks=[],calls=[],replies=[];
 const button={isConnected:true,disabled:false,hidden:true,addEventListener:(type,fn)=>{assert.equal(type,'click');clicks.push(fn);}};
 const status={isConnected:true,textContent:'Noch nicht bestätigt.'};
 const env={byId:id=>id==='styx-hermes-test'?button:status,location:{hash:'#styx-settings'},styxSettingsView:{hidden:false},
   document:{hidden:false,visibilityState:'visible',addEventListener(){}},addEventListener(){},AbortController,
   fetch:async(url,options)=>{calls.push({url,options});return replies.shift();}};
 vm.runInNewContext(block,env);
 assert.equal(calls.length,0);assert.equal(clicks.length,1);
 return {button,status,calls,async reply(data,http=200){replies.push({ok:http===200,status:http,redirected:false,json:async()=>data});await clicks[0]();assert.equal(button.disabled,false);return status.textContent;}};
};
test('coarse unconfirmed Hermes configuration gives both fixed address and separate-password guidance, not a false credential diagnosis',async()=>{
 const h=harness(),out=await h.reply({status:'not_configured'});
 assert.match(out,/Separater Hermes-Anschluss nicht bestätigt/);
 assert.match(out,/https:\/\/homeassistant\.local:8443/);
 assert.match(out,/Hermes Access Password.*16–512 druckbare ASCII-Zeichen, ohne Leerzeichen/);
 assert.match(out,/Nicht den Assist-Schlüssel verwenden/);
 assert.match(out,/unverändertes Passwort nicht ersetzen/);
 assert.equal(h.calls.length,1);
 const [{url,options}]=h.calls;assert.equal(url,'api/v1/chat/hermes-models');assert.equal(options.method,'POST');assert.equal(options.headers['X-PilotSuite-Chat'],'1');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(Object.hasOwn(options,'body'),false);
});
test('existing distinct HTTPS, authorization, catalog-only outcomes remain exact and passive until deliberate click',async()=>{
 const h=harness();
 assert.equal(await h.reply({status:'authority_unavailable'},403),'Aktuelle Administratorberechtigung oder geprüfte Home-Assistant-Version nicht bestätigt.');
 assert.equal(await h.reply({status:'auth_failed'}),'Hermes hat die Zugangsdaten abgelehnt.');
 assert.equal(await h.reply({status:'connected',model_count:2}),'Modellliste bestätigt: 2 Modelle. Kein Chat getestet.');
 assert.equal(await h.reply({status:'connected',model_count:0}),'Modellliste erreichbar, aber kein Modell verfügbar. Kein Chat getestet.');
 assert.equal(h.calls.length,4);assert(h.calls.every(x=>x.url==='api/v1/chat/hermes-models'&&Object.hasOwn(x.options,'body')===false));
});
