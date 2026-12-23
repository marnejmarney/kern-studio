/**
 * Renders the still images of the VANTA stage from the live scene. Run it again
 * whenever the car, the light or a camera view changes, so that the picture a
 * visitor sees first is the same as the live one that replaces it.
 *
 *   node scripts/models/automotive-stage-posters.mjs [names…] [-- more shoot.mjs options]
 *
 * Needs the lab server (npx vite --config scripts/3d-lab/vite.config.mjs).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const posters = path.join(root, 'src/assets/posters');

/** size in CSS pixels; every picture is rendered at twice that size. */
const STILLS = {
  wide: { size: '1200x600', view: 'hero' },
  portrait: { size: '540x720', view: 'hero' },
  preview: { size: '800x525', mode: 'preview' },
  // one for every service, for visitors without WebGL
  diagnostics: { size: '600x400', view: 'diagnostics-still' },
  detailing: { size: '600x400', view: 'detailing-still' },
  performance: { size: '600x400', view: 'performance-still' },
};

const cut = process.argv.indexOf('--');
const wanted = process.argv.slice(2, cut < 0 ? undefined : cut);
const extra = cut < 0 ? [] : process.argv.slice(cut + 1);
const shoot = process.env.SHOOT ?? path.join(root, 'scripts/3d-lab/shoot.mjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vanta-'));

for (const name of wanted.length ? wanted : Object.keys(STILLS)) {
  const still = STILLS[name];
  const args = [shoot, 'automotive', '--out', temp, '--name', name, '--size', still.size, '--dpr', '2', '--t', '9', '--settle', '9', '--quality-img', '90'];
  if (still.view) args.push('--view', still.view);
  if (still.mode) args.push('--mode', still.mode);
  execFileSync(process.execPath, [...args, ...extra], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  const made = fs.readdirSync(temp).find((file) => file.startsWith(`${name}-`));
  const target = path.join(posters, `automotive-${name}.jpg`);
  fs.copyFileSync(path.join(temp, made), target);
  console.log(`${target} ${Math.round(fs.statSync(target).size / 1024)} kB`);
}
fs.rmSync(temp, { recursive: true });
