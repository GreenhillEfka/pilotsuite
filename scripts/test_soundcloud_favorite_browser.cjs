const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const {chromium, expect} = require('playwright/test');

const cases = [
  ['central', 'Fokus & Ruhe · Zentralwahl'],
  ['stale', 'Unbekannt · Raumwahl verweist auf einen veralteten Favoriten. Kein Fallback belegt.'],
  ['catalog-unknown', 'Unbekannt · aktueller Sonos-Katalog nicht belegt.'],
  ['source-unknown', 'Unbekannt · Raumwahl nicht belegt.'],
  ['branch-unknown', 'Unbekannt · Favoritenzweig nicht belegt.'],
  ['active', 'Kein Favorit · vorhandene Sonos-Quelle hat Vorrang.'],
  ['guarded', 'Kein Favorit · Schutzbedingung verhindert den Start.'],
];

async function run(browser, fixture, effective) {
  const child = spawn(process.env.PYTHON || 'python3.14', ['scripts/serve_incident_demo.py', '--role', 'operator', '--soundcloud', '--operator-preview', '--favorite-case', fixture, '--prefix', '/local/favorite', '--request-ledger'], {stdio:['ignore','pipe','inherit']});
  const done = once(child,'close');
  const lines = createInterface({input:child.stdout});
  let ledger, page;
  try {
    lines.on('line', line => {if (line.startsWith('{')) ledger = JSON.parse(line);});
    const [url] = await Promise.race([once(lines,'line'), done.then(() => {throw Error('Local lab did not start');})]);
    for (const width of (['central','stale'].includes(fixture) ? [390,1280] : [390])) {
      const errors = [], requests = [];
      page = await browser.newPage({viewport:{width,height:820}});
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => requests.push([r.method(),r.url()]));
      await page.goto(url);
      const link = page.getByRole('link',{name:'SoundCloud-Ereignisdetails öffnen'});
      await link.focus();
      await page.keyboard.press('Enter');
      const section = page.getByRole('region',{name:'Welcher Favorit gilt hier?'});
      await expect(section).toBeVisible();
      await expect(section).toContainText('Arbeitsbereich');
      await expect(section).toContainText('Synthetische Favoritendaten');
      assert.deepEqual(await section.locator('dt').allTextContents(), ['Raumwahl','Gespeicherter Raumwert','Zentralstandard','Wirksame Auswahl']);
      await expect(section.locator('dd').last()).toHaveText(effective);
      await expect(section.locator('a,button,input,select,form')).toHaveCount(0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (['central','stale'].includes(fixture)) {
        await expect(section.locator('dd').nth(2)).toContainText('Zentralwahl: Fokus & Ruhe');
        if (fixture === 'stale') {
          await expect(section.locator('dd').first()).toHaveText('Veralteter Favorit');
          await expect(section.locator('dd').nth(1)).toHaveText('Lesemusik');
        }
        if (width === 390 && process.env.SCREENSHOT_DIR) {
          await section.screenshot({path:`${process.env.SCREENSHOT_DIR}/W38-Favorit-${fixture}.png`});
        }
        await page.getByRole('link',{name:'In Styx erklären'}).click();
        await expect(page.getByRole('region',{name:'Welcher Favorit gilt hier?'})).toHaveCount(0);
        await page.goBack();
        await expect(section.locator('dd').last()).toHaveText(effective);
      }
      assert.deepEqual(errors,[]);
      assert(requests.every(([m,u]) => m === 'GET' && new URL(u).origin === new URL(url).origin));
      await page.close();
      page = undefined;
      console.log(`${fixture} ${width}px: ${requests.length} Browser-GET; ${effective}`);
    }
  } finally {
    if (page) await page.close();
    child.kill('SIGINT');
    const [code] = await done;
    assert.equal(code,0);
  }
  assert(ledger.requests.every(([m,,status]) => m === 'GET' && status < 400));
  assert.equal(ledger.outbound_connect_attempts,0);
  assert(ledger.catalog_unchanged);
  return ledger.requests.length;
}

(async () => {
  const browser = await chromium.launch();
  let reads = 0;
  try { for (const [fixture,effective] of cases) reads += await run(browser,fixture,effective); }
  finally {await browser.close();}
  console.log(`${reads} Server-GET, keine Schreibanforderungen, keine ausgehenden Verbindungen, Kataloge unverändert.`);
})().catch(err => {console.error(err); process.exitCode = 1;});