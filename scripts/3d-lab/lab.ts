/**
 * Renders one scene on its own: /scripts/3d-lab/?scene=automotive
 * Without ?manual the scene runs live, so it can be tried by hand.
 * scripts/3d-lab/shoot.mjs drives the manual mode for screenshots and timing.
 */
import {
  Color,
  DoubleSide,
  MeshNormalMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  ShaderMaterial,
  type Material,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createStage, type Stage } from '@/three/core/stage';
import type { Quality, SceneModule, StageInput, StageMode } from '@/three/core/types';

const query = new URLSearchParams(location.search);
const name = query.get('scene') ?? 'test';
const manual = query.has('manual');
// Resolved by the dev server on request, so scenes added while it runs are found too.
const loadScene = (): Promise<SceneModule<Record<string, unknown>>> =>
  import(/* @vite-ignore */ `/${/^(test|car-)/.test(name) ? 'scripts/3d-lab' : 'src/three'}/${name}/scene.ts`);

interface FrameOptions {
  /** Scene time in seconds. */
  t?: number;
  /** Seconds simulated in small steps before the shot, so that eased motion settles. */
  settle?: number;
  input?: Partial<StageInput>;
  /** Free camera: position, target and optional field of view. */
  cam?: number[];
  look?: 'final' | 'clay' | 'wire' | 'normal' | 'zebra';
}

const zebra = () =>
  new ShaderMaterial({
    side: DoubleSide,
    vertexShader:
      'varying vec3 vN; varying vec3 vV; void main(){ vec4 p = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = p.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader:
      'varying vec3 vN; varying vec3 vV; void main(){ vec3 r = reflect(normalize(vV), normalize(gl_FrontFacing ? vN : -vN)); float s = smoothstep(-0.12, 0.12, sin(atan(r.y, length(r.xz)) * 26.0)); gl_FragColor = vec4(vec3(mix(0.04, 0.95, s)), 1.0); }',
  });

let stage: Stage<Record<string, unknown>>;
const looks: Record<string, () => Material> = {
  clay: () => new MeshStandardMaterial({ color: 0xbdb8b0, roughness: 0.5, side: DoubleSide }),
  wire: () => new MeshStandardMaterial({ color: 0x222222, wireframe: true }),
  normal: () => new MeshNormalMaterial({ side: DoubleSide }),
  zebra,
};
const made: Record<string, Material> = {};
let room: Texture | null = null;

const ready = (async () => {
  const el = document.querySelector<HTMLElement>('#stage')!;
  stage = await createStage(el, await loadScene(), {
    quality: (query.get('quality') as Quality) ?? 'high',
    mode: (query.get('mode') as StageMode) ?? 'hero',
    interactive: true,
    reducedMotion: query.has('reduced'),
    manual,
  });
})();

const lab = {
  ready,
  get stage() {
    return stage;
  },
  frame({ t = 0, settle = 0, input = {}, cam, look = 'final' }: FrameOptions) {
    const { instance, renderer } = stage;
    const { scene, camera } = instance;
    for (let s = settle; s > 0; s -= 1 / 30) stage.step(1 / 30, t - s, input);
    stage.step(0, t, input);
    if (!cam && look === 'final') return;
    const c = camera as PerspectiveCamera;
    if (cam) {
      c.clearViewOffset();
      c.position.set(cam[0], cam[1], cam[2]);
      c.up.set(0, 1, 0);
      c.lookAt(cam[3] ?? 0, cam[4] ?? 0, cam[5] ?? 0);
      if (cam[6]) c.fov = cam[6];
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
    }
    renderer.info.reset();
    if (look === 'final') {
      if (instance.render) instance.render();
      else renderer.render(scene, camera);
      return;
    }
    if (!room) {
      const generator = new PMREMGenerator(renderer);
      room = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    }
    const keep = { env: scene.environment, bg: scene.background, over: scene.overrideMaterial, fog: scene.fog, exp: renderer.toneMappingExposure };
    scene.environment = room;
    scene.background = new Color(look === 'wire' ? 0xd8d8d8 : 0x6f7072);
    scene.fog = null;
    renderer.toneMappingExposure = 1;
    scene.overrideMaterial = made[look] ??= looks[look]();
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    scene.environment = keep.env;
    scene.background = keep.bg;
    scene.overrideMaterial = keep.over;
    scene.fog = keep.fog;
    renderer.toneMappingExposure = keep.exp;
  },
  /** Calls a function of the scene's api, e.g. api('view', 'side'). */
  api(fn: string, ...args: unknown[]) {
    const target = stage.api[fn];
    if (typeof target !== 'function') throw new Error(`api.${fn} is not a function. Has: ${Object.keys(stage.api).join(', ')}`);
    return (target as (...a: unknown[]) => unknown)(...args);
  },
  info() {
    const { render, memory, programs } = stage.renderer.info;
    const dpr = stage.renderer.getPixelRatio();
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? 0, dpr };
  },
  png: () => stage.canvas.toDataURL('image/png'),
  /** Average GPU and main-thread time per frame over `seconds`. */
  async perf(seconds = 3) {
    const gl = stage.renderer.getContext() as WebGL2RenderingContext;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const pending: WebGLQuery[] = [];
    const gpu: number[] = [];
    const cpu: number[] = [];
    const drain = () => {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift()!;
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    };
    const begin = performance.now();
    let frames = 0;
    await new Promise<void>((resolve) => {
      const loop = () => {
        const now = performance.now();
        const t = (now - begin) / 1000;
        const q = ext && pending.length < 8 ? gl.createQuery() : null;
        if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        stage.step(1 / 60, t, { px: Math.sin(t), py: 0 });
        if (q) {
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          pending.push(q);
        }
        cpu.push(performance.now() - now);
        frames += 1;
        drain();
        if (t < seconds) requestAnimationFrame(loop);
        else setTimeout(() => (drain(), resolve()), 200);
      };
      requestAnimationFrame(loop);
    });
    const mid = (a: number[]) => (a.length ? +[...a].sort((x, y) => x - y)[Math.floor(a.length / 2)].toFixed(2) : null);
    return { fps: +(frames / seconds).toFixed(1), gpuMs: mid(gpu), cpuMs: mid(cpu) };
  },
};

declare global {
  interface Window {
    __lab: typeof lab;
  }
}
window.__lab = lab;
ready.catch((error) => {
  document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 0 0;margin:0;padding:12px;color:#f88;background:#111">${String(error)}</pre>`);
});
