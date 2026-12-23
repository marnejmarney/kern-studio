import { BufferGeometry, Float32BufferAttribute, Mesh, NoToneMapping, PerspectiveCamera, Scene, Vector2, Vector3, Vector4, type WebGLRenderer } from 'three';
import houseUrl from '@/assets/models/real-estate/house.glb?url';
import detailUrl from '@/assets/models/real-estate/detail.glb?url';
import treesUrl from '@/assets/models/real-estate/trees.glb?url';
import plantsUrl from '@/assets/models/real-estate/plants.bin?url';
import layoutJson from '@/assets/models/real-estate/layout.json';
import sunmM from '@/assets/models/real-estate/sunm-m.webp?url';
import sunmS from '@/assets/models/real-estate/sunm-s.webp?url';
import sunnM from '@/assets/models/real-estate/sunn-m.webp?url';
import sunnS from '@/assets/models/real-estate/sunn-s.webp?url';
import suneM from '@/assets/models/real-estate/sune-m.webp?url';
import suneS from '@/assets/models/real-estate/sune-s.webp?url';
import skyM from '@/assets/models/real-estate/sky-m.webp?url';
import skyS from '@/assets/models/real-estate/sky-s.webp?url';
import lampsM from '@/assets/models/real-estate/lamps-m.webp?url';
import lampsS from '@/assets/models/real-estate/lamps-s.webp?url';
import groundM from '@/assets/models/real-estate/ground-m.webp?url';
import groundS from '@/assets/models/real-estate/ground-s.webp?url';
import { Film } from '../core/film';
import { loadModel } from '../core/load';
import { CameraRig, type View } from '../core/rig';
import type { SceneContext, SceneInstance, StageInput } from '../core/types';
import { clamp, damp, disposeDeep, easeInOut, lerp, smoothstep } from '../core/util';
import { bedMask, groundMesh } from './garden';
import { glass } from './glass';
import { EARLY_HOUR, FIRST_HOUR, LAST_HOUR, NAMED_HOURS, dayUniforms, setHour, type Mood } from './hours';
import { lookAround, nearestStop, walk } from './path';
import { grasses, hedges, thin, trees, type Layout, type Patch } from './plants';
import { skyDome } from './sky';
import { ground, surface, type Uniforms } from './surfaces';
import { LightMaps, Painter, loadGrey, paintDetails, type LightName } from './textures';
import { STOPS } from './stops';
import { grove, portraits, woods } from './woods';
import { MIRROR_LAYER, Mirror, pool } from './water';

export type DayTime = keyof typeof NAMED_HOURS;

export interface VillaState {
  hour: number;
  /** Progress of the walk, 0..1. */
  progress: number;
}

export interface VillaApi {
  /** Named places: hero, arrival, terrace, pool, living, dusk. For tests and for jumps without scrolling. */
  view(name: string, seconds?: number): void;
  /** Time of day, by name or as decimal hours. It gives way to the hour of the walk when scrolling goes on. */
  time(hour: DayTime | number, seconds?: number): void;
  /** Called in every frame in which the hour or the place has changed. */
  onChange(listener: (state: VillaState) => void): void;
  readonly state: VillaState;
}

/** Lies in the plane of the mirror or below it. */
const FLAT = ['Paving', 'PoolStone', 'WetStone', 'Gravel', 'Boulder'];
const PLACES = ['hero', 'arrival', 'terrace', 'pool', 'living', 'dusk'];
const layout = layoutJson as unknown as Layout;
/** Light pictures for computers and, half the size, for phones and the card on the homepage. */
const LIGHT: Record<LightName, [string, string]> = {
  sunm: [sunmM, sunmS],
  sunn: [sunnM, sunnS],
  sune: [suneM, suneS],
  sky: [skyM, skyS],
  lamps: [lampsM, lampsS],
  ground: [groundM, groundS],
};
const FIRST: LightName[] = ['ground', 'sunm', 'sky'];
const LATER: LightName[] = ['lamps', 'sunn', 'sune'];

export async function create(ctx: SceneContext): Promise<SceneInstance<VillaApi>> {
  const { renderer, quality, reducedMotion } = ctx;
  const preview = ctx.mode === 'preview';
  const phone = Math.min(ctx.width, ctx.height) < 520 && Math.max(ctx.width, ctx.height) < 1000 && !preview;
  const small = preview || quality === 'low' || phone;
  const high = quality === 'high' && !preview;
  const low = quality === 'low';

  const light = async (names: LightName[]) => Object.fromEntries(await Promise.all(names.map(async (name) => [name, await loadGrey(LIGHT[name][small ? 1 : 0])])));

  // everything the first picture needs; the evening and the small things follow (the card stays as it is, with its lamps on)
  const needed: LightName[] = preview ? [...FIRST, 'lamps'] : FIRST;
  const early = Promise.all([loadModel(houseUrl), loadModel(treesUrl), fetch(plantsUrl).then((r) => r.arrayBuffer()), light(needed)]);
  // the shaders are compiled and the materials painted in the meantime
  const painter = new Painter(renderer);
  const maps = new LightMaps(painter, small ? 1024 : 2048, small ? 384 : 768);
  const painted = Promise.all([paintDetails(painter, high ? 1 : 0.5, high ? 8 : 4, preview || low ? 2048 : 4096), maps.ready()]);
  const [house, wood, plants, pictures] = await early;
  const [details] = await painted;
  await maps.set(pictures);
  const beds = bedMask(layout.beds, layout.ground);

  const day = dayUniforms();
  // the pool in the small card and on weak devices reflects a simplified front of the house instead
  const mirror = low || preview ? null : new Mirror(high ? 720 : 400);
  const { peaks } = layout;
  const area = layout.ground;
  const uniforms: Uniforms = {
    ...day,
    tPano: { value: details.panorama },
    tSun: { value: maps.sun.texture },
    tLamp: { value: maps.lamp.texture },
    tGround: { value: maps.ground.texture },
    tBeds: { value: beds },
    tStone: { value: details.textures.stone },
    tWood: { value: details.textures.wood },
    tFine: { value: details.textures.fine },
    tLawn: { value: details.textures.lawn },
    tGravel: { value: details.textures.gravel },
    tRipple: { value: details.textures.ripple },
    tMirror: { value: mirror?.target.texture ?? null },
    uMirrorOn: { value: mirror ? 1 : 0 },
    uGroundTone: { value: new Vector3() },
    uGroundGain: { value: new Vector4(peaks.gsunm / peaks.sunm, peaks.gsune / peaks.sune, peaks.gsky / peaks.sky, peaks.glamps * 1.6) },
    uArea: { value: new Vector4(area[0], area[2], area[1] - area[0], area[3] - area[2]) },
    uSunDir: { value: new Vector3().fromArray(layout.sun) },
    uNoonDir: { value: new Vector3().fromArray(layout.noon) },
    uLowDir: { value: new Vector3().fromArray(layout.low) },
    uRes: { value: new Vector2(1, 1) },
    uPixel: { value: 0.001 },
    uTime: { value: 0 },
    uWind: { value: reducedMotion ? 0 : 1 },
  };

  const scene = new Scene();
  scene.matrixWorldAutoUpdate = false;
  const materials = new Map<string, ReturnType<typeof surface>>();
  const material = (name: string) => {
    let m = materials.get(name);
    if (!m) materials.set(name, (m = surface(name, uniforms, Boolean(mirror))));
    return m;
  };
  const add = (object: Mesh, mirrored: boolean) => {
    object.matrixAutoUpdate = false;
    if (mirrored) object.layers.enable(MIRROR_LAYER);
    scene.add(object);
  };
  const adopt = (root: { traverse(fn: (o: unknown) => void): void }, mirrored: boolean): Mesh[] => {
    const found: Mesh[] = [];
    root.traverse((o) => (o as Mesh).isMesh && found.push(o as Mesh));
    found.forEach((mesh) => {
      const name = (mesh.material as { name: string }).name;
      mesh.updateWorldMatrix(true, false);
      const matrix = mesh.matrixWorld.clone();
      mesh.removeFromParent();
      mesh.material = material(name);
      mesh.matrix.copy(matrix);
      mesh.matrixWorld.copy(matrix);
      mesh.name = name;
      add(mesh, mirrored && !FLAT.includes(name));
    });
    return found;
  };
  adopt(house.scene, true);
  if (preview) {
    const { painting } = layout;
    const geometry = new BufferGeometry().setIndex(painting.index);
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 4]] as const) geometry.setAttribute(name, new Float32BufferAttribute(painting[name], size));
    add(new Mesh(geometry, material('Plain')), false);
  }
  add(groundMesh(ground(uniforms), high ? 1 : preview || low ? 2 : 1.5), false);
  add(skyDome(uniforms), true);
  add(pool(uniforms), false);
  add(glass(layout.glass, uniforms), true);

  const bark: Record<string, BufferGeometry> = {};
  wood.scene.updateMatrixWorld(true);
  wood.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone();
    bark[(mesh.name || mesh.parent!.name).replace(/^Tree/, '').slice(0, 1)] = dequantised(geometry, mesh);
  });
  // near the visitor plants are full, farther away they need fewer leaves
  const patches: Patch[] = [];
  const plant = (list: Patch[]) => {
    patches.push(...list);
    list.forEach((p) => add(p.mesh, false));
  };
  const crowns = trees(
    bark,
    layout,
    plants,
    uniforms,
    high
      ? { most: [3, 3, 3, 3, 3], near: 13, leaves: 8, size: 0.95 }
      : preview
        ? { most: [1, 1, 0, 1, 1], near: 11, leaves: 6, size: 1.3, flat: true }
        : low
          ? { most: [2, 2, 0, 2, 2], near: 7, least: 0.9, leaves: 6, size: 1.32, flat: true }
          : { most: [2, 2, 1, 2, 2], near: 11, leaves: 8, size: 1.2, flat: true },
  );
  crowns.wood.forEach((m) => add(m, false));
  plant(crowns.leaves);
  if (mirror) {
    const image = trees(bark, layout, plants, uniforms, { most: [0, 1, 1, 1], near: 1, leaves: 5, size: 1.4, flat: true, merged: true });
    [...image.wood, ...image.leaves.map((p) => p.mesh)].forEach((m) => {
      add(m, true);
      m.layers.set(MIRROR_LAYER);
    });
  }
  if (!preview) plant(hedges(layout, uniforms, high ? 90 : low ? 24 : 45, high ? 12 : 8));
  plant(grasses(layout, plants, uniforms, high ? 46 : preview ? 18 : low ? 11 : 28, high ? 4 : 3, high ? 10 : low ? 5 : 7));
  const portrait = await portraits(renderer, uniforms, high ? [512, 640] : [256, 320], high ? 3000 : 1300, high ? 0.064 : 0.096);
  add(woods(portrait.target, uniforms, grove(preview || low ? 90 : 170)), true);

  let disposed = false;
  let complete = false; // all light layers are there
  let shown = 0; // eases to 1 as soon as they are
  if (!preview) {
    // the evening is not on the first picture
    Promise.all([light(LATER), loadModel(detailUrl)])
      .then(async ([pictures, detail]) => {
        if (disposed) return;
        await maps.set(pictures);
        if (disposed) return;
        // compiled out of sight first, so that no frame waits for the graphics driver
        const late = adopt(detail.scene, false);
        late.forEach((mesh) => (mesh.visible = false));
        await compiled();
        if (disposed) return;
        late.forEach((mesh) => (mesh.visible = true));
        complete = true;
        ctx.invalidate();
      })
      .catch(() => undefined); // the house stays in daylight
  }

  const camera = new PerspectiveCamera(35, 1, 0.12, 400);
  const view: View = { pos: [0, 0, 0], look: [0, 0, 0] };
  if (preview) Object.assign(view, { pos: [17.5, 1.9, 21.5], look: [1.2, 2.2, 4.6], fov: 33, shift: [0.26, -0.1] });
  else walk(0, view);
  const rig = new CameraRig(camera, { now: view }, 'now');
  rig.parallax = preview ? [0.5, 0.2] : [0.28, 0.12];
  rig.drift = reducedMotion ? [0, 0] : preview ? [0.4, 0.08] : [0.12, 0.05];

  const film = low ? null : new Film(renderer, { bloom: 0, threshold: 1.5, levels: quality === 'high' ? 6 : 5, vignette: 0, grain: 0.012, saturation: 1, samples: 4 });
  /** Everything new in the scene, compiled side by side in the background. */
  const compiled = async () => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(film?.output ?? null);
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(before);
    await ready.catch(() => undefined);
  };
  const mood: Mood = { bloom: 0, vignette: 0 };
  const state: VillaState = { hour: FIRST_HOUR, progress: 0 };
  const listeners: ((s: VillaState) => void)[] = [];

  let track = 0;
  let aim = 0; // where the page has scrolled to; `track` follows it smoothly
  let forced: number | null = null; // place set by view()
  let own: { hour: number; from: number; t: number; seconds: number; at: number; age: number } | null = null; // hour set by the visitor
  let yaw = 0;
  let pitch = 0;
  let lastX = 0;
  let lastY = 0;
  let first = true;
  let lit = -1;

  const hourNow = (scripted: number, dt: number): number => {
    if (!own) return scripted;
    own.t = Math.min(1, own.t + dt / own.seconds);
    const mine = lerp(own.from, own.hour, easeInOut(own.t));
    // the page may still be gliding from a scroll before the choice; that does not count
    own.age += dt;
    if (own.age < 1) own.at = aim;
    const gone = Math.abs(aim - own.at);
    if (gone > 0.11) {
      own = null;
      return scripted;
    }
    return lerp(mine, scripted, smoothstep(0.02, 0.11, gone));
  };

  const update = (dt: number, time: number, input: StageInput) => {
    const wanted = (aim = forced ?? (reducedMotion ? STOPS[nearestStop(input.track)] : input.track));
    track = first || reducedMotion || forced !== null ? wanted : damp(track, wanted, 5.5, dt);
    if (Math.abs(track - wanted) < 1e-5) track = wanted;

    // walking around by hand, within limits; near walls only the head turns
    const free = preview ? 0 : 1 - smoothstep(0.02, 0.1, track);
    const limit = lerp(0.2, 0.42, free);
    yaw += (input.dragX - lastX) * 0.75 * (1 - Math.min(0.92, Math.abs(yaw) / limit));
    pitch += (input.dragY - lastY) * 0.4 * (1 - Math.min(0.92, Math.abs(pitch) / 0.08));
    lastX = input.dragX;
    lastY = input.dragY;
    if (!input.dragging) {
      yaw = damp(yaw, clamp(yaw, -limit, limit) * 0.96, 0.6, dt);
      pitch = damp(pitch, 0, 0.8, dt);
    }
    let scripted = FIRST_HOUR;
    if (!preview) {
      scripted = walk(track, view);
      if (free < 1) lookAround(view, yaw * (1 - free), clamp(pitch, -0.08, 0.08) * (1 - free));
      rig.go('now', 0);
      rig.yaw = -clamp(yaw, -limit, limit) * free;
      rig.pitch = -clamp(pitch, -0.05, 0.05) * free;
    }
    rig.update(dt, time, input);

    const hour = hourNow(scripted, dt);
    if (complete && shown < 1) shown = Math.min(1, shown + dt * 1.2);
    if (first || lit !== shown || Math.abs(hour - state.hour) > 1e-4 || Math.abs(track - state.progress) > 1e-5) {
      if (first || hour !== state.hour || lit !== shown) {
        lit = shown;
        setHour(day, lerp(Math.min(hour, EARLY_HOUR), hour, shown), peaks, mood);
        const { uSun, uNoon, uLow, uSky, uIn } = day;
        // what lies on the ground around the house, as it looks from above
        const g = uniforms.uGroundTone.value as Vector3;
        const tone = (a: number, c: 'r' | 'g' | 'b') => {
          const x = a * (uSun.value[c] * 0.42 + uNoon.value[c] * 0.82 + uLow.value[c] * 0.18 + uSky.value[c] * 0.85 + uIn.value[c] * 0.12);
          return (x * (x + 0.1)) / (x * (x + 0.52) + 0.085);
        };
        g.set(tone(0.36, 'r'), tone(0.34, 'g'), tone(0.27, 'b'));
      }
      state.hour = hour;
      state.progress = track;
      listeners.forEach((fn) => fn(state));
    }
    uniforms.uTime.value = time;
    thin(patches, camera.position);
    if (own && own.t < 1) ctx.invalidate();
    first = false;
  };

  // painted textures do not survive the loss of the graphics context
  const restore = () => {
    details.repaint();
    portrait.repaint();
    void light(complete ? [...FIRST, ...LATER] : needed).then(async (pictures) => {
      if (disposed) return;
      await maps.set(pictures);
      ctx.invalidate(); // with reduced motion nothing else asks for another frame
    });
  };
  renderer.domElement.addEventListener('webglcontextrestored', restore);

  const instance: SceneInstance<VillaApi> = {
    scene,
    camera,
    target: film?.output,
    setup(r: WebGLRenderer) {
      r.toneMapping = NoToneMapping; // the materials bring their own film curve
      r.toneMappingExposure = 1;
      r.setClearColor(0xf4f4f4, 1);
      r.shadowMap.enabled = false;
    },
    resize(width, height, dpr) {
      rig.resize(width, height);
      film?.resize(width, height, dpr);
      mirror?.resize(width * dpr, height * dpr);
      const w = Math.max(2, film ? Math.round(width * dpr) : Math.floor(width * dpr));
      const h = Math.max(2, film ? Math.round(height * dpr) : Math.floor(height * dpr));
      uniforms.uRes.value.set(w, h);
      uniforms.uPixel.value = 1 / h;
    },
    update,
    render() {
      uniforms.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / uniforms.uRes.value.y;
      mirror?.render(renderer, scene, camera);
      if (film) {
        film.options.bloom = mood.bloom;
        film.options.vignette = mood.vignette;
        film.render(scene, camera);
      } else {
        renderer.render(scene, camera);
        // leaves with soft edges leave gaps in the opacity of the canvas, and the page would shine through
        const { state } = renderer;
        const gl = renderer.getContext();
        gl.colorMask(false, false, false, true);
        state.buffers.color.setClear(0, 0, 0, 1, false);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.colorMask(true, true, true, true);
      }
    },
    dispose() {
      disposed = true;
      renderer.domElement.removeEventListener('webglcontextrestored', restore);
      disposeDeep(scene);
      maps.dispose();
      details.dispose();
      beds.dispose();
      portrait.dispose();
      mirror?.dispose();
      film?.dispose();
      painter.dispose();
    },
    api: {
      view(name) {
        const i = PLACES.indexOf(name);
        if (i < 0) return;
        forced = STOPS[i];
        ctx.invalidate();
      },
      time(hour, seconds = 2.4) {
        const h = clamp(typeof hour === 'number' ? hour : NAMED_HOURS[hour], FIRST_HOUR, LAST_HOUR);
        own = { hour: h, from: state.hour, t: seconds > 0 && !reducedMotion ? 0 : 1, seconds: Math.max(0.01, seconds), at: aim, age: 0 };
        ctx.invalidate();
      },
      onChange(listener) {
        listeners.push(listener);
        listener(state);
      },
      state,
    },
  };
  return instance;
}

/** Plain float geometry in metres, so that instances need no extra matrix. */
function dequantised(geometry: BufferGeometry, mesh: Mesh): BufferGeometry {
  for (const name of Object.keys(geometry.attributes)) {
    const a = geometry.getAttribute(name);
    if (name !== 'position' && name !== 'normal') {
      geometry.deleteAttribute(name);
      continue;
    }
    const array = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) array.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
    geometry.setAttribute(name, new Float32BufferAttribute(array, 3));
  }
  geometry.applyMatrix4(mesh.matrixWorld);
  return geometry;
}
