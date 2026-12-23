/**
 * Compresses what real-estate.py wrote and puts it into the project:
 *
 *   node scripts/models/real-estate-pack.mjs <out dir of the Blender script> [target dir]
 *
 * -m files are for computers, -s files (half the size) for phones and the homepage card.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const from = path.resolve(process.argv[2]);
const to = path.resolve(process.argv[3] ?? path.join(here, '../../src/assets/models/real-estate'));
fs.mkdirSync(to, { recursive: true });
const kb = (file) => Math.round(fs.statSync(file).size / 102.4) / 10;

for (const name of ['house', 'detail', 'trees']) {
  execFileSync(process.execPath, [path.join(here, 'optimize.mjs'), path.join(from, `${name}.glb`), path.join(to, `${name}.glb`), ...(name === 'trees' ? ['--keep-names'] : [])]);
  console.log(`${name}.glb ${kb(path.join(to, `${name}.glb`))} kB`);
}

/** Smaller by a whole number: plain averages, because any wider filter would mix neighbouring patches of the atlas. */
async function shrunk(name, size) {
  const { data, info } = await sharp(path.join(from, `light-${name}.png`)).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  const k = info.width / size;
  if (k === 1) return sharp(data, { raw: { width: size, height: size, channels: 1 } });
  if (!Number.isInteger(k)) return sharp(data, { raw: { width: info.width, height: info.width, channels: 1 } }).resize(size, size, { kernel: 'cubic' });
  const out = Buffer.alloc(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) sum += data[(y * k + j) * info.width + x * k + i];
      out[y * size + x] = Math.round(sum / (k * k));
    }
  return sharp(out, { raw: { width: size, height: size, channels: 1 } });
}

const light = async (name, size, quality, suffix) => {
  const file = path.join(to, `${name}-${suffix}.webp`);
  await (await shrunk(name, size))
    .webp({ quality, effort: 6, smartSubsample: false })
    .toFile(file);
  console.log(`${path.basename(file)} ${kb(file)} kB`);
};
await Promise.all([
  light('sunm', 2048, 78, 'm'),
  light('sunn', 2048, 74, 'm'),
  light('sune', 2048, 74, 'm'),
  light('sky', 1024, 80, 'm'),
  light('lamps', 2048, 78, 'm'),
  light('ground', 1536, 72, 'm'),
  light('sunm', 1024, 76, 's'),
  light('sunn', 1024, 72, 's'),
  light('sune', 1024, 72, 's'),
  light('sky', 512, 78, 's'),
  light('lamps', 1024, 76, 's'),
  light('ground', 768, 70, 's'),
]);

/** The triangles of one mesh that lie inside a box, as plain lists. */
function cutOut(file, material, min, max) {
  const glb = fs.readFileSync(file);
  const size = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + size).toString());
  const bin = glb.subarray(28 + size);
  const primitive = json.meshes.flatMap((m) => m.primitives).find((p) => json.materials[p.material].name === material);
  const list = (accessor, round, scale = 1) => {
    const a = json.accessors[accessor];
    const view = json.bufferViews[a.bufferView];
    const bytes = { 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    const read = { 5123: 'readUInt16LE', 5125: 'readUInt32LE', 5126: 'readFloatLE' }[a.componentType];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const step = view.byteStride ?? n * bytes;
    return (i) => Array.from({ length: n }, (_, k) => Number((bin[read](start + i * step + k * bytes) * scale).toFixed(round)));
  };
  const { POSITION, NORMAL, TEXCOORD_0, COLOR_0 } = primitive.attributes;
  const [position, normal, uv, color, corner] = [list(POSITION, 3), list(NORMAL, 2), list(TEXCOORD_0, 5), list(COLOR_0, 3, 1 / 65535), list(primitive.indices, 0)];
  const known = new Map();
  const out = { position: [], normal: [], uv: [], color: [], index: [] };
  const inside = (i) => position(i).every((v, k) => v >= min[k] && v <= max[k]);
  for (let t = 0; t < json.accessors[primitive.indices].count; t += 3) {
    const ids = [0, 1, 2].map((k) => corner(t + k)[0]);
    if (!ids.every(inside)) continue;
    for (const id of ids) {
      if (!known.has(id)) {
        known.set(id, known.size);
        out.position.push(...position(id));
        out.normal.push(...normal(id));
        out.uv.push(...uv(id));
        out.color.push(...color(id));
      }
      out.index.push(known.get(id));
    }
  }
  return out;
}

const layout = JSON.parse(fs.readFileSync(path.join(from, 'layout.json'), 'utf8'));
layout.peaks = JSON.parse(fs.readFileSync(path.join(from, 'peaks.json'), 'utf8'));
// The homepage card does without detail.glb, but its light shows the shade of the painting upstairs: it gets the painting alone.
layout.painting = cutOut(path.join(from, 'detail.glb'), 'Plain', [-0.59, 4.15, 0], [-0.5, 5.8, 2]);
fs.writeFileSync(path.join(to, 'layout.json'), JSON.stringify(layout));
// twig points of the tree models, then the light at every twig of every placed tree
fs.writeFileSync(path.join(to, 'plants.bin'), Buffer.concat([fs.readFileSync(path.join(from, 'twigs.bin')), fs.readFileSync(path.join(from, 'crowns.bin'))]));
for (const file of ['layout.json', 'plants.bin']) console.log(`${file} ${kb(path.join(to, file))} kB`);
