'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/chat.js'),'utf8');
const start=source.indexOf("  const hermesTest=byId('styx-hermes-test')"),end=source.indexOf("  styxOllamaForm.addEventListener('submit'",start);
assert(start>=0&&end>start);
const block=source.slice(start,end);
const harness=()=>{
 const clicks=[],calls=[],replies=[],timers=new Map();let timerId=0;
 const button={isConnected:true,disabled:false,hidden:true,addEventListener:(type,fn)=>{assert.equal(type,'click');clicks.push(fn);}};
 const status={isConnected:true,textContent:'Noch nicht bestätigt.'};
 const env={byId:id=>id==='styx-hermes-test'?button:status,location:{hash:'#styx-settings'},styxSettingsView:{hidden:false},
   document:{hidden:false,visibilityState:'visible',addEventListener(){}},addEventListener(){},AbortController,
   performance:{now:()=>0}, // immediate synthetic reply, no real elapsed time
   setTimeout(fn,delay){assert.equal(typeof fn,'function');assert.equal(delay,20000);assert.equal(timers.size,0);const id=++timerId;timers.set(id,fn);return id;},
   clearTimeout(id){assert(timers.delete(id),'exact pending observation timer retired');},
   fetch:async(url,options)=>{calls.push({url,options});return replies.shift();}};
 vm.runInNewContext(block,env);
 assert.equal(calls.length,0);assert.equal(clicks.length,1);
 return {button,status,calls,async reply(data,http=200){replies.push({ok:http===200,status:http,redirected:false,json:async()=>data});await clicks[0]({isTrusted:true});assert.equal(button.disabled,false);assert.equal(timers.size,0);assert.equal(replies.length,0);return status.textContent;}};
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
test('count-only setup can independently confirm exact configured alias, never send a prompt or surface raw IDs',async()=>{
 const h=harness();
 for(const [model,pattern] of [['matched',/Konfigurierte Modell-ID gemeldet\./],['missing',/Konfigurierte Modell-ID nicht gemeldet\./],['invalid',/Konfigurierte Modell-ID ungültig\./]]){
  const out=await h.reply({status:'connected',model_count:2,configured_model:model});
  assert.match(out,/Modellliste bestätigt: 2 Modelle\. Kein Chat getestet\./);assert.match(out,pattern);
 }
 assert.match(await h.reply({status:'connected',model_count:0,configured_model:'missing'}),/Konfigurierte Modell-ID nicht gemeldet\./);
 assert.doesNotMatch(await h.reply({status:'connected',model_count:2,configured_model:'matched'},403),/Modellliste bestätigt|Konfigurierte Modell-ID gemeldet/);
 for(const invalid of [{status:'connected',model_count:0,configured_model:'matched'}, {status:'connected',model_count:2,configured_model:'raw-alias'}, {status:'connected',model_count:2,configured_model:'matched',models:['raw-alias']}]){
  const text=await h.reply(invalid);assert.doesNotMatch(text,/Modellliste bestätigt|raw-alias/);
 }
 assert(h.calls.every(x=>x.url==='api/v1/chat/hermes-models'&&Object.hasOwn(x.options,'body')===false));
});
test('legacy Hermes model count is not a model selection or chat activation; use the exact installed App option',()=>{
 const html=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/chat.html'),'utf8');
 const translations=fs.readFileSync(path.resolve(__dirname,'../translations/de.yaml'),'utf8');
 const legacy=html.slice(html.indexOf('id="styx-hermes-legacy"'),html.indexOf('id="styx-hermes-native"'));
 const modelLabel=translations.match(/^  styx_hermes_manual_profile:\n    name: "([^"]+)"$/m)?.[1];
 assert.equal(modelLabel,'Hermes (lokal) · Exakte Modell-ID');
 assert.match(legacy,/Der Modelllistentest zeigt die Anzahl gemeldeter Modelle und prüft eine vorhandene exakte Modell-ID aus der App-Konfiguration, ohne Modell-IDs aus der Antwort anzuzeigen\. Er ist kein Chat-Test\./);
 assert(legacy.includes('Für eine künftige manuelle Nachricht die vom lokalen Hermes gemeldete Modell-ID in der PilotSuite-Konfiguration unter „'+modelLabel+'“ eintragen.'));
 assert.match(legacy,/Manuelle Hermes-Nachrichten sind noch nicht freigegeben/);
 assert.match(legacy,/<button type="button" disabled aria-describedby="styx-hermes-manual-status">Manuelle Hermes-Nachricht senden<\/button>/);
 assert.doesNotMatch(legacy,/Hermes-Profil/);
});

test('direct App Hermes setup distinguishes boot-time configuration, option-only enable and explicit disable',()=>{
 const html=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/web/chat.html'),'utf8');
 const translations=fs.readFileSync(path.resolve(__dirname,'../translations/de.yaml'),'utf8');
 const page=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/chat_api.py'),'utf8');
 const legacy=html.slice(html.indexOf('id="styx-hermes-legacy"'),html.indexOf('id="styx-hermes-native"'));
 const allowLabel=translations.match(/^  styx_hermes_manual_enabled:\n    name: "([^"]+)"$/m)?.[1];
 assert.equal(allowLabel,'Hermes (lokal) · Manuelle Nachrichten erlauben');
 assert(legacy.includes('Die Option „'+allowLabel+'“ allein aktiviert den Versand nicht.'));
 assert.match(legacy,/Zum Deaktivieren das Hermes API-Passwort in der PilotSuite-Konfiguration leeren und die Freigabe für manuelle Nachrichten ausschalten\./);
 assert.match(legacy,/Nach dem Speichern die PilotSuite-App neu starten, nicht Home Assistant\./);
 assert.match(legacy,/Der normale Styx-Chat bleibt unabhängig verfügbar\./);
 assert.match(legacy,/<button type="button" disabled aria-describedby="styx-hermes-manual-status">Manuelle Hermes-Nachricht senden<\/button>/);
 assert.match(page,/Hermes API-Passwort in der App-Konfiguration vorhanden; Modellliste noch nicht geprüft\. Stand beim App-Start; kein Live-Nachweis\./);
});
