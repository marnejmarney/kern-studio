/**
 * Turns the raw files of restaurant.py into what the page loads: fewer
 * triangles where they do not show, a coarse version of most models (same
 * vertices, own index list, name ending in "@1"), compressed geometry, light
 * maps in two sizes. The files ending in "-s" are for the small picture on the
 * homepage: coarse models only, except for what stands close to the camera.
 *
 *   node scripts/models/restaurant-pack.mjs <out dir of restaurant.py>
 *   node scripts/models/restaurant-pack.mjs <out dir of restaurant_street.py> city
 *
 * The second form replaces only the street behind the windows.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, quantize, unpartition } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [source, only] = process.argv.slice(2);
if (!source) {
  console.error('Usage: node scripts/models/restaurant-pack.mjs <out dir of restaurant.py>');
  process.exit(1);
}
const target = path.resolve('src/assets/models/restaurant');
fs.mkdirSync(target, { recursive: true });
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const kb = (file) => `${(fs.statSync(file).size / 1024).toFixed(0)} kB`;

/**
 * Allowed error in metres for the version drawn up close (0 keeps everything),
 * the number of triangles of the coarse one, and how much bent normals count
 * for the first (default 0.3). Models that are not listed stay as they are.
 */
const DETAIL = {
  'cloth-round': [0.0005, 1300],
  'cloth-square': [0.0008, 640],
  'cloth-square2': [0.0008, 640],
  'cloth-large': [0.0009, 1000],
  chair: [0.0003, 700],
  stool: [0.0003, 620],
  pedestal: [0, 120],
  plate: [0.0001, 170],
  napkin: [0.0002, 90],
  fork: [0, 80],
  knife: [0, 60],
  spoon: [0, 70],
  wine: [0.00005, 180],
  water: [0, 96],
  'pendant-Brass': [0.0002, 0],
  'pendant-ShadeInside': [0.0003, 0],
  'pendant-Bulb': [0.0003, 0],
  'candle-glass': [0, 120],
  'candle-wax': [0, 72],
  // The room: the coarse versions are for its mirror image in the floor and for weak devices.
  Plaster: [0, 1500],
  Ceiling: [0, 900],
  Oak: [0, 1000],
  Reeds: [0, 600],
  Leather: [0.0015, 2200, 0.05],
  Curtain: [0.0012, 1700],
  Ceramic: [0.0004, 420, 0.1],
  Bark: [0.0018, 1700, 0.02],
  Brass: [0, 480],
  Steel: [0, 1300],
};
for (const name of ['bordeaux', 'burgundy', 'sparkling', 'whisky', 'gin', 'liqueur', 'decanter', 'amaro']) DETAIL[`bottle-${name}`] = [0.0002, 76];

/** What the homepage picture shows from close by. */
const CLOSE = ['cloth-round', 'chair', 'plate', 'napkin', 'menu', 'fork', 'knife', 'spoon', 'wine', 'water', 'candle-glass', 'candle-wax', 'pendant-Brass', 'pendant-ShadeInside', 'pendant-Bulb'];

/** Bent normals count as error too, so that rounded shapes keep their highlights. */
function simplified(prim, error, count = 0, weight = 0.3) {
  const position = prim.getAttribute('POSITION').getArray();
  const normal = prim.getAttribute('NORMAL').getArray();
  const indices = new Uint32Array(prim.getIndices().getArray());
  const limit = error / MeshoptSimplifier.getScale(position, 3);
  const [result] = MeshoptSimplifier.simplifyWithAttributes(indices, position, 3, normal, 3, [weight, weight, weight], null, count * 3, limit, []);
  return result;
}

/** Triangle order for the vertex cache, vertices in the order they are needed, unused ones removed. */
function tidy(prim) {
  const order = new Uint32Array(prim.getIndices().getArray());
  const [remap, unique] = MeshoptEncoder.reorderMesh(order, true, true);
  prim.getIndices().setArray(order);
  for (const semantic of prim.listSemantics()) {
    const accessor = prim.getAttribute(semantic);
    const size = accessor.getElementSize();
    const from = accessor.getArray();
    const to = new from.constructor(unique * size);
    remap.forEach((next, i) => {
      if (next === 0xffffffff) return;
      for (let c = 0; c < size; c++) to[next * size + c] = from[i * size + c];
    });
    accessor.setArray(to);
  }
}

async function pack(file, bits, small = false) {
  const document = await io.read(path.join(source, file));
  const root = document.getRoot();
  const buffer = root.listBuffers()[0];
  const names = root.listNodes().map((n) => n.getName());
  const report = [];
  for (const node of [...root.listNodes()]) {
    const mesh = node.getMesh();
    const prim = mesh.listPrimitives()[0];
    const name = node.getName();
    const [error, coarse, weight] = DETAIL[name] ?? [0, 0];
    // Some coarse versions come from Blender.
    const twin = names.includes(`${name}@1`) ? 0 : coarse;
    const before = prim.getIndices().getCount() / 3;
    const only = small && twin && !CLOSE.includes(name);
    if (only) {
      prim.getIndices().setArray(simplified(prim, 0.02, twin, 0.02));
      if (file === 'items.glb') node.setName(`${name}@1`);
    } else if (error) prim.getIndices().setArray(simplified(prim, small ? error * 2.5 : error, 0, small ? 0.12 : weight));
    tidy(prim);
    let line = `${name} ${before} > ${prim.getIndices().getCount() / 3}`;
    const prims = [prim];
    if (twin && !only) {
      const list = simplified(prim, 0.02, twin, 0.02);
      const copy = prim.clone().setIndices(document.createAccessor().setType('SCALAR').setArray(list).setBuffer(buffer));
      root.listScenes()[0].addChild(document.createNode(`${name}@1`).setMesh(document.createMesh(`${name}@1`).addPrimitive(copy)));
      prims.push(copy);
      line += ` / ${list.length / 3}`;
    }
    if (prim.getAttribute('POSITION').getCount() < 65535) prims.forEach((p) => p.getIndices().setArray(new Uint16Array(p.getIndices().getArray())));
    report.push(line);
  }
  await document.transform(
    unpartition(),
    prune({ keepAttributes: true }),
    quantize({ quantizePosition: 14, quantizeNormal: bits, quantizeTexcoord: 14, quantizeColor: 8 }),
  );
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const out = path.join(target, small ? file.replace('.', '-s.') : file);
  await io.write(out, document);
  console.log(`${file} ${kb(path.join(source, file))} -> ${path.basename(out)} ${kb(out)}\n  ${report.join('\n  ')}`);
}

/** Light maps hold the cube root of the light, so they are resized in that space without harm. */
async function light(name, width, quality, suffix = '') {
  const input = path.join(source, `${name}.png`);
  if (!fs.existsSync(input)) return;
  const out = path.join(target, `${name}${suffix}.webp`);
  await sharp(input).resize({ width, withoutEnlargement: true }).webp({ quality, smartSubsample: true, effort: 6 }).toFile(out);
  console.log(`${path.basename(out)} ${kb(out)}`);
}

/**
 * layout.json is part of the page's code, so it has to be small: the blossoms
 * are sorted from neighbour to neighbour and stored as columns, their position
 * (the first three) as steps from one to the next.
 */
function layout() {
  const data = JSON.parse(fs.readFileSync(path.join(source, 'layout.json'), 'utf8'));
  const left = [...data.blossoms];
  const chain = [left.shift()];
  while (left.length) {
    const [x, y, z] = chain.at(-1);
    const far = left.map((r) => (r[0] - x) ** 2 + (r[1] - y) ** 2 + (r[2] - z) ** 2);
    chain.push(...left.splice(far.indexOf(Math.min(...far)), 1));
  }
  data.blossoms = chain[0].map((_, k) => chain.map((r, i) => (k < 3 && i ? r[k] - chain[i - 1][k] : r[k])));
  const out = path.join(target, 'layout.json');
  fs.writeFileSync(out, JSON.stringify(data));
  console.log(`layout.json ${kb(path.join(source, 'layout.json'))} -> ${kb(out)}`);
}

/** Where the street picture belongs and where its lamps are, from the newest render of the street. */
function street() {
  const file = path.join(source, 'city.json');
  if (!fs.existsSync(file)) return;
  const out = path.join(target, 'layout.json');
  const data = JSON.parse(fs.readFileSync(out, 'utf8'));
  data.street = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(out, JSON.stringify(data));
}

if (only !== 'city') {
  await pack('room.glb', 10);
  await pack('room.glb', 10, true);
  await pack('items.glb', 11);
  await pack('items.glb', 11, true);
  layout();
  if (fs.existsSync(path.join(source, 'light.json'))) fs.copyFileSync(path.join(source, 'light.json'), path.join(target, 'light.json'));
  await light('room-light', 2048, 84);
  await light('room-light', 1024, 78, '-s');
  await light('items-light', 2048, 84);
  await light('items-light', 1024, 78, '-s');
  await light('room-candle', 1024, 72);
  await light('room-candle', 512, 72, '-s');
  await light('items-candle', 1024, 72);
  await light('items-candle', 512, 72, '-s');
}
street();
await light('city', 1280, 90); // nothing but soft gradients: small even in high quality, and dark ones show blocks early
