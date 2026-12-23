/**
 * MD KERN® — capture concept screenshots + Open Graph image
 * ---------------------------------------------------------------------------
 * Usage:  npm run build && npm run shots
 *
 * Serves the built `dist/` folder locally, opens each concept page in headless
 * Edge/Chromium (playwright-core) and writes:
 *   public/shots/<slug>-desktop.webp   (1440 x 900)
 *   public/shots/<slug>-mobile.webp    (780 x 1688, 2x of a 390 x 844 viewport)
 *   public/og-image.jpg                (1200 x 630)
 *
 * Set BROWSER_PATH to use a different Chromium-based browser executable.
 * Re-run `npm run build` afterwards so the new files are copied to `dist/`.
 */
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'public', 'shots');
const PORT = Number(process.env.SHOTS_PORT || 4399);

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/ not found. Run "npm run build" first.');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const app = express();
app.use(express.static(dist, { extensions: ['html'] }));
const server = await new Promise((resolve) => {
  const s = app.listen(PORT, () => resolve(s));
});
const base = `http://localhost:${PORT}`;

const EDGE_CANDIDATES = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

const executablePath = EDGE_CANDIDATES.find((candidate) => fs.existsSync(candidate));
if (!executablePath) {
  console.error('No Chromium-based browser found. Set BROWSER_PATH to chrome.exe / msedge.exe.');
  process.exit(1);
}

// The concept pages are 3D: headless Edge needs these switches to use the graphics card.
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'],
});

/** Waits until the live 3D has replaced the still image. */
const live = (page) => page.waitForSelector('.stage.is-live', { timeout: 30000 }).then(() => page.waitForTimeout(3500));

async function settle(page, ms = 1500) {
  await page.evaluate(() => document.fonts?.ready);
  // Wait for images that are already being loaded (skip lazy ones that are far
  // below the fold and would never resolve without scrolling).
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const pending = Array.from(document.images).filter((img) => !img.complete && img.loading !== 'lazy');
        let left = pending.length;
        if (!left) return resolve(true);
        const done = () => {
          if (--left <= 0) resolve(true);
        };
        const timer = setTimeout(() => resolve(true), 5000);
        pending.forEach((img) => {
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        });
        void timer;
      }),
  );
  await page.waitForTimeout(ms);
}

const concepts = ['restaurant', 'automotive', 'real-estate', 'ai-voice'];

try {
  for (const slug of concepts) {
    const url = `${base}/koncepty/${slug}/`;

    // Desktop — 1440 x 900 (rendered at 1.5x and downsampled for crisp type)
    const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
    const dpage = await dctx.newPage();
    await dpage.goto(url, { waitUntil: 'load', timeout: 45000 });
    await dpage.evaluate(() => window.scrollTo(0, 0));
    await live(dpage);
    await settle(dpage);
    const dbuf = await dpage.screenshot({ type: 'png' });
    await sharp(dbuf).resize(1440, 900, { fit: 'cover' }).webp({ quality: 84 }).toFile(path.join(outDir, `${slug}-desktop.webp`));
    await dctx.close();

    // Mobile — 390 x 844 at 2x
    const mctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const mpage = await mctx.newPage();
    await mpage.goto(url, { waitUntil: 'load', timeout: 45000 });
    await live(mpage);
    await settle(mpage);
    const mbuf = await mpage.screenshot({ type: 'png' });
    await sharp(mbuf).resize(780, 1688, { fit: 'cover' }).webp({ quality: 80 }).toFile(path.join(outDir, `${slug}-mobile.webp`));
    await mctx.close();

    console.log(`ok ${slug}`);
  }

  // Open Graph image from the homepage hero
  // Taken a little larger and scaled down, so that the buttons fit in.
  const octx = await browser.newContext({ viewport: { width: 1360, height: 714 }, deviceScaleFactor: 1 });
  const opage = await octx.newPage();
  await opage.goto(`${base}/`, { waitUntil: 'load', timeout: 45000 });
  await settle(opage, 7000); // the letters of the headline need a few seconds to close up
  const obuf = await opage.screenshot({ type: 'png' });
  await sharp(obuf).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 88, mozjpeg: true }).toFile(path.join(root, 'public', 'og-image.jpg'));
  await octx.close();
  console.log('ok og-image.jpg');
} finally {
  await browser.close();
  server.close();
}

console.log('\nScreenshots written to public/shots and public/og-image.jpg.');
console.log('Re-run "npm run build" so they are copied into dist/.');
