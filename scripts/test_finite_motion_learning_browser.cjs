'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
(async()=>{
 const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
 try{for(const width of [320,1280])for(const app of [false,true]){
  const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(7500);
  const base=path.resolve(__dirname,app?'../pilotsuite/pilotsuite/web/app-panel':'../custom_components/pilotsuite_single_action');
  const source=app?'zone-v27.js':'zone.js',routeModule=app?'brain-motion-routes-v1.js':'brain_motion_routes_view.js';
  await page.route('http://motion.fixture/**',route=>{
    const name=new URL(route.request().url()).pathname.slice(1);
    const assets={'brain-motion-routes-v1.js':routeModule,'brain-v7.js':app?'brain-v7.js':'native_brain.js',
      'brain-scene-v5.js':app?'brain-scene-v5.js':'shared_brain_scene.js'};
    return assets[name]?route.fulfill({contentType:'application/javascript',path:path.join(base,assets[name])}):
      route.fulfill({contentType:'text/html',body:'<ps-zone-action></ps-zone-action>'});
  });
  await page.goto('http://motion.fixture/');await page.addScriptTag({path:path.join(base,source)});
  await page.evaluate(app=>{
    const host=document.querySelector('ps-zone-action');
    const a='binary_sensor.demo_a',b='binary_sensor.demo_b',zones=[{anchor:a,name:'Arbeitszimmer',state:'on'},{anchor:b,name:'Flur',state:'off'}];
    const connection=Object.assign(new EventTarget(),{connected:true});
    host.ha={user:{id:'demo',is_admin:true},config:{time_zone:'Europe/Berlin'},connection,states:{},panels:{},
     ...(app?{panelContract:{legacy:false,mode:'native'}}:{})};
    host.offline=false;host.workspace=true;
    window.calls=[];window.enrolled=false;window.observing=false;window.completed=false;
    const review={schema:'pilotsuite-motion-proposals/1',status:'reconciled_observation',observed_minutes:15,max_gap_seconds:45,
      proposals:[[a,b],[b,a]].map(([from,to])=>({from,to,observed_follows:3,counterexamples:2,censored:1,distinct_minute_bins:2,next_analysis:'review_existing_zone_rules'}))};
    const payload=()=>({kind:'route',pair:[a,b],sensors:['binary_sensor.motion_a','binary_sensor.motion_b'],
      status:observing?'observing':enrolled?'enrolled':'available',revision:'a'.repeat(64),duration_seconds:900,
      summary:{windows:completed?1:0,review:completed&&enrolled&&!observing?review:null},
      ...(observing?{ends_at:new Date(Date.now()+900000).toISOString()}:{})});
    host.call=async(operation,args)=>{
      calls.push({operation,args});
      if(operation==='workspace')return args.anchor?{zone:'Flur',members:[],sensors:{items:[]},scenes:[],subrooms:[],rule_parameters:[]}:{zones};
      if(operation==='brain_topology')return {rules:[]};
      if(operation==='brain_motion_routes')return {schema:'pilotsuite-motion-routes/1',assigned_inputs:2,recorded_inputs:2,
        finite_route_learning:true,zones:[{a,b,a_to_b:3,b_to_a:3}],places:[]};
      if(operation!=='finite_learning'||args.anchor!==a||args.peer!==b)throw Error('wrong route');
      if(args.operation==='enroll')enrolled=true;
      if(args.operation==='revoke'){enrolled=false;observing=false;}
      if(args.operation==='start'){observing=true;return new Promise(resolve=>window.release=()=>resolve(payload()));}
      if(args.operation==='stop')observing=false;
      return payload();
    };
    void host.showNativeBrain(null);
  },app);
  await page.getByText('Historische Bewegungswege',{exact:true}).click();
  await page.getByRole('button',{name:'Letzte sechs Stunden laden'}).click();
  const select=page.getByLabel('Zweite Habituszone für den Lernabgleich');
  await select.selectOption('binary_sensor.demo_b');
  const read=page.getByRole('button',{name:'Lernstatus lesen'});
  await read.waitFor();
  assert.equal(await page.evaluate(()=>calls.filter(row=>row.operation==='finite_learning').length),0);
  await read.click();await page.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  await page.getByLabel('Lernfreigabe für diese Zuordnung erteilen').check();
  await page.getByRole('button',{name:'Lernfreigabe speichern'}).click();
  await page.getByText('Lernfreigabe vorhanden. Keine automatische Beobachtung.').waitFor();
  await page.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).click();
  await page.waitForFunction(()=>!!window.release);await page.evaluate(()=>window.release());
  await page.getByRole('button',{name:'Beobachtung stoppen'}).click();
  await page.getByRole('button',{name:'15 Minuten Lernbeobachtung starten'}).waitFor();
  await page.evaluate(()=>window.completed=true);await read.click();
  await page.getByText(/binary_sensor.demo_a → binary_sensor.demo_b: 3 passende Folgen · 2 Gegenbeispiele/).waitFor();
  await page.getByRole('button',{name:'Lernfreigabe widerrufen'}).click();
  await page.getByText('Keine Lernfreigabe für diese Zuordnung.').waitFor();
  assert.equal(await page.getByText(/3 passende Folgen · 2 Gegenbeispiele/).count(),0);
  assert.deepEqual(await page.evaluate(()=>calls.filter(row=>row.operation==='finite_learning').map(row=>row.args.operation)),
    ['status','enroll','start','stop','status','revoke']);
  await page.close();console.log((app?'App':'Native')+width+': finite learning shared pair lifecycle, deliberate consent, counterexamples and revoke');
 }}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
