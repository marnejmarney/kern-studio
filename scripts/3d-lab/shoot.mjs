/**
 * Screenshots and timing of one 3D scene, rendered in headless Edge/Chrome on
 * the real graphics card. Needs the lab server: npx vite --config scripts/3d-lab/vite.config.mjs
 *
 *   node scripts/3d-lab/shoot.mjs <scene> --out <dir> [options]
 *
 *   --size 1440x900   --dpr 1   --quality high|medium|low   --mode hero|preview
 *   --t 0,2,4                 scene times to capture (default 2)
 *   --settle 2.5              seconds simulated before each shot (default 2.5)
 *   --scroll 0,0.5  --track 0,0.5,1  --drag 0,0.8   input values to capture
 *   --view hero,side          calls api.view(name, 0) before each shot (needs api.view)
 *   --api 'fn:arg'            calls api.fn(arg) first; repeatable; arg may be JSON
 *   --cam x,y,z,tx,ty,tz,fov  free camera; repeatable
 *   --turn 8 --target 0,0.6,0 --dist 7 --height 1.4 --fov 28    turntable
 *   --look final|clay|wire|normal|zebra     inspection materials
 *   --sheet                   also compose all shots into <name>-sheet.jpg
 *   --cols 3                  columns of the sheet
 *   --name foo                file name prefix (default: the scene)
 *   --perf                    measure draw calls, triangles, GPU and CPU time
 *   --igpu                    use the integrated graphics chip (honest speed test)
 *   --format jpg|png|webp     --quality-img 88
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { browserSlot } from './queue.mjs';
import sharp from 'sharp';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(
    [
      ...['out', 'size', 'dpr', 'quality', 'mode', 't', 'settle', 'scroll', 'track', 'drag', 'view', 'turn', 'target', 'dist', 'height', 'fov', 'look', 'cols', 'name', 'format', 'quality-img', 'port'].map((k) => [k, { type: 'string' }]),
      ['cam', { type: 'string', multiple: true }],
      ['api', { type: 'string', multiple: true }],
      ...['sheet', 'perf', 'igpu', 'reduced'].map((k) => [k, { type: 'boolean' }]),
    ],
  ),
});
const scene = positionals[0];
if (!scene) {
  console.error('Usage: node scripts/3d-lab/shoot.mjs <scene> --out <dir> [options]');
  process.exit(1);
}
const list = (v) => (v === undefined ? undefined : v.split(',').map(Number));
const out = path.resolve(o.out ?? '.');
fs.mkdirSync(out, { recursive: true });
const [width, height] = (o.size ?? '1440x900').split('x').map(Number);
const name = o.name ?? scene;
const format = o.format ?? 'jpg';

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

// Never hang: a broken scene should fail within a minute and a half.
const watchdog = setTimeout(() => {
  console.error('TIMEOUT after 90 s');
  browser.close().finally(() => process.exit(2));
}, 90_000);

try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(o.dpr ?? 1) });
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text().slice(0, 600)}`);
  });
  const params = new URLSearchParams({ scene, manual: '1', quality: o.quality ?? 'high', mode: o.mode ?? 'hero' });
  if (o.reduced) params.set('reduced', '1');
  const started = Date.now();
  await page.goto(`http://localhost:${o.port ?? 4331}/scripts/3d-lab/?${params}`, { waitUntil: 'load', timeout: 40_000 });
  await page.waitForFunction(() => window.__lab, null, { timeout: 40_000 });
  await page.evaluate(() => window.__lab.ready);
  const loadMs = Date.now() - started;

  for (const call of o.api ?? []) {
    const i = call.indexOf(':');
    const fn = i < 0 ? call : call.slice(0, i);
    let arg = i < 0 ? undefined : call.slice(i + 1);
    try {
      arg = JSON.parse(arg);
    } catch {
      /* plain string */
    }
    await page.evaluate(([f, a]) => window.__lab.api(f, a), [fn, arg]);
  }

  const shots = [];
  const base = { t: list(o.t)?.[0] ?? 2, settle: Number(o.settle ?? 2.5), look: o.look ?? 'final', input: {} };
  if (o.turn) {
    const n = Number(o.turn);
    const [tx, ty, tz] = list(o.target) ?? [0, 0.6, 0];
    const dist = Number(o.dist ?? 7);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      shots.push({ ...base, id: `turn${String(Math.round((i / n) * 360)).padStart(3, '0')}`, cam: [tx + Math.sin(a) * dist, ty + Number(o.height ?? 1.2), tz + Math.cos(a) * dist, tx, ty, tz, Number(o.fov ?? 28)] });
    }
  }
  (o.cam ?? []).forEach((c, i) => shots.push({ ...base, id: `cam${i + 1}`, cam: list(c) }));
  if (!shots.length) {
    const views = o.view ? o.view.split(',') : [undefined];
    const variants = [];
    for (const key of ['scroll', 'track', 'drag']) for (const v of list(o[key]) ?? []) variants.push({ id: `${key}${v}`, input: { [key === 'drag' ? 'dragX' : key]: v } });
    for (const view of views)
      for (const t of list(o.t) ?? [2])
        for (const v of variants.length ? variants : [{ id: '', input: {} }])
          shots.push({ ...base, t, view, input: v.input, id: [view, `t${t}`, v.id].filter(Boolean).join('-') });
  }

  const files = [];
  let info;
  for (const shot of shots) {
    if (shot.view) await page.evaluate((v) => window.__lab.api('view', v, 0), shot.view);
    const png = await page.evaluate((s) => {
      window.__lab.frame(s);
      return window.__lab.png();
    }, shot);
    info ??= await page.evaluate(() => window.__lab.info());
    const file = path.join(out, `${name}-${shot.id}.${format}`);
    const image = sharp(Buffer.from(png.split(',')[1], 'base64')).removeAlpha();
    const q = Number(o['quality-img'] ?? 88);
    await (format === 'png' ? image.png() : format === 'webp' ? image.webp({ quality: q }) : image.jpeg({ quality: q })).toFile(file);
    files.push(file);
  }

  if (o.sheet && files.length > 1) {
    const cols = Number(o.cols ?? Math.ceil(Math.sqrt(files.length)));
    const w = Math.round(1800 / cols);
    const h = Math.round((w * height) / width);
    const tiles = await Promise.all(files.map((f) => sharp(f).resize(w, h).toBuffer()));
    const sheet = path.join(out, `${name}-sheet.jpg`);
    await sharp({ create: { width: w * cols, height: h * Math.ceil(files.length / cols), channels: 3, background: '#111' } })
      .composite(tiles.map((input, i) => ({ input, left: (i % cols) * w, top: Math.floor(i / cols) * h })))
      .jpeg({ quality: 88 })
      .toFile(sheet);
    files.push(sheet);
  }

  console.log(`load ${loadMs} ms | ${JSON.stringify(info)}`);
  if (o.perf) console.log('perf', JSON.stringify(await page.evaluate(() => window.__lab.perf(3))));
  if (problems.length) console.log('PROBLEMS\n' + [...new Set(problems)].slice(0, 12).join('\n'));
  console.log(files.join('\n'));
} catch (error) {
  console.error('FAILED', error.message.split('\n').slice(0, 6).join('\n'));
  process.exitCode = 1;
} finally {
  clearTimeout(watchdog);
  await browser.close();
}
