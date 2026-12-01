// Run from the canonical checkout: node scripts/test_product_runs_integrated_browser.cjs
// Optional PYTHON, PILOTSUITE_PLAYWRIGHT and PILOTSUITE_CHROMIUM paths.
// Local substitute Ingress only; this does not exercise native HA authentication.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {once} = require('node:events');
const {readFile, stat} = require('node:fs/promises');
const {connect} = require('node:net');
const path = require('node:path');
const {createInterface} = require('node:readline');
const {chromium, devices} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');

const ROOT = path.resolve(__dirname, '..');
const observed_at = '2026-11-29T08:13:00Z';
const automation_id = 'automation.integrated_test';
const source = 'reviewed-fixture';
const runs = [
  {run_id: 'run-e2e-a', source, revision: '001', automation_id, observed_at},
  {run_id: 'run-e2e-b', source, revision: '1', automation_id, observed_at},
];
const refs = ['integrated-ref-a', 'integrated-ref-b'];
const surfaces = [
  {page: 'styx', load: '#load', picker: '#run', submit: '#explain', result: '#result', status: '#result', styx: true},
  {page: 'laufinspektor', load: '#load-runs', picker: '#run-choice', submit: '#read-run',
    result: '#run-evidence', status: '#run-status'},
];

function refused(host, port) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, host);
    socket.setTimeout(1500, () => socket.destroy(new Error(`teardown probe timed out: ${host}:${port}`)));
    socket.once('error', error => error.code === 'ECONNREFUSED' ? resolve() : reject(error));
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error(`listener survived teardown: ${host}:${port}`));
    });
  });
}

async function main() {
  const child = spawn(process.env.PYTHON || 'python3', [path.join(__dirname, 'product_runs_integrated_fixture.py')], {
    cwd: ROOT,
    env: {PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
      PYTHONPATH: path.join(ROOT, 'pilotsuite'), PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1'},
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const closed = once(child, 'close');
  closed.catch(() => {}); // reported by the bounded read/teardown below
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  child.stdin.on('error', () => {}); // a dying child is diagnosed by read/close
  async function read() {
    const timeout = setTimeout(() => child.kill('SIGKILL'), 12000);
    try {
      const line = await lines.next();
      assert.equal(line.done, false, 'fixture closed before readback');
      return JSON.parse(line.value);
    } finally { clearTimeout(timeout); }
  }
  function command(name) {
    child.stdin.write(JSON.stringify(name) + '\n');
    return read();
  }

  let boot, browser, failure, receiptA, receiptB, summary;
  try {
    boot = await read();
    const {base, zone} = boot;
    let {revision} = boot;
    const fileDigest = createHash('sha256').update(await readFile(boot.source)).digest('hex');
    const api = new URL(`api/v1/zones/${zone}/product-runs`, base).href;
    const detail = api + '/resolve';
    const localPath = url => new URL(url).pathname.slice(new URL(base).pathname.length - 1) + new URL(url).search;
    const apiPath = localPath(api);
    const detailPath = localPath(detail);
    const expected = [];
    const traffic = [], rejected = [], pageErrors = [];
    browser = await chromium.launch({executablePath: process.env.PILOTSUITE_CHROMIUM});
    const context = await browser.newContext({...devices['iPhone 13'], defaultBrowserType: 'chromium', serviceWorkers: 'block'});
    await context.route('**/*', route => {
      const req = route.request();
      const url = req.url();
      const method = req.method();
      if (url.startsWith(base) && (method === 'GET' || (method === 'POST' && url === detail))) {
        traffic.push([method, localPath(url)]);
        return route.continue();
      }
      rejected.push([method, url]);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', err => pageErrors.push(err.message));
    assert.equal((await command('snapshot')).source_opens, 0, 'startup must not read the run catalog');
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const wireTraffic = () => traffic.filter(([, wirePath]) => wirePath.startsWith(apiPath) || /^\/api\//.test(wirePath));
    const noExtraWire = () => assert.deepEqual(wireTraffic(), expected.map(({method, wirePath}) => [method, wirePath]));
    function expectWire(method, code, payload = null, peer = '127.0.0.1') {
      const wirePath = method === 'POST' ? detailPath : `${apiPath}?zone_revision=${revision}`;
      expected.push({method, wirePath, code, payload, peer});
      return page.waitForResponse(r => r.url() === (method === 'POST' ? detail : `${api}?zone_revision=${revision}`) &&
        r.request().method() === method).then(async response => {
        assert.equal(response.status(), code, `${method} ${wirePath} (canonical W4 wire required)`);
        if (code !== 403) assert.match((await response.allHeaders())['cache-control'] || '', /\bno-store\b/i);
        if (code === 403) return null;
        if (code !== 200) {
          // Chromium can leave error-resource response bodies pending in the
          // interception API. Read the exact proxy payload and assert DOM separately.
          const entry = (await command('snapshot')).forwarded.filter(row =>
            row.method === method && row.path === wirePath && row.status === code).at(-1);
          assert(entry?.delivered, `missing transmitted JSON for ${method} ${wirePath}`);
          return entry.delivered;
        }
        return response.json();
      });
    }

    for (const surface of surfaces) {
      const load = page.locator(surface.load), picker = page.locator(surface.picker), submit = page.locator(surface.submit);
      const result = page.locator(surface.result), status = page.locator(surface.status);
      const url = new URL(surface.page, base);
      url.search = new URLSearchParams({zone_id: zone, zone_revision: revision, automation_id});
      async function open() {
        url.searchParams.set('zone_revision', String(revision));
        const document = await page.goto(url.href);
        assert.equal(document.status(), 200, `canonical /${surface.page} page must be mounted`);
        await load.waitFor();
        assert.equal(await picker.isHidden(), true);
        await settle();
        noExtraWire();
        assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [390, 390]);
      }
      async function activate(control, response) {
        return (await Promise.all([response, control.press('Enter')]))[0];
      }
      async function catalog(code = 200, peer) {
        const body = await activate(load, expectWire('GET', code, null, peer));
        if (code === 200) {
          assert.deepEqual(Object.keys(body).sort(), ['message', 'runs', 'source_status']);
          assert.equal(body.source_status, 'verified');
          assert.equal(body.message, null);
          assert.equal(body.runs.length, runs.length);
          assert.deepEqual([...body.runs].sort((a, b) => a.run_id.localeCompare(b.run_id)), runs);
          await picker.waitFor();
          assert.equal(await picker.inputValue(), '');
          assert(await submit.isDisabled());
          assert.equal(await picker.locator('option').count(), 3);
        }
        await settle();
        noExtraWire();
        return body;
      }
      async function select(index, keyboard = true, checkTraffic = true) {
        const option = picker.getByRole('option', {name: new RegExp(runs[index].run_id)});
        assert.equal(await option.count(), 1);
        const value = await option.getAttribute('value');
        if (keyboard) {
          await picker.focus();
          await picker.press('Home');
          const slot = await option.evaluate(el => el.index);
          for (let i = 0; i < slot; i++) await picker.press('ArrowDown');
        } else {
          await picker.selectOption(value);
        }
        assert.equal(await picker.inputValue(), value);
        assertNoRefs(await result.textContent());
        if (checkTraffic) noExtraWire();
      }
      function responseFor(index, code, peer) {
        const {run_id, source, revision: runRevision} = runs[index];
        return expectWire('POST', code, {zone_revision: revision, automation_id,
          selection: {run_id, source, revision: runRevision}}, peer);
      }
      const resolve = (index, code = 200, peer) => activate(submit, responseFor(index, code, peer));
      function checkReceipt(body, index) {
        assert.deepEqual(Object.keys(body).sort(), ['answer', 'evidence_view']);
        const {answer, evidence_view: view} = body;
        assert(typeof answer === 'string' && answer.trim());
        assert.deepEqual(view, {status: 'verified', reason: null, run: runs[index],
          provenance: {source, revision: runs[index].revision, sha256: fileDigest},
          evidence: [{ref: refs[index], observed_at, text: view.evidence?.[0]?.text}]});
        assert(typeof view.evidence[0].text === 'string' && view.evidence[0].text.trim());
      }
      function assertNoRefs(text) {
        for (const ref of refs) assert(!text.includes(ref), `${surface.page}: leaked ${ref}`);
      }
      async function gap(clearChoices) {
        await status.filter({hasText: 'Beleglücke'}).waitFor();
        assertNoRefs(await result.textContent());
        assert(!(await result.textContent()).includes(fileDigest));
        if (!surface.styx) {
          assert(await result.isHidden());
          assert.equal(await result.textContent(), '');
        }
        if (clearChoices) assert(await picker.isHidden());
        noExtraWire();
      }
      function checkGapBody(body, reason) {
        assert.deepEqual(Object.keys(body).sort(), ['answer', 'evidence_view']);
        assert.equal(typeof body.answer, 'string');
        assert.deepEqual(body.evidence_view, {status: 'gap', reason, run: null, provenance: null, evidence: []});
      }
      async function positive(index) {
        const body = await resolve(index);
        checkReceipt(body, index);
        await result.getByText(refs[index], {exact: false}).first().waitFor();
        const text = await result.innerText();
        for (const needle of [runs[index].run_id, fileDigest, body.evidence_view.evidence[0].text,
          ...(surface.styx ? [body.answer] : [])]) assert(text.includes(needle), `${surface.page}: missing ${needle}`);
        assert.match(text, new RegExp(`(?:Quellrevision|Quellenrevision)[:\\s]+${runs[index].revision}\\b`));
        assert(!text.includes(refs[1 - index]));
        assert(!text.includes(runs[1 - index].run_id));
        assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]), [390, 390]);
        noExtraWire();
        return body;
      }

      await open();
      await catalog();
      await select(0);
      const a = await positive(0);
      await select(1);
      const b = await positive(1);
      if (receiptA) assert.deepEqual([a, b], [receiptA, receiptB], 'different canonical receipts across surfaces');
      else [receiptA, receiptB] = [a, b];

      // Real valid upstream 200, with only the delivered provenance tampered.
      await command('tamper');
      const changed = await resolve(1);
      const tamper = (await command('snapshot')).forwarded.filter(row => row.original).at(-1);
      assert.deepEqual(tamper.original, b);
      const expectedTamper = structuredClone(b);
      expectedTamper.evidence_view.provenance.revision = '99';
      assert.deepEqual(changed, expectedTamper);
      await gap(false);
      assert.deepEqual(await positive(1), b);

      // Hold the real original 200 through a selection generation change B -> A -> B.
      await command('hold');
      const pending = resolve(1);
      pending.catch(() => {});
      try {
        for (let i = 0; !(await command('snapshot')).held; i++) {
          assert(i < 100, 'genuine upstream response never reached the proxy hold');
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        await select(0, false);
        await select(1, false);
      } finally { await command('release'); }
      assert.deepEqual(await pending, b);
      await settle();
      assertNoRefs(await result.textContent());
      assert.deepEqual(await positive(1), b);

      await select(0);
      assert.deepEqual(await positive(0), a);

      // The still-open document must clear its real receipt and catalog on loss.
      await command('lose-source');
      checkGapBody(await resolve(0, 503), 'source_unavailable');
      await gap(true);
      if (surface.styx) {
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'load');
        assert(await load.evaluate(element => element.matches(':focus-visible')));
      }
      const absent = await catalog(503);
      assert.deepEqual(Object.keys(absent).sort(), ['message', 'runs', 'source_status']);
      assert.equal(absent.source_status, 'unavailable');
      assert.deepEqual(absent.runs, []);
      await gap(true);
      await command('restore-source');
      await settle();
      noExtraWire();
      if (surface.styx) {
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'load');
        await Promise.all([expectWire('GET', 200), page.keyboard.press('Enter')]);
        await picker.waitFor();
        assert.equal(await picker.inputValue(), '');
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'run');
        assert(await submit.isDisabled());
      } else {
        await catalog();
      }
      await select(0);
      assert.deepEqual(await positive(0), a);

      // Same browser origin, different actual TCP peer; not a proxy 403.
      const before = await command('deny-peer');
      await resolve(0, 403, '::1');
      await gap(true);
      await catalog(403, '::1');
      await gap(true);
      const after = await command('allow-peer');
      assert(before.source_opens > 0, 'positive control must exercise the actual file reader');
      assert.equal(after.source_opens, before.source_opens, 'denied peer reached the source');
      if (surface === surfaces.at(-1)) {
        await catalog();
        await select(0);
        const next = await command('advance-zone');
        assert(next.revision > revision);
        checkGapBody(await resolve(0, 409), 'selection_stale');
        await gap(true);
        revision = next.revision;
        await open();
        const newProjection = await activate(load, expectWire('GET', 200));
        assert.deepEqual(newProjection, {source_status:'verified', runs:[], message:null});
        await gap(true);
      }
    }
    await settle();
    noExtraWire();
    const end = await command('snapshot');
    const isWire = ([, route]) => route.startsWith('/api/');
    assert.deepEqual(end.ingress.filter(isWire), expected.map(e => [e.method, e.wirePath, e.code, e.peer]));
    assert.deepEqual(end.forwarded.filter(e => isWire([e.method, e.path])).map(e =>
      [e.method, e.path, e.status, e.body, ...(e.method === 'POST' ? [e.fetch_site, e.read] : [])]),
    expected.map(e => [e.method, e.wirePath, e.code, e.payload, ...(e.method === 'POST' ? ['same-origin', '1'] : [])]));
    assert.deepEqual(end.ingress.filter(([method]) => method !== 'GET'),
      expected.filter(e => e.method === 'POST').map(e => [e.method, e.wirePath, e.code, e.peer]));
    assert.deepEqual(rejected, [], 'unexpected browser network request');
    assert.deepEqual(end.blocked_network, [], 'app attempted non-fixture egress');
    assert.deepEqual(pageErrors, []);
    summary = {iphoneWidth: 390, surfaces: surfaces.map(s => s.page), catalogReads: expected.filter(e => e.method === 'GET').length,
      resolverReads: expected.filter(e => e.method === 'POST').length, writeRequests: 0, externalRequests: 0};
  } catch (error) {
    failure = error;
  } finally {
    child.stdin.end();
    const timeout = setTimeout(() => child.kill('SIGKILL'), 10000);
    try {
      await browser?.close();
      assert.deepEqual(await closed, [0, null], 'fixture did not stop cleanly');
      if (boot) {
        await assert.rejects(stat(boot.root), {code: 'ENOENT'});
        await Promise.all(boot.ports.map((port, i) => refused(i === 2 ? '::1' : '127.0.0.1', port)));
      }
    } catch (cleanup) {
      failure = failure ? new AggregateError([failure, cleanup], 'journey and teardown failed') : cleanup;
    } finally { clearTimeout(timeout); }
  }
  if (failure) throw failure;
  console.log(JSON.stringify({...summary, teardown: true}));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
