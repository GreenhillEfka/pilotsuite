'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const zone=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel/zone-v27.js':'../custom_components/pilotsuite_single_action/zone.js');
  const outside=[];await page.route('http://learning.fixture/**',route=>route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'}));
  await page.route(url=>url.hostname!=='learning.fixture',route=>{outside.push(route.request().url());return route.abort();});
  await page.goto('http://learning.fixture/');await page.addScriptTag({path:zone});
  await page.locator('ps-zone-action').evaluate((host,app)=>{
   const connection=Object.assign(new EventTarget(),{connected:true});
   const anchor='binary_sensor.demo',light='light.demo',revision='a'.repeat(64),other='binary_sensor.other';
   window.calls=[];window.host=host;window.release=null;window.enrolled=false;window.observing=false;window.completed=false;window.invalidReview=false;window.invalidQuality=false;window.observedOnly=false;window.readinessReason=undefined;
   host.ha={user:{id:'fixture',is_admin:true},config:{time_zone:'Europe/Berlin'},connection,states:{},panels:{},
     ...(app?{panelContract:{legacy:false,mode:'native'}}:{})};
   host.workspace=true;host.offline=false;
   host.call=async(operation,args)=>{
    calls.push({operation,args});
    if(operation==='workspace')return args.anchor?{zone:'Testzone',presence:'on',members:[],dashboard_parameters:[],
      ...(args.anchor===anchor?{habitus_finite_learning:true}:{})}:{zones:[]};
    if(operation!=='finite_learning')throw Error('unexpected');
    if(args.operation==='enroll')window.enrolled=true;
    if(args.operation==='revoke')window.enrolled=false;
    if(args.operation==='start'){window.observing=true;return new Promise(resolve=>window.release=()=>resolve(payload()));}
    if(args.operation==='stop')window.observing=false;
    return payload();
   };
   function payload(){return {status:observing?'observing':enrolled?'enrolled':'available',revision,lights:[light],duration_seconds:900,
     ...(enrolled?{summary:{windows:completed?3:0,episodes:completed?3:0,
       per_light:[{entity:light,attested_manual_arrivals:completed?3:0}],last_end:null,
       review:{status:completed?(observedOnly?'observed_only':'evaluated'):'awaiting_complete_holdout',day_basis:'UTC',...(observedOnly?{training_hit_days_basis:'distinct_prior_utc_days'}:{}),
         lights:[{entity:light,eligible_for_review:true,qualified_observations:completed?3:0,manual:completed?3:0,no_action:0,
           ...(window.readinessReason!==undefined?{readiness_reason:window.readinessReason}:{}),training_hit_days:completed&&!invalidReview?(observedOnly?1:2):0,positive_holdout:completed,recommend:completed&&!observedOnly,pattern_quality:{status:completed?(observedOnly?'verification_pending':'evaluated'):'incomplete_holdout',score:completed&&!observedOnly?(invalidQuality?9:10):null,training_days:completed?(observedOnly?1:2):0,basis:'manual_arrival_share'}}]}}}:{}),
     ...(observing?{ends_at:new Date(Date.now()+900000).toISOString()}:{})};}
   void host.showNativeSettings(anchor);
  },app);
  const panel=page.getByRole('region',{name:'Habitus-Engine',exact:true});
  await panel.getByRole('heading',{name:'Begrenzte Lernbeobachtung'}).waitFor();
  await panel.getByText('Nur in derselben PilotSuite-Sitzung ausdrücklich bestätigte',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.operation==='finite_learning').length),0);
  const read=panel.getByRole('button',{name:'Lernstatus lesen'});await read.click();
  await panel.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  assert(await panel.getByRole('button',{name:'Lernfreigabe speichern'}).isDisabled());
  await panel.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await panel.getByRole('button',{name:'Lernfreigabe speichern'}).click();
  await panel.getByText('Lernfreigabe vorhanden. Keine automatische Beobachtung.').waitFor();
  await panel.getByText('Musterhäufigkeit: nicht bewertbar.',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.args?.operation==='start').length),0);
  await panel.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).click();
  await page.waitForFunction(()=>!!window.release);await page.evaluate(()=>window.release());
  await panel.getByRole('button',{name:'Beobachtung stoppen'}).waitFor();
  await panel.getByRole('button',{name:'Beobachtung stoppen'}).click();
  await panel.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).waitFor();
  assert.equal(await panel.getByText('Vorschlag: Aufnahme',{exact:false}).count(),0);
  // The actual shipping native projection exposes counts but deliberately
  // withholds operational scores/recommendations even for a sufficient shape.
  await page.evaluate(()=>{window.completed=true;window.observedOnly=true;});await read.click();
  await panel.getByText('Beobachtete Summen ohne Bewertung oder Vorschlag:',{exact:false}).waitFor();
  await panel.getByText('1 getrennter UTC-Tag mit Einschaltung vor dem letzten bestätigten Prüftag.',{exact:false}).waitFor();
  await panel.getByText('Musterhäufigkeit: nicht bewertbar.',{exact:false}).waitFor();
  assert.equal(await panel.getByText('Musterhäufigkeit: 10/10',{exact:false}).count(),0);
  assert.equal(await panel.getByText('Vorschlag: Aufnahme',{exact:false}).count(),0);
  const reasons=[
    ['unresolved_rule_scope','Regelumfang oder Lernfreigabe nicht bestätigt.'],
    ['not_candidate','Keine zusätzliche Leuchte zur geprüften Regel.'],
    ['incomplete_holdout','Aktueller vollständiger Prüffall fehlt.'],
    ['incomplete_day_evidence','Nicht alle Beobachtungen sind einem UTC-Tag zugeordnet.'],
    ['insufficient_prior_hit_days','Weniger als zwei getrennte frühere UTC-Tage mit Einschaltung.'],
    ['negative_holdout','Letzter vollständiger Prüffall ohne bestätigte Einschaltung.'],
    ['insufficient_manual_share','Anteil bestätigter manueller Einschaltungen unter 75 %.'],
    ['verification_pending','Unabhängige Mehrtagesprüfung steht noch aus.'],
    ['constructor','Nicht verfügbar.'],['__proto__','Nicht verfügbar.'],
    ['<script>untrusted</script>','Nicht verfügbar.'],[{kind:'verification_pending'},'Nicht verfügbar.'],
    [null,'Nicht verfügbar.'],[undefined,'Nicht verfügbar.']
  ];
  const reasonLine='Grund ohne Lernhinweis: ';
  await panel.getByText(reasonLine+'Nicht verfügbar.',{exact:true}).waitFor();
  const beforeReasons=await page.evaluate(()=>calls.length);
  for(const [code,label] of reasons){
    await page.evaluate(code=>window.readinessReason=code,code);await read.click();
    await panel.getByText(reasonLine+label,{exact:true}).waitFor();
    assert.equal(await panel.getByText('Vorschlag: Aufnahme',{exact:false}).count(),0);
    assert.equal(await panel.getByText('Musterhäufigkeit: 10/10',{exact:false}).count(),0);
    assert.equal(await panel.getByText('<script>untrusted</script>',{exact:false}).count(),0);
  }
  assert.deepEqual(await page.evaluate(start=>calls.slice(start).map(row=>[row.operation,row.args.operation]),beforeReasons),reasons.map(()=>['finite_learning','status']));
  // Preserve the future score-display contract as an isolated synthetic case.
  await page.evaluate(()=>window.observedOnly=false);await read.click();

  await panel.getByText('Vorschlag: Aufnahme in die geprüfte Zonen-Lichtautomatik prüfen.',{exact:false}).waitFor();
  assert.equal(await panel.getByText(reasonLine,{exact:false}).count(),0);
  await panel.getByText('Musterhäufigkeit: 10/10 · 3 von 3 vollständig abgeglichenen Anwesenheitsbeobachtungen mit bestätigter manueller Einschaltung; 2 getrennte Trainings-Tage. Skala: 1 = nie, 10 = immer. Kein Automationstrefferindex und keine Konfidenzaussage.',{exact:true}).waitFor();
  await page.evaluate(()=>window.invalidQuality=true);await read.click();
  await panel.getByText('Lernbeobachtung oder Freigabe nicht verfügbar.').waitFor();
  assert.equal(await panel.getByText('Musterhäufigkeit: 10/10',{exact:false}).count(),0);
  await page.evaluate(()=>window.invalidQuality=false);await read.click();
  await page.evaluate(()=>window.invalidReview=true);await read.click();
  await panel.getByText('Lernbeobachtung oder Freigabe nicht verfügbar.').waitFor();
  assert.equal(await panel.getByText('Vorschlag: Aufnahme',{exact:false}).count(),0);
  await page.evaluate(()=>window.invalidReview=false);await read.click();
  await panel.getByRole('button',{name:'Lernfreigabe widerrufen'}).click();
  await panel.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  assert.deepEqual(await page.evaluate(()=>calls.filter(row=>row.operation==='finite_learning').map(row=>row.args.operation)),
    ['status','enroll','start','stop','status',...reasons.map(()=> 'status'),'status','status','status','status','status','revoke']);
  await panel.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await panel.getByRole('button',{name:'Lernfreigabe speichern'}).click();
  await panel.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).click();
  await page.waitForFunction(()=>calls.filter(row=>row.args?.operation==='start').length===2);
  await page.evaluate(()=>host.showNativeSettings('binary_sensor.other'));
  await page.evaluate(()=>window.release());
  await page.waitForFunction(()=>calls.filter(row=>row.args?.operation==='stop').length===2);
  assert.equal(await panel.getByRole('heading',{name:'Begrenzte Lernbeobachtung'}).count(),0);
  assert.deepEqual(outside,[]);await page.close();
  console.log(`${app?'App':'Native'} ${width}: separate consent, deliberate start/stop, revoke, late-start cancellation and no automatic learning`);
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
