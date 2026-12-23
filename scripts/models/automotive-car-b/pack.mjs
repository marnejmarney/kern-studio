/**
 * Compresses the VANTA coupé for the web (KHR_meshopt_compression, read by
 * three.js' GLTFLoader with its MeshoptDecoder).
 *
 *   node scripts/models/automotive-car-b/pack.mjs in.glb out.glb
 *
 * Mirror-like surfaces need fine normals: with 8 bits the reflections move in
 * visible steps. Paint and glass get 13 bits per normal, everything else as
 * much as it needs. Node origins stay exactly where Blender put them (the
 * wheels turn around their hubs): the scale and offset of the quantised
 * positions sit in a child node.
 */
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('Usage: node scripts/models/automotive-car-b/pack.mjs <in.glb> <out.glb>');
  process.exit(1);
}
const NORMAL_BITS = { Paint: 13, Glass: 13, LampLens: 12, Trim: 12, Mirror: 12, Carbon: 12, Chrome: 11, Rim: 11 };
const EXTENSION = 'KHR_meshopt_compression';
const POSITION_BITS = { Paint: 14, Glass: 14, Trim: 14 };

await MeshoptEncoder.ready;
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const root = doc.getRoot();
const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

const chunks = [];
let length = 0;
const json = {
  asset: { version: '2.0', generator: 'vanta-coupe' },
  extensionsUsed: [EXTENSION, 'KHR_mesh_quantization'],
  extensionsRequired: [EXTENSION, 'KHR_mesh_quantization'],
  scene: 0,
  scenes: [{ nodes: [] }],
  nodes: [],
  meshes: [],
  materials: [],
  accessors: [],
  bufferViews: [],
  buffers: [{ byteLength: 0 }, { byteLength: 0, extensions: { [EXTENSION]: { fallback: true } } }],
};
let plain = 0; // size of the uncompressed fallback, only counted

const encode = (data, count, stride) => MeshoptEncoder.encodeVertexBufferLevel(data, count, stride, 3, 1);

/** Adds one compressed stream and returns its accessor. */
function add(data, count, stride, mode, filter, accessor) {
  while (length % 4) {
    chunks.push(new Uint8Array(1));
    length += 1;
  }
  json.bufferViews.push({
    buffer: 1,
    byteOffset: plain,
    byteLength: count * stride,
    ...(mode === 'ATTRIBUTES' ? { byteStride: stride, target: 34962 } : { target: 34963 }),
    extensions: { [EXTENSION]: { buffer: 0, byteOffset: length, byteLength: data.length, byteStride: stride, mode, ...(filter ? { filter } : {}), count } },
  });
  chunks.push(data);
  length += data.length;
  plain += Math.ceil((count * stride) / 4) * 4;
  json.accessors.push({ bufferView: json.bufferViews.length - 1, count, ...accessor });
  return json.accessors.length - 1;
}

const materialIndex = new Map();
root.listMaterials().forEach((m) => {
  materialIndex.set(m, json.materials.length);
  json.materials.push({
    name: m.getName(),
    pbrMetallicRoughness: { baseColorFactor: m.getBaseColorFactor(), metallicFactor: m.getMetallicFactor(), roughnessFactor: m.getRoughnessFactor() },
    ...(m.getDoubleSided() ? { doubleSided: true } : {}),
  });
});

const stats = [];
const done = new Map();
function pack(mesh) {
  if (done.has(mesh)) return done.get(mesh);
  const prims = mesh.listPrimitives();
  const lo = [1e9, 1e9, 1e9];
  const hi = [-1e9, -1e9, -1e9];
  for (const p of prims) {
    const P = p.getAttribute('POSITION').getArray();
    for (let i = 0; i < P.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], P[i]);
      hi[i % 3] = Math.max(hi[i % 3], P[i]);
    }
  }
  const scale = Math.max(...hi.map((h, k) => h - lo[k])) / 2;
  const centre = hi.map((h, k) => (h + lo[k]) / 2);
  const primitives = prims.map((p) => {
    const material = p.getMaterial();
    const name = material?.getName() ?? '';
    const index = new Uint32Array(p.getIndices().getArray());
    const P = p.getAttribute('POSITION').getArray();
    const N = p.getAttribute('NORMAL').getArray();
    const C = p.getAttribute('COLOR_0');
    const [remap, count] = MeshoptEncoder.reorderMesh(index, true, true);
    const step = 2 ** ((POSITION_BITS[name] ?? 14) - 1) - 1;
    const pos = new Int16Array(count * 4);
    const nor = new Float32Array(count * 4);
    const col = C ? new Float32Array(count * 4).fill(1) : null;
    const min = [32767, 32767, 32767]; // raw integers, as glTF asks for (three.js culls by these bounds)
    const max = [-32767, -32767, -32767];
    const c = [0, 0, 0, 0];
    for (let i = 0; i < remap.length; i++) {
      const j = remap[i];
      if (j === 0xffffffff) continue;
      for (let k = 0; k < 3; k++) {
        const q = Math.round((Math.round(((P[i * 3 + k] - centre[k]) / scale) * step) / step) * 32767);
        pos[j * 4 + k] = q;
        min[k] = Math.min(min[k], q);
        max[k] = Math.max(max[k], q);
        nor[j * 4 + k] = name === 'Dark' ? +(k === 1) : N[i * 3 + k]; // the unlit black needs no normals
      }
      if (col) {
        // ambient occlusion: linear grey, 6 bits are plenty after interpolation
        C.getElement(i, c);
        col.fill(Math.min(1, Math.max(0, c[0])), j * 4, j * 4 + 3);
      }
    }
    const bits = NORMAL_BITS[name] ?? 8;
    const stride = bits > 8 ? 8 : 4;
    const attributes = {
      POSITION: add(encode(bytes(pos), count, 8), count, 8, 'ATTRIBUTES', '', { componentType: 5122, normalized: true, type: 'VEC3', min, max }),
      NORMAL: add(encode(MeshoptEncoder.encodeFilterOct(nor, count, stride, bits), count, stride), count, stride, 'ATTRIBUTES', 'OCTAHEDRAL', {
        componentType: bits > 8 ? 5122 : 5120,
        normalized: true,
        type: 'VEC3',
      }),
      ...(col ? { COLOR_0: add(encode(MeshoptEncoder.encodeFilterColor(col, count, 4, 6), count, 4), count, 4, 'ATTRIBUTES', 'COLOR', { componentType: 5121, normalized: true, type: 'VEC4' }) } : {}),
    };
    const small = count < 65536;
    const indexData = small ? new Uint16Array(index) : index;
    const size = small ? 2 : 4;
    const indices = add(MeshoptEncoder.encodeIndexBuffer(bytes(indexData), index.length, size), index.length, size, 'TRIANGLES', '', { componentType: small ? 5123 : 5125, type: 'SCALAR' });
    stats.push({ mesh: mesh.getName(), material: name, triangles: index.length / 3, vertices: count });
    return { attributes, indices, ...(material ? { material: materialIndex.get(material) } : {}) };
  });
  json.meshes.push({ name: mesh.getName(), primitives });
  const result = { mesh: json.meshes.length - 1, scale, centre };
  done.set(mesh, result);
  return result;
}

let drawn = 0;
const used = {};
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const { mesh: id, scale, centre } = pack(mesh);
  const t = node.getWorldTranslation();
  const r = node.getWorldRotation();
  const inner = { mesh: id, translation: centre, scale: [scale, scale, scale] };
  if (Math.abs(r[3]) < 1 - 1e-9) {
    // A turned part (the right wheels) keeps its rotation inside, so that the named node can simply be spun.
    const [x, y, z, w] = r;
    const [a, b, c] = centre;
    const u = [y * c - z * b, z * a - x * c, x * b - y * a];
    const v = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
    inner.translation = centre.map((q, k) => q + 2 * (w * u[k] + v[k]));
    inner.rotation = r;
  }
  const child = json.nodes.push(inner) - 1;
  const parent = { name: node.getName(), children: [child] };
  if (t.some((x) => Math.abs(x) > 1e-9)) parent.translation = t.map((x) => +x.toFixed(6));
  json.scenes[0].nodes.push(json.nodes.push(parent) - 1);
  for (const s of stats.filter((q) => q.mesh === mesh.getName())) {
    drawn += s.triangles;
    used[s.material] = (used[s.material] ?? 0) + s.triangles;
  }
}

json.buffers[0].byteLength = length;
json.buffers[1].byteLength = plain;
const text = new TextEncoder().encode(JSON.stringify(json));
const pad = (n) => (4 - (n % 4)) % 4;
const jsonLength = text.length + pad(text.length);
const binLength = length + pad(length);
const glb = new Uint8Array(12 + 8 + jsonLength + 8 + binLength);
const view = new DataView(glb.buffer);
view.setUint32(0, 0x46546c67, true);
view.setUint32(4, 2, true);
view.setUint32(8, glb.length, true);
view.setUint32(12, jsonLength, true);
view.setUint32(16, 0x4e4f534a, true);
glb.fill(0x20, 20, 20 + jsonLength);
glb.set(text, 20);
view.setUint32(20 + jsonLength, binLength, true);
view.setUint32(24 + jsonLength, 0x004e4942, true);
let at = 28 + jsonLength;
for (const c of chunks) {
  glb.set(c, at);
  at += c.length;
}
fs.writeFileSync(output, glb);
console.log(`${output.split(/[\\/]/).pop()} ${(glb.length / 1024).toFixed(0)} kB | ${drawn} triangles drawn, ${stats.reduce((a, s) => a + s.triangles, 0)} stored, ${stats.reduce((a, s) => a + s.vertices, 0)} vertices, ${json.scenes[0].nodes.reduce((a, n) => a + json.meshes[json.nodes[json.nodes[n].children[0]].mesh].primitives.length, 0)} draw calls`);
console.log(Object.entries(used).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
