// End-to-end smoke test: loads the extension in Chromium and exercises the whiteboard and page overlay.
import { chromium } from 'playwright';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const EXT = resolve('extension');
mkdirSync('dist', { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'mpwb-'));
const errors = [];
let passed = 0;
const step = async (name, fn) => { await fn(); passed++; console.log(`  ✓ ${name}`); };

const ctx = await chromium.launchPersistentContext(profile, {
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  viewport: { width: 1400, height: 850 },
  acceptDownloads: true,
});

try {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = sw.url().split('/')[2];
  console.log(`Extension loaded (${id})`);

  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errors.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await pg.goto(`chrome-extension://${id}/board.html`);
  await pg.waitForFunction(() => window.__classboard && window.__classboard.S.pages.length > 0);

  const drag = async (page, pts) => {
    await page.mouse.move(...pts[0]); await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...p, { steps: 6 });
    await page.mouse.up();
  };
  const count = () => pg.evaluate(() => window.__classboard.S.pages[window.__classboard.S.cur].objects.length);

  await step('pen draws a stroke', async () => {
    await drag(pg, [[300, 300], [400, 250], [500, 330], [600, 260]]);
    assert.equal(await count(), 1);
  });
  await step('shapes: arrow, rectangle, ellipse', async () => {
    await pg.keyboard.press('a'); await drag(pg, [[300, 450], [550, 400]]);
    await pg.keyboard.press('r'); await drag(pg, [[650, 200], [850, 350]]);
    await pg.keyboard.press('o'); await drag(pg, [[900, 400], [1100, 550]]);
    assert.equal(await count(), 4);
  });
  await step('text tool', async () => {
    await pg.keyboard.press('t'); await pg.mouse.click(700, 600);
    await pg.keyboard.type('Hello class'); await pg.mouse.click(200, 760);
    const last = await pg.evaluate(() => window.__classboard.S.pages[0].objects.at(-1));
    assert.equal(last.type, 'text'); assert.equal(last.text, 'Hello class');
  });
  await step('eraser removes, undo restores', async () => {
    await pg.keyboard.press('e'); await drag(pg, [[440, 240], [460, 320]]);
    assert.equal(await count(), 4);
    await pg.keyboard.press('Control+z');
    assert.equal(await count(), 5);
  });
  await step('new page + chalkboard background', async () => {
    await pg.keyboard.press('n');
    await pg.selectOption('#bgSelect', 'chalk');
    await pg.keyboard.press('p'); await drag(pg, [[300, 300], [500, 500]]);
    const s = await pg.evaluate(() => ({ n: window.__classboard.S.pages.length, bg: window.__classboard.S.pages[1].bg }));
    assert.deepEqual(s, { n: 2, bg: 'chalk' });
  });
  await step('PDF export has one page per board page', async () => {
    const dl = pg.waitForEvent('download');
    await pg.click('#menuBtn'); await pg.click('[data-act=pdf]');
    const file = await (await dl).path();
    const { readFileSync } = await import('node:fs');
    const pdf = readFileSync(file, 'latin1');
    assert.ok(pdf.startsWith('%PDF-1.4'));
    assert.equal((pdf.match(/\/Type \/Page /g) || []).length, 2);
  });
  await step('board is saved and restored after reload', async () => {
    await pg.waitForTimeout(900);
    await pg.reload();
    await pg.waitForFunction(() => window.__classboard && window.__classboard.S.pages.length === 2);
    const n = await pg.evaluate(() => window.__classboard.S.pages.map((p) => p.objects.length));
    assert.deepEqual(n, [5, 1]);
  });
  await step('overlay draws on a web page', async () => {
    const p2 = await ctx.newPage();
    p2.on('pageerror', (e) => errors.push('overlay: ' + e.message));
    await p2.setContent('<h1>Lesson</h1>' + '<p>Lorem ipsum dolor sit amet.</p>'.repeat(60));
    await p2.addScriptTag({ path: join(EXT, 'overlay.js') });
    await drag(p2, [[200, 200], [400, 260], [600, 200]]);
    const ok = await p2.evaluate(() => !!window.__classboardOverlay);
    assert.ok(ok);
  });
  await pg.screenshot({ path: 'dist/screenshot.png' }).catch(() => {});

  assert.deepEqual(errors, [], 'page errors: ' + errors.join(' | '));
  console.log(`\nAll ${passed} smoke tests passed.`);
} catch (e) {
  console.error(`\n✗ Smoke test failed after ${passed} passing step(s):\n`, e.message);
  if (errors.length) console.error('Page errors:', errors);
  process.exitCode = 1;
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
