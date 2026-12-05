// Playwright drives the same normal Foundation control in both zones; no canned replies.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {connect} = require('node:net');
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT);
const out = process.argv[2];
const api = zone => `api/v1/zones/${zone}/presence`;
const A = 'room', B = 'pulse_room';
const AM = 'binary_sensor.demo_motion', BM = 'binary_sensor.fixture_pulse';
const noMotion = 'Keine belegte Bewegung in dieser Auswertungssitzung verfügbar.';
const noWhy = 'Kein belastbarer Auswertungsgrund verfügbar.';

async function replay(browser, label, prefix, width) {
  const child = spawn(process.env.PYTHON, ['-B','scripts/zone_diagnosis_fixture.py',prefix]);
  const closed = once(child, 'close');
  const feed = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  let stderr = '', context;
  child.stderr.on('data', data => {stderr += data;});
  async function receive() {
    let timer;
    try {
      const line = await Promise.race([feed.next(), new Promise((_,reject) => {
        timer = setTimeout(() => reject(Error(`fixture timed out: ${stderr}`)), 10000);
      })]);
      assert.equal(line.done,false,stderr);
      return JSON.parse(line.value);
    } finally { clearTimeout(timer); }
  }
  async function cmd(action) {child.stdin.write(JSON.stringify({action})+'\n');return receive();}
  try {
    const {url,motion_a} = await receive();
    const base = new URL(url);
    assert.equal(base.hostname,'127.0.0.1');
    context = await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    const blocked = [], browserLog = [], directLog = [], errors = [], records = [];
    await context.route('**/*', route => {
      const r = route.request(), u = new URL(r.url());
      if (r.method()==='GET' && u.origin===base.origin && u.pathname.startsWith(base.pathname)) return route.continue();
      blocked.push([r.method(),u.href]);return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{
      const u = new URL(r.url());browserLog.push([r.request().method(),u.pathname+u.search,r.status()]);
    });
    assert.equal((await page.goto(url)).status(),200);
    const doc = page.locator('#ps-structure-documentation');
    const panel = page.getByRole('region',{name:'Präsenzbewertung',exact:true});
    const button = panel.getByRole('button',{name:'Präsenzbewertung lesen',exact:true});
    async function select(id) {
      await page.getByRole('link',{name:'Habituszonen',exact:true}).click();
      await page.locator(`button[data-ps-zone="${id}"]`).press('Enter');
      await doc.getByRole('heading',{name:id,exact:true}).waitFor();
      await panel.getByText('Noch keine Präsenzbewertung für diese Zonenauswahl gelesen.',{exact:true}).waitFor();
      await doc.getByText('Keine prüfbare Quelle für einen Soll/Ist-Vergleich.',{exact:true}).waitFor();
    }
    async function read(name, zone, state, reason, motion, visible, forbidden) {
      const db = (await cmd('check')).db_sha256;
      const u = new URL(api(zone),base);
      const response = await fetch(u,{redirect:'error'});
      assert.equal(response.status,200);
      directLog.push(['GET',u.pathname,response.status]);
      assert.equal(response.headers.get('cache-control'),'no-store');
      const body = await response.json();
      assert.equal(body.zone_id,zone);
      assert.equal(body.current?.state ?? null,state);
      assert.equal(body.current?.reason ?? null,reason);
      const arrival = page.waitForResponse(r=>r.url()===u.href);
      await button.press('Enter');
      const observed = await (await arrival).json();
      assert.deepEqual(observed,body);
      // On baseline this fails for the actual missing contract, not fixture startup.
      assert.deepEqual(body.last_motion,motion,'PS022_LAST_MOTION_MISSING '+name);
      for(const text of visible) await panel.getByText(text,{exact:true}).waitFor();
      if(name==='quiet-continuous'){
        assert.equal(body.existing.comparison,'different');
        await panel.getByText(/^HA-Raumstatus: Aus · /).waitFor();
        await panel.getByText('HA-Nachlauftimer: Läuft · timer.fixture_existing',{exact:true}).waitFor();
        await panel.getByText(/^Restzeit des HA-Timers beim Abruf: \d+ s · kein konfigurierter Nachlaufwert\./).waitFor();
        await panel.getByText('Vergleich mit HA-Raumstatus: Weicht ab.',{exact:true}).waitFor();
      }
      const rendered = await panel.innerText();
      if(motion) {
        const shown = panel.locator('time').filter({hasText:motion.observed_at});
        assert.equal(await shown.getAttribute('datetime'),motion.observed_at);
        assert.match(rendered,/Letzte belegte Bewegung \(laufende Auswertung\)/);
        assert.match(rendered,new RegExp(motion.entity_id.replaceAll('.','\\.')));
      } else assert.doesNotMatch(rendered,/Letzte belegte Bewegung \(laufende Auswertung\)/);
      assert.ok(!rendered.includes(forbidden),rendered);
      assert.doesNotMatch(rendered,/abwesend|keine Bewegung erkannt|hat .* ausgelöst/i);
      assert.equal((await cmd('check')).db_sha256,db,'GET changed the fixture store');
      assert.equal(await button.evaluate(b=>b===document.activeElement),true);
      records.push({name,body,rendered});
    }
    const evidenceA = {entity_id:AM,observed_at:motion_a};
    await select(A);
    await read('quiet-continuous',A,'occupied','continuous_presence',evidenceA,
      ['Belegt · gültige Dauerquelle','Auswertungsgrund: Gültige Dauerpräsenz.','Dauerquelle: binary_sensor.demo_presence'],BM);
    await select(B);
    await read('foreign-only-and-missing',B,'unknown','no_recent_presence_basis',null,
      [noMotion,noWhy],AM);
    const {motion_b} = await cmd('pulse');
    await read('own-pulse',B,'grace','grace_deadline_pending',{entity_id:BM,observed_at:motion_b},
      ['Nachlauf','Auswertungsgrund: Ursprünglicher Nachlauf läuft.'],AM);
    await select(A);
    await read('foreign-newer-than-own',A,'occupied','continuous_presence',evidenceA,
      ['Belegt · gültige Dauerquelle'],motion_b);
    await cmd('move');
    await select(B);
    await read('source-moved-to-other-zone',B,null,null,null,[noMotion,noWhy],motion_b);
    await cmd('move_back');
    await cmd('replace');
    await read('replacement-same-id',B,null,null,null,[noMotion,noWhy],motion_b);
    await cmd('stale');
    await select(A);
    await read('stale-evaluation',A,null,null,null,[noMotion,noWhy],motion_a);
    assert.deepEqual([blocked,errors],[[],[]]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await context.close(); context = null;
    const server = await cmd('finish');
    child.stdin.end();
    assert.deepEqual(await closed,[0,null],stderr);
    assert.equal(server.outbound_connect_attempts,0);
    assert.ok(server.requests.every(r=>r[0]==='GET' && r[2]===200));
    const stable = rows => rows.map(r=>JSON.stringify(r)).sort();
    assert.deepEqual(stable(server.requests),stable([...browserLog,...directLog]));
    assert.equal(browserLog.filter(r=>r[1].endsWith('/presence')).length,records.length);
    await new Promise((ok,fail)=>{
      const socket = connect(Number(base.port),'127.0.0.1');
      socket.on('connect',()=>{socket.destroy();fail(Error('fixture listener still open'));});
      socket.on('error',e=>e.code==='ECONNREFUSED'?ok():fail(e));
      socket.setTimeout(2500,()=>{socket.destroy();fail(Error('port check stalled'));});
    });
    writeFileSync(join(out,label+'.json'),JSON.stringify({width,prefix,records,browserLog,directLog,server,closed:'ECONNREFUSED'},null,2)+'\n');
    console.log(label,JSON.stringify({scenarios:records.length,browser:browserLog.length,direct:directLog.length,ingress:server.requests.length}));
  } finally {
    child.stdin.end();
    try {await context?.close();}
    finally {
      const kill = setTimeout(()=>child.kill('SIGKILL'),4000);
      try {await closed;} finally {clearTimeout(kill);}
      if(stderr)writeFileSync(join(out,label+'.stderr.log'),stderr);
    }
  }
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.PILOTSUITE_CHROMIUM,args:['--disable-background-networking']});
  try {
    for(const [label,prefix] of [['root',''],['prefix','/api/hassio_ingress/ps022']]) {
      for(const width of [1280,360]) await replay(browser,`${label}-${width}`,prefix,width);
    }
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
