/**
 * Opens a real page of the site on the real graphics card, takes screenshots
 * at several scroll positions and reports errors, overflow, loading and speed.
 *
 *   node scripts/3d-lab/page.mjs <path> --out <dir> [options]
 *   node scripts/3d-lab/page.mjs /koncepty/automotive/ --out shots --scroll 0,900,1800
 *
 *   --size 1440x900           viewport
 *   --mobile                  390x844 phone emulation (touch, 2x)
 *   --scroll 0,800            scroll positions in px, or "0%,50%,100%"
 *   --quality high|medium|low|off     force the 3D tier (?stage=)
 *   --click 'selector'        click before the shots; repeatable, in order
 *   --hover 'selector'        hover before the shots
 *   --drag x1,y1,x2,y2        drag with the mouse before the shots (viewport px)
 *   --eval 'js'               run JavaScript in the page before the shots and print its result
 *   --wait 1500               ms to wait before every shot
 *   --full                    one full-page screenshot as well
 *   --igpu                    integrated graphics
 *   --fps                     measure frames per second for 3 s at the first scroll position
 *   --name foo  --port 4330   file prefix, server port
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { browserSlot } from './queue.mjs';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries([
    ...['out', 'size', 'scroll', 'quality', 'hover', 'wait', 'name', 'port', 'drag', 'eval'].map((k) => [k, { type: 'string' }]),
    ['click', { type: 'string', multiple: true }],
    ...['mobile', 'full', 'igpu', 'fps', 'reduced'].map((k) => [k, { type: 'boolean' }]),
  ]),
});
// Git Bash turns a leading slash into its own install folder; undo that. "koncepty/automotive/" works too.
const url = `/${(positionals[0] ?? '').replace(/^[a-z]:\/program files\/git\//i, '').replace(/^\/+/, '')}`;
const out = path.resolve(o.out ?? '.');
fs.mkdirSync(out, { recursive: true });
const [width, height] = (o.size ?? (o.mobile ? '390x844' : '1440x900')).split('x').map(Number);
const name = o.name ?? `${url.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}${o.mobile ? '-m' : ''}`;
const executablePath = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((c) => c && fs.existsSync(c));

await browserSlot();
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', ...(o.igpu ? ['--force_low_power_gpu'] : [])],
});
const watchdog = setTimeout(() => {
  console.error('TIMEOUT after 90 s');
  browser.close().finally(() => process.exit(2));
}, 90_000);

try {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: o.mobile ? 2 : 1,
    isMobile: Boolean(o.mobile),
    hasTouch: Boolean(o.mobile),
    reducedMotion: o.reduced ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();
  // Edits elsewhere must not reload the page in the middle of a test.
  await page.routeWebSocket(/.*/, () => {});
  const problems = [];
  const bytes = {};
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.text().includes('warning X4122')) return; // rounding note from the Windows shader compiler, harmless
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text().slice(0, 400)}`);
  });
  page.on('response', async (r) => {
    try {
      const size = Number(r.headers()['content-length'] ?? 0) || (await r.body()).length;
      const type = r.request().resourceType();
      bytes[type] = (bytes[type] ?? 0) + size;
    } catch {
      /* redirects have no body */
    }
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('kern:intro', '1');
    window.__lcp = 0;
    window.__cls = 0;
    window.__long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (window.__cls += e.value))).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true });
  });
  const target = new URL(url, `http://localhost:${o.port ?? 4330}`);
  if (o.quality) target.searchParams.set('stage', o.quality);
  const started = Date.now();
  await page.goto(target.href, { waitUntil: 'load', timeout: 45_000 });
  const loadMs = Date.now() - started;
  const stages = await page.locator('[data-stage]:not([data-scene])').count();
  let liveMs = null;
  if (stages && o.quality !== 'off') {
    await page.waitForSelector('.stage.is-live', { timeout: 20_000 }).then(
      () => (liveMs = Date.now() - started),
      () => problems.push('no .stage.is-live within 20 s'),
    );
  }
  for (const selector of o.click ?? []) {
    await page.locator(selector).first().click({ timeout: 5000 });
    await page.waitForTimeout(500);
  }
  if (o.hover) await page.locator(o.hover).first().hover({ timeout: 5000 });
  if (o.drag) {
    const [x1, y1, x2, y2] = o.drag.split(',').map(Number);
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 20 });
    await page.mouse.up();
  }
  if (o.eval) console.log('eval', JSON.stringify(await page.evaluate(o.eval)));

  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const positions = (o.scroll ?? '0').split(',').map((v) => (v.endsWith('%') ? Math.round(((total - height) * parseFloat(v)) / 100) : Number(v)));
  const files = [];
  let fps = null;
  for (const [i, y] of positions.entries()) {
    await page.evaluate((top) => {
      const lenis = window.__kernLenis;
      if (lenis) lenis.scrollTo(top, { immediate: true });
      else window.scrollTo({ top, behavior: 'instant' });
    }, y);
    await page.waitForTimeout(Number(o.wait ?? 1500));
    const file = path.join(out, `${name}-${y}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 84 });
    files.push(file);
    if (i === 0 && o.fps) {
      fps = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const times = [];
            const begin = performance.now();
            let last = begin;
            const loop = (now) => {
              times.push(now - last);
              last = now;
              if (now - begin < 3000) requestAnimationFrame(loop);
              else {
                times.sort((a, b) => a - b);
                resolve({ fps: +(1000 / (times.reduce((a, b) => a + b, 0) / times.length)).toFixed(1), worstMs: +times[Math.floor(times.length * 0.98)].toFixed(1) });
              }
            };
            requestAnimationFrame(loop);
          }),
      );
    }
  }
  if (o.full) {
    const file = path.join(out, `${name}-full.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 78, fullPage: true });
    files.push(file);
  }
  const report = await page.evaluate(() => ({
    lcpMs: Math.round(window.__lcp),
    cls: +window.__cls.toFixed(3),
    longTasksMs: window.__long.sort((a, b) => b - a).slice(0, 5),
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
    gl: (window.__stages ?? []).map((s) => ({ calls: s.renderer.info.render.calls, triangles: s.renderer.info.render.triangles, dpr: +s.renderer.getPixelRatio().toFixed(2) })),
  }));
  const kb = Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, Math.round(v / 1024)]));
  console.log(JSON.stringify({ loadMs, liveMs, ...report, ...(fps ?? {}), kb }));
  if (problems.length) console.log('PROBLEMS\n' + [...new Set(problems)].slice(0, 12).join('\n'));
  console.log(files.join('\n'));
} catch (error) {
  console.error('FAILED', error.message.split('\n').slice(0, 6).join('\n'));
  process.exitCode = 1;
} finally {
  clearTimeout(watchdog);
  await browser.close();
}
