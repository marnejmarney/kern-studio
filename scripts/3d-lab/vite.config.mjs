import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Workshop page for the 3D scenes; not part of the website build.
// Open http://localhost:4331/scripts/3d-lab/?scene=automotive
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default defineConfig({
  root: project,
  appType: 'mpa',
  cacheDir: 'node_modules/.vite-lab',
  resolve: { alias: { '@': path.join(project, 'src') } },
  server: { port: 4331, strictPort: true, hmr: false },
  optimizeDeps: {
    entries: ['scripts/3d-lab/index.html'],
    // Prepared up front, so that using one for the first time does not reload every open page.
    include: [
      'three',
      'three/addons/loaders/GLTFLoader.js',
      'three/addons/libs/meshopt_decoder.module.js',
      'three/addons/environments/RoomEnvironment.js',
      'three/addons/utils/BufferGeometryUtils.js',
      'three/addons/geometries/RoundedBoxGeometry.js',
      'three/addons/math/SimplexNoise.js',
    ],
  },
});
