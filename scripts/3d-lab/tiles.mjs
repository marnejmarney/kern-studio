/**
 * Takes the eight close-ups of the homepage strip (DiamondStrip.astro) from the
 * four 3D scenes. Run it again after a scene has changed; the lab server must be running.
 *
 *   node scripts/3d-lab/tiles.mjs [name ...]      default: all
 *
 * Only the diamond in the middle of each square is visible, and the second row
 * covers the lower third of the first one (noir-glass, vanta-lamp, forma-dusk, voice-dial).
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(here, '../../src/assets/images');

/** cam: camera x,y,z, point looked at x,y,z, field of view. Or view: a name the scene knows. t: moment in seconds. */
const TILES = [
  { name: 'noir-glass', scene: 'restaurant', cam: '0.95,1.12,4.85,0.45,0.75,4.0,27' },
  { name: 'noir-bar', scene: 'restaurant', cam: '0.95,1.42,-4.7,-0.2,1.72,-7,38' },
  { name: 'vanta-lamp', scene: 'automotive', cam: '1.6,0.72,5.4,0.63,0.5,2.0,14' },
  { name: 'vanta-wheel', scene: 'automotive', cam: '2.6,0.5,3.0,0.84,0.36,1.37,17' },
  { name: 'forma-dusk', scene: 'real-estate', view: 'dusk' },
  { name: 'forma-living', scene: 'real-estate', view: 'living' },
  { name: 'voice-dial', scene: 'ai-voice', cam: '0.16,0.22,0.36,0.0,0.008,0.03,25' },
  { name: 'voice-wave', scene: 'ai-voice', mode: 'preview', t: 5.5, settle: 3, cam: '0.42,0.36,0.9,0.02,0.11,0,22' },
];

const wanted = process.argv.slice(2);
const tiles = TILES.filter((t) => !wanted.length || wanted.includes(t.name));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tiles-'));

async function take({ name, scene, cam, view, mode = 'hero', t = 6, settle = 6 }) {
  const { stdout } = await run(process.execPath, [
    path.join(here, 'shoot.mjs'), scene, '--out', temp, '--name', name, '--size', '900x900', '--dpr', '2', '--format', 'png', '--t', String(t), '--settle', String(settle), '--mode', mode,
    ...(cam ? [`--cam=${cam}`] : ['--view', view]),
  ]);
  const problems = stdout.match(/PROBLEMS[\s\S]*?(?=\n[A-Z]:)/)?.[0];
  if (problems) console.log(name, problems);
  const shot = fs.readdirSync(temp).find((f) => f.startsWith(`${name}-`));
  const file = path.join(target, `scene-${name}.jpg`);
  await sharp(path.join(temp, shot)).resize(900, 900).jpeg({ quality: 88, mozjpeg: true }).toFile(file);
  console.log(`${path.basename(file)} ${Math.round(fs.statSync(file).size / 1024)} kB`);
}

try {
  // Two at a time, so that the graphics card has room for other work.
  const queue = [...tiles];
  await Promise.all([0, 1].map(async () => {
    for (let tile = queue.shift(); tile; tile = queue.shift()) await take(tile);
  }));
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
