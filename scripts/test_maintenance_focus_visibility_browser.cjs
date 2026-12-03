// Real keyboard navigation in the existing disposable maintenance fixture.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const path = require('node:path');
const {chromium} = require(process.env.PILOTSUITE_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');
const ingress = '/api/hassio_ingress/disposable-maintenance';
const dimensions = [[320, 568], [390, 720], [390, 844], [1280, 800]];
const probes = new Map([
  [320, 'A:Bestand & Ordnung'],
  [390, 'A:Umfang und Abschluss in HA prüfen'],
]);
const paths = ['/maintenance', '/assets/styles.css', '/assets/workspace.css',
  '/assets/maintenance.css', '/assets/workspace-model.js', '/assets/appearance.js',
  '/assets/maintenance.js', '/api/v1/maintenance', '/api/v1/zones'];

async function run(browser, origin, prefix, width, height) {
  const page = await browser.newPage({viewport: {width, height}, serviceWorkers: 'block'});
  const requests = [], rejected = [], errors = [];
  page.on('request', request => requests.push([request.method(), new URL(request.url()).pathname]));
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.origin !== origin || !target.pathname.startsWith(prefix + '/') ||
        !['GET', 'HEAD'].includes(request.method())) {
      rejected.push([request.method(), request.url()]);
      return route.abort();
    }
    if (!prefix) return route.continue();
    target.pathname = target.pathname.slice(prefix.length);
    return route.continue({url: target.href});
  });
  try {
    assert.equal((await page.goto(origin + prefix + '/maintenance')).status(), 200);
    await page.waitForFunction(() => !document.querySelector('#savepoint-create').disabled);
    const steps = [];
    async function tab(key) {
      await page.keyboard.press(key);
      const state = await page.evaluate(() => {
        const el = document.activeElement;
        const dock = document.querySelector('.ps-maintenance .ps-sidebar');
        const rect = ({left, top, right, bottom}) => ({left, top, right, bottom});
        const intersect = (a, b) => ({left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
          right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom)});
        const nonEmpty = r => r.left < r.right && r.top < r.bottom;
        const hit = r => nonEmpty(r) ? document.elementFromPoint(
          (r.left + r.right) / 2, (r.top + r.bottom) / 2) : null;
        const target = rect(el.getBoundingClientRect()), nav = rect(dock.getBoundingClientRect());
        const viewport = {left: 0, top: 0, right: innerWidth, bottom: innerHeight};
        const content = !!el.closest('main, .topbar');
        const boxes = Array.from(el.getClientRects(), rect).filter(nonEmpty).map(box => {
          const intersection = intersect(box, nav);
          const point = hit(content ? box : intersect(box, viewport));
          return {...box, hitTarget: el.contains(point), hitNav: dock.contains(point),
            overlap: nonEmpty(intersection), overlapHitNav: dock.contains(hit(intersection))};
        });
        return {
          name: el.id || `${el.tagName}:${el.textContent.trim().slice(0, 60)}`,
          content, inDock: dock.contains(el),
          focusVisible: document.hasFocus() && el.matches(':focus-visible'),
          viewport, target, nav, boxes,
          dockPosition: getComputedStyle(dock).position,
        };
      });
      steps.push({key, ...state});
      if (process.env.PILOTSUITE_SCREENSHOTS && key === 'Tab' && state.content &&
          state.name === probes.get(width) && (height === 568 || height === 720)) {
        await page.screenshot({path: path.join(process.env.PILOTSUITE_SCREENSHOTS,
          `focus-${prefix ? 'ingress' : 'direct'}-${width}x${height}.png`)});
      }
      return state;
    }
    let last;
    for (let i = 0; i < 40; i++) {
      last = await tab('Tab');
      if (last.name.startsWith('SUMMARY:Was bedeutet')) break;
    }
    assert.match(last.name, /^SUMMARY:Was bedeutet/);
    const reverse = steps.slice(0, -1).reverse();
    for (const step of reverse) {
      assert.equal((await tab('Shift+Tab')).name, step.name, 'Same focus order in reverse');
    }
    if (probes.has(width)) {
      for (const key of ['Tab', 'Shift+Tab']) {
        assert.ok(steps.some(step => step.key === key && step.content && step.name === probes.get(width)),
          `${key} reaches the regression target at ${width}px`);
      }
    }
    // The dock is not just visible: activate its Updates link in the same document.
    await tab('Tab');
    const updates = await tab('Tab');
    assert.equal(updates.name, 'A:Updates');
    assert.ok(updates.inDock && updates.focusVisible && updates.boxes.some(box => box.hitTarget));
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).hash, '#maintenance-updates');
    assert.deepEqual(errors, []);
    assert.deepEqual(rejected, []);
    assert.deepEqual(requests.map(([method, pathname]) => `${method} ${pathname}`).sort(),
      paths.map(pathname => `GET ${prefix}${pathname}`).sort(), 'No Create/Restore or extra requests');
    return {prefix, width, height, requests, steps};
  } finally {
    await page.close();
  }
}

(async () => {
  const fixture = spawn(process.env.PYTHON || 'python', ['scripts/maintenance_browser_fixture.py'], {
    cwd: root, env: {...process.env, PYTHONPATH: path.join(root, 'pilotsuite')},
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(fixture, 'exit');
  const lines = createInterface({input: fixture.stdout});
  let browser, timeout;
  try {
    const [line] = await Promise.race([
      once(lines, 'line'),
      exited.then(([code, signal]) => { throw new Error(`Fixture exited before startup: ${code ?? signal}`); }),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Fixture startup timeout')), 15000);
      }),
    ]);
    clearTimeout(timeout);
    const url = new URL(JSON.parse(line).url);
    assert.equal(url.hostname, '127.0.0.1');
    browser = await chromium.launch({headless: true,
      ...(process.env.PILOTSUITE_CHROMIUM ? {executablePath: process.env.PILOTSUITE_CHROMIUM} : {})});
    const report = {chromium: browser.version(), cases: []};
    for (const prefix of ['', ingress]) {
      for (const [width, height] of dimensions) {
        report.cases.push(await run(browser, url.origin, prefix, width, height));
      }
    }
    console.log(JSON.stringify(report, null, 2));
    const problems = [];
    for (const {prefix, width, height, steps} of report.cases) {
      for (const {key, name, content, focusVisible, boxes, viewport, nav, dockPosition} of steps) {
        assert.equal(dockPosition, 'fixed');
        if (width <= 800) assert.equal(nav.bottom, viewport.bottom);
        if (!content) continue;
        if (!focusVisible || !boxes.length || boxes.some(box => !box.hitTarget || box.overlap ||
          box.top < 0 || box.left < 0 || box.right > viewport.right ||
          box.bottom > (width <= 800 ? nav.top : viewport.bottom))) {
          problems.push(`${prefix || 'direct'} ${width}×${height} ${key}: ${name}`);
        }
      }
    }
    assert.ok(!problems.length,
      `Keyboard focus must be visible and not covered by maintenance navigation:\n${problems.join('\n')}`);
  } finally {
    clearTimeout(timeout);
    fixture.stdin.end();
    const kill = setTimeout(() => fixture.kill('SIGKILL'), 5000);
    try {
      await browser?.close();
      await exited;
    } finally {
      clearTimeout(kill);
      lines.close();
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
