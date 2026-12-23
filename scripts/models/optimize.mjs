/**
 * Shrinks a raw .glb from Blender for the web: removes duplicates, merges
 * meshes that share a material, quantises and compresses the geometry
 * (EXT_meshopt_compression) and converts textures to WebP.
 *
 *   node scripts/models/optimize.mjs in.glb out.glb [--texture 1024] [--quality 80]
 *        [--keep-names]   keep every named object separate (for parts that move or change material)
 *        [--ratio 0.5 --error 0.001]   also simplify the geometry
 *        [--normals 14]   bits per normal (default 8); mirror-like surfaces (car paint, lacquer, glass) need 12 to 14
 *
 * A .png/.jpg input is converted to .webp instead (lightmaps):
 *   node scripts/models/optimize.mjs light.png light.webp [--texture 2048] [--quality 88]
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    texture: { type: 'string', default: '1024' },
    quality: { type: 'string', default: '82' },
    'keep-names': { type: 'boolean' },
    ratio: { type: 'string' },
    error: { type: 'string', default: '0.001' },
    normals: { type: 'string', default: '8' },
  },
});
const [input, output] = positionals;
if (!input || !output) {
  console.error('Usage: node scripts/models/optimize.mjs <in> <out> [options]');
  process.exit(1);
}
const kb = (file) => `${(fs.statSync(file).size / 1024).toFixed(0)} kB`;
const size = Number(values.texture);
const quality = Number(values.quality);

if (/\.(png|jpe?g)$/i.test(input)) {
  await sharp(input).resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp({ quality, smartSubsample: true, effort: 6 }).toFile(output);
  console.log(`${input} ${kb(input)} -> ${output} ${kb(output)}`);
  process.exit(0);
}

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const document = await io.read(input);
const keep = Boolean(values['keep-names']);
const normals = Number(values.normals);
await document.transform(
  dedup({ keepUniqueNames: true }), // materials are looked up by name in the scenes
  flatten(),
  join({ keepNamed: keep, keepMeshes: keep }),
  weld(),
  ...(values.ratio ? [simplify({ simplifier: MeshoptSimplifier, ratio: Number(values.ratio), error: Number(values.error) })] : []),
  prune({ keepAttributes: true, keepLeaves: keep }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality }),
  // At level 'high' the library cuts normals to 8 bits, whatever is asked for. Mirror-like paint then reflects in visible steps.
  meshopt({ encoder: MeshoptEncoder, level: normals > 8 ? 'medium' : 'high', quantizePosition: 14, quantizeNormal: normals, quantizeTexcoord: 13 }),
);
await io.write(output, document);

let triangles = 0;
let primitives = 0;
for (const mesh of document.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    primitives += 1;
    triangles += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
  }
}
console.log(`${input} ${kb(input)} -> ${output} ${kb(output)} | ${Math.round(triangles)} triangles, ${primitives} primitives, ${document.getRoot().listTextures().length} textures`);
console.log('nodes:', document.getRoot().listNodes().map((n) => n.getName()).filter(Boolean).slice(0, 60).join(', '));
