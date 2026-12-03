// Fresh Chromium contexts against the actual prefixed product; no HTTP response stubs.
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const path = require('node:path');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');
const cases = [
  ['manual','08', /Handvorrang wurde respektiert.*keinen Aus-Auftrag/, ['event','trace','report'], 'on'],
  ['automatic','12', /Automatikbesitz.*Aus-Auftrag ausgelöst/, ['event','trace','report'], 'off'],
  ['recorder','16', /fehlt die Regelspur.*Ursache bleibt offen/, ['event','gap','report'], 'off'],
  ['foreign','21', /keine eindeutig gebundene Regelspur.*Ursache bleibt offen/, ['event'], null],
];
const question = 'Warum blieb das Licht an?';
const revision = 'fixture-vacancy-r2';
const emit = data => console.log(JSON.stringify(data));
const refs = async tags => tags.evaluateAll(nodes => nodes.map(el => el.dataset.evidenceRef).sort());

async function proof(browser, viewport) {
  const mobile = viewport.width === 320;
  const child = spawn(process.env.PYTHON || 'python3.14', ['scripts/bound_kitchen_browser_fixture.py'], {
    cwd: root, env:{PATH:process.env.PATH, HOME:process.env.HOME, TMPDIR:process.env.TMPDIR,
      PYTHONDONTWRITEBYTECODE:'1', PYTHONPATH:path.join(root,'pilotsuite')}, stdio:['pipe','pipe','inherit'],
  });
  const exit = once(child,'exit');
  const lines = createInterface({input:child.stdout});
  const output = lines[Symbol.asyncIterator]();
  async function read() {
    const timer = setTimeout(() => child.kill(), 15000);
    try {
      const line = await output.next();
      assert(!line.done, 'Fixture stopped before returning a snapshot');
      return JSON.parse(line.value);
    } finally { clearTimeout(timer); }
  }
  async function snapshot() { child.stdin.write('snapshot\n'); return read(); }
  let context;
  try {
    const {url, zone} = await read();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/prefix\/$/);
    const before = await snapshot();
    const inspectorUrl = `${url}api/v1/zones/${zone}/organization/run-evidence`;
    const chatUrl = url + 'api/v1/chat';
    const allowedPosts = new Set([inspectorUrl, chatUrl]);
    context = await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,
      reducedMotion:mobile?'reduce':'no-preference',timezoneId:'America/Los_Angeles',serviceWorkers:'block'});
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const blocked=[], errors=[], failures=[], responses=[];
    await context.route('**/*', route => {
      const r=route.request(), target=new URL(r.url());
      const allowedGet = target.pathname.startsWith('/prefix/') && !/\bverify\b/.test(target.search);
      if (r.url().startsWith(url) && (r.method() === 'GET' && allowedGet ||
           r.method() === 'POST' && allowedPosts.has(r.url()))) return route.continue();
      blocked.push([r.method(),r.url()]);
      return route.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if(message.type()==='error') errors.push(message.text());});
    page.on('requestfailed', req => failures.push([req.method(),req.url(),req.failure()?.errorText]));
    page.on('response', r => responses.push([r.request().method(),r.url().slice(url.length),r.status()]));
    const use = el => mobile ? el.tap() : el.click();
    const log = page.getByRole('log');
    const picker = page.getByLabel('Laufzeit (UTC)');
    const prompt = page.locator('#chat-prompt');
    const submit = page.getByRole('button',{name:'Senden',exact:true});
    const select = page.getByLabel('Belegfrage');
    const runMarker = region => region.locator('[data-bound-run-id]');
    const sourceLinks = region => region.locator('[data-evidence-ref]');
    async function tabTo(target) {
      assert.equal(await target.count(),1,'Expected a unique keyboard control');
      for (let n=0; n<180; n++) {
        if (await target.evaluate(el=>document.activeElement===el)) {
          assert(await target.evaluate(el=>el.matches(':focus-visible')));
          return;
        }
        await page.keyboard.press('Tab');
      }
      assert.fail('Control was not reachable by Tab');
    }
    async function turn(endpoint, button, keyboard = false) {
      const [response] = await Promise.all([page.waitForResponse(r => r.url()===endpoint &&
        r.request().method()==='POST'), keyboard ? page.keyboard.press('Enter') : use(button)]);
      assert.equal(response.status(),200);
      const sent = response.request().postDataJSON();
      const payload = await response.json();
      assert.equal(payload.evidence_view.mode,'simulation');
      assert.equal(payload.evidence_view.physical_effect,'unconfirmed');
      return {sent,payload};
    }
    async function detail(region, row, keyboard = false) {
      const link = region.locator(`[data-evidence-ref="${row.ref}"]`);
      if (keyboard) { await tabTo(link); await page.keyboard.press('Enter'); }
      else await use(link);
      assert.equal(await link.getAttribute('aria-expanded'),'true');
      const active = page.locator(':focus');
      assert.equal(await active.getAttribute('id'),await link.getAttribute('aria-controls'));
      const [source, utc, ...text] = (await active.textContent()).split(' · ');
      assert.equal(source,row.source);
      assert.equal(utc,`${row.timestamp} (UTC)`);
      assert.equal(text.join(' · '),row.text);
    }
    async function screenshot(name, subject) {
      if (!process.env.DEMO_OUT) return;
      await subject.scrollIntoViewIfNeeded();
      if (mobile) await subject.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 90));
      await page.screenshot({path:path.join(process.env.DEMO_OUT,name+'.png'),animations:'disabled'});
    }
    await page.goto(url);
    await use(page.getByRole('link',{name:'Hauschat öffnen'}));
    await page.waitForURL(url+'chat');
    await use(page.getByRole('button',{name:/^\d+: Küche$/}));
    await select.selectOption('kitchen-off-request');
    await page.locator('#chat-model option[value="qwen3:0.6b"]').waitFor({state:'attached'});
    assert.equal(await picker.inputValue(),'');
    assert.equal(await submit.isDisabled(),true);
    assert.deepEqual((await snapshot()).reads,[]);
    const controls = [];
    for (const [tag, minute, wording, suffixes, report] of cases) {
      const at=`2026-11-20T10:${minute}:00Z`;
      await picker.selectOption(at);
      await prompt.fill(question);
      await tabTo(submit);
      const {sent,payload} = await turn(chatUrl,submit,true);
      const view=payload.evidence_view, expected=suffixes.map(s=>`kit-${tag}-${s}`).sort();
      assert.deepEqual(sent.scoped_evidence,{view:'kitchen-off-request',revision:'1',selected_at:at});
      assert.deepEqual(sent.messages,[{role:'user',content:question}]);
      assert(!('brain' in sent) && !('archive' in sent));
      assert.match(payload.answer,wording);
      assert.match(payload.answer,/Physische Wirkung ist nicht belegt/);
      assert.equal(view.selected_at,at);
      assert.equal(view.run_id,`lab-run-${tag}`);
      assert.equal(view.event_ref,`kit-${tag}-event`);
      assert.equal(view.scope.zone_id,zone);
      assert.equal(view.scope.area_id,'kueche');
      const traced = tag==='manual' || tag==='automatic';
      assert.equal(view.rule_revision,traced?revision:undefined);
      assert.equal(view.status,traced?'supported':'partial');
      assert.equal(view.synapse,traced?'trace_confirmed':'static');
      assert.deepEqual(view.evidence.map(row=>row.ref).sort(),expected);
      if (report) assert.deepEqual(view.claims[`light_reports_${report}`],[`kit-${tag}-report`]);
      else assert(!view.evidence.some(row=>row.kind==='device_report'));
      await runMarker(log).waitFor();
      assert.equal(await runMarker(log).getAttribute('data-bound-run-id'),view.run_id);
      assert.deepEqual(await refs(sourceLinks(log)),expected);
      const graph = page.locator('#brain-map');
      assert.equal(/\bhas-trace\b/.test(await graph.getAttribute('class')),traced);
      for (const row of view.evidence) await detail(log,row,true);
      if (!mobile && tag==='manual') await screenshot('01-desktop-styx-handvorrang',log);
      controls.push({tag,view,answer:payload.answer,expected});
      emit({step:'styx',viewport,at,question,status:view.status,run:view.run_id,physical:view.physical_effect,
        rule:view.rule_revision??null,synapse:view.synapse,answer:payload.answer,evidence:view.evidence});
    }
    await select.selectOption('kitchen-history');
    assert.equal(await picker.isVisible(),false);
    const history = (await turn(chatUrl,submit)).payload.evidence_view;
    assert.equal(history.kind,'history_30m');
    assert.equal(history.history.display_timezone,'Europe/Berlin');
    assert.equal(history.synapse,'static');
    assert(history.evidence.every(row=>!['trace','device_report'].includes(row.kind)));
    assert(!JSON.stringify(history).includes('kit-recorder-gap'), 'Gap stays out of the Recorder result');
    const timeline = log.getByRole('region',{name:'Ereignisse'});
    await timeline.waitFor();
    assert.equal((await snapshot()).reads.length,5,'No run reads on timeline load');
    const ambiguous = timeline.locator('li').filter({has:page.locator('[data-evidence-ref="kit-early-event"]')});
    assert.match(await ambiguous.innerText(), /Laufzuordnung nicht eindeutig/);
    assert.equal(await ambiguous.getByRole('button',{name:/Laufbeleg öffnen/}).count(),0);
    assert.equal(await timeline.getByRole('button',{name:/Laufbeleg öffnen/}).count(),5);
    assert.equal(await timeline.locator('li').filter({has:page.locator('[data-evidence-ref="kit-manual-return"]')})
      .getByRole('button',{name:/Laufbeleg öffnen/}).count(),0);
    async function deny(selection, status) {
      const resp=await context.request.post(chatUrl, {headers:{'X-PilotSuite-Chat':'1'}, data:{mode:'local',model:'',
        messages:[{role:'user',content:'Synthetische Negativkontrolle'}],scoped_evidence:selection}});
      assert.equal(resp.status(),200);
      const {evidence_view:v}=await resp.json();
      assert.equal(v.status,status);
      assert.deepEqual(v.evidence,[]);
      assert.equal(v.synapse,'static');
    }
    const gap = history.run_links['kit-recorder-event'].selection;
    const withEvent = patch => ({...gap,timeline_event:{...gap.timeline_event,...patch}});
    await deny(withEvent({ref:'kit-automatic-event'}),'stale_context');
    await deny(withEvent({run_id:'lab-run-foreign'}),'stale_context');
    await deny(withEvent({history_revision:'0'}),'stale_context');
    await deny({...withEvent({ref:'kit-early-event',run_id:'lab-run-early'}),selected_at:'2026-11-20T10:02:00Z'},
      'selection_required');
    assert.equal((await snapshot()).reads.length,5,'Rejected selectors must not read the source');
    for (const {tag,view,answer,expected} of controls) {
      const row=history.evidence.find(r=>r.ref===view.event_ref);
      const why=view.evidence.find(r=>r.ref===view.event_ref);
      const {text:timelineText,...timelineId}=row;
      const {text:whyText,...whyId}=why;
      assert.deepEqual(timelineId,whyId);
      const item=timeline.locator('li').filter({has:page.locator(`[data-evidence-ref="${row.ref}"]`)});
      const local=await item.locator('time').getAttribute('datetime');
      assert.equal(local,`2026-11-20T11:${view.selected_at.slice(14,19)}+01:00`);
      await detail(item,row,true);
      const button = item.getByRole('button',{name:/Laufbeleg (öffnen|schließen)/});
      await tabTo(button);
      assert(await button.evaluate(el=>{
        const {left,right,top,bottom}=el.getBoundingClientRect();
        const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
        return left>=0 && right<=innerWidth && el.contains(hit);
      }), 'Focused opener must be visible and not covered');
      const {sent,payload}=await turn(chatUrl,button,true);
      assert.deepEqual(sent.scoped_evidence, {view:view.view,revision:view.revision,selected_at:view.selected_at,
        timeline_event:{ref:view.event_ref,run_id:view.run_id,history_view:history.view,history_revision:history.revision}});
      assert.deepEqual(payload.evidence_view,view);
      assert.equal(payload.answer,answer);
      const proofPanel = page.locator(`[id="${await button.getAttribute('aria-controls')}"]`);
      await proofPanel.locator('p').filter({hasText:answer}).waitFor();
      assert.deepEqual(await refs(sourceLinks(proofPanel)),expected);
      assert.equal(await button.getAttribute('aria-expanded'),'true');
      assert.equal(await proofPanel.getByText('Historische Regelrevision: '+revision,{exact:true}).count(),view.rule_revision?1:0);
      await detail(proofPanel,view.evidence.find(r=>r.kind===(tag==='recorder'?'gap':tag==='foreign'?'state_change':'trace')),true);
      assert.equal(/\bhas-trace\b/.test(await page.locator('#brain-map').getAttribute('class')),false);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
      if (!mobile && tag==='automatic') await screenshot('02-desktop-zeitleiste',item);
      emit({step:'timeline',viewport,runFromMatchedEvent:view.run_id,local,event:timelineId,
        exactProjectionAndAnswer:true,refs:expected,tracePulse:false});
    }
    await use(page.getByRole('link',{name:'Zu den Habituszonen'}));
    await page.waitForURL(target=>target.origin===new URL(url).origin && target.pathname==='/prefix/');
    const card=page.locator('article.ps-zone-card').filter({has:page.getByRole('heading',{name:'Küche',exact:true})});
    await use(card.getByRole('button',{name:'Zone öffnen'}));
    await use(page.getByText('Bestandsinspektor (synthetisches Labor)',{exact:true}));
    await use(page.getByRole('button',{name:'Bestand & Zuordnungen laden'}));
    await use(page.getByRole('button',{name:'Synthetische Laufzeiten laden'}));
    const inspectorPicker=page.getByRole('combobox',{name:'Synthetische Laufzeit'});
    const inspectorSubmit=page.getByRole('button',{name:'Gewählten Lauf belegen'});
    const result=page.locator('#org-run-result');
    await inspectorPicker.waitFor();
    assert.equal(await inspectorPicker.inputValue(),'');
    assert.equal(await inspectorPicker.locator('option[value="2026-11-20T10:02:00Z"]').count(),0);
    assert.equal(await inspectorSubmit.isDisabled(),true);
    assert.equal((await snapshot()).reads.length,13);
    for (const {tag,view,answer,expected} of controls) {
      await inspectorPicker.selectOption(view.selected_at);
      await tabTo(inspectorSubmit);
      const {sent,payload}=await turn(inspectorUrl,inspectorSubmit,true);
      assert.deepEqual(sent,{automation_id:'automation.lab_vacancy_light',
        selection:{view:'kitchen-off-request',revision:'1',selected_at:view.selected_at}});
      assert.deepEqual(payload.evidence_view,view);
      // Styx also verbalizes the passive-comparison card; the inspector renders it separately.
      assert.equal(answer, payload.answer + ' Quelle nicht prüfbar: Die Vergleichsbasis fehlt. Eine Abweichung ist damit nicht belegt.');
      await runMarker(result).waitFor();
      assert.equal(await runMarker(result).getAttribute('data-bound-run-id'),view.run_id);
      assert.deepEqual(await refs(sourceLinks(result)),expected);
      assert.match(await result.innerText(),['recorder','foreign'].includes(tag)?/Ursache bleibt offen/:/Historische Regelrevision: fixture-vacancy-r2/);
      for (const row of view.evidence) {
        const source = result.locator(`li[data-evidence-ref="${row.ref}"]`);
        assert.equal(await source.textContent(),`${row.ref} · ${row.timestamp} (UTC) · ${row.text}`);
      }
      if (mobile && tag==='automatic') await screenshot('03-mobil-inspektor-auto-aus',result);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),viewport.width);
      emit({step:'inspector',viewport,run:view.run_id,at:view.selected_at,refs:expected,http:200,
        exactProjectionAndCoreAnswer:true,rendered:await result.innerText()});
    }
    const after=await snapshot();
    const runReads=controls.map(({view})=>['kitchen-off-request',view.run_id]);
    const historyRead=['kitchen-history',null];
    assert.deepEqual(after.reads,[...runReads,historyRead,...runReads.flatMap(run => [historyRead,run]),...runReads]);
    assert.deepEqual(after.model_calls,[['GET','/api/tags']]);
    assert.equal(after.database,before.database);
    assert.equal(after.live_rule_calls,0);
    assert.equal(after.actuator_calls,0);
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
    assert(responses.every(row=>row[2]<400));
    emit({step:'verified',viewport,browser:browser.version(),errors,blocked,failures,responses,
      reads:after.reads,modelCalls:after.model_calls,unchangedDatabase:true,liveRuleCalls:0,actuatorCalls:0});
  } finally {
    await context?.close();
    child.stdin.end();
    lines.close();
    const timer=setTimeout(()=>child.kill(),3000);
    try { assert.deepEqual(await exit,[0,null]); } finally {clearTimeout(timer);}
  }
}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.PILOTSUITE_CHROMIUM});
  try {
    for (const viewport of [{width:1280,height:960},{width:320,height:850}]) await proof(browser,viewport);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
