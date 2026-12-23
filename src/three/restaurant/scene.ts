/**
 * NOIR, half an hour before opening. A dining room of 9 x 14 m, modelled and lit
 * in Blender (scripts/models/restaurant*.py), with everything that has to react
 * to the visitor computed live: reflections, focus, candle flames.
 */
import {
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import layoutData from '@/assets/models/restaurant/layout.json';
import lightData from '@/assets/models/restaurant/light.json';
import cityUrl from '@/assets/models/restaurant/city.webp?url';
import itemsUrl from '@/assets/models/restaurant/items.glb?url';
import itemsSmallUrl from '@/assets/models/restaurant/items-s.glb?url';
import itemsCandleUrl from '@/assets/models/restaurant/items-candle.webp?url';
import itemsCandleSmallUrl from '@/assets/models/restaurant/items-candle-s.webp?url';
import itemsLightUrl from '@/assets/models/restaurant/items-light.webp?url';
import itemsLightSmallUrl from '@/assets/models/restaurant/items-light-s.webp?url';
import roomUrl from '@/assets/models/restaurant/room.glb?url';
import roomSmallUrl from '@/assets/models/restaurant/room-s.glb?url';
import roomCandleUrl from '@/assets/models/restaurant/room-candle.webp?url';
import roomCandleSmallUrl from '@/assets/models/restaurant/room-candle-s.webp?url';
import roomLightUrl from '@/assets/models/restaurant/room-light.webp?url';
import roomLightSmallUrl from '@/assets/models/restaurant/room-light-s.webp?url';
import { loadModel, loadTexture } from '../core/load';
import type { SceneContext, SceneInstance, StageInput } from '../core/types';
import { damp, disposeDeep, nextFrame, smoothstep } from '../core/util';
import { menuCard } from './card';
import { bottles, Crowd, MIRROR_LAYER, placesOf, viewSides, type CrowdOptions, type Layout } from './items';
import { Lens } from './lens';
import { blossoms, flames, haze, panes, street } from './lights';
import { bottleGlass, createShared, glass, glow, lit, metal, wax, type Kit, type LightMaps } from './materials';
import { Patterns } from './patterns';
import { SEAT_IDS, SEATS, type Pose, type SeatId } from './seats';
import { between, Walker } from './walker';

const layout = layoutData as unknown as Layout;
const ENV_LAYER = 2;
/** Point the room reflections are captured from: the aisle by the windows. */
const ENV_AT = new Vector3(1.55, 1.45, 0.9);

const HERO: Pose = {
  pos: [0.2, 1.38, 6.7],
  look: [-0.02, 1.38, 0],
  fov: 40,
  shift: [0, 0.145],
  focus: 2.75,
  blur: 7.5,
  cut: 1,
  // Upright: closer and lower, so that the laid table and the bar share the upper half above the text.
  portrait: { pos: [0.3, 1.12, 6.25], look: [0.3, 1.12, 0], fov: 64, shift: [0, 0.327], focus: 2.3, blur: 5, lift: 0 },
};
/** Where the visitor stands while choosing a table. */
const ROOM: Pose = {
  pos: [2.0, 1.56, 5.3],
  look: [-0.75, 1.12, -1.2],
  fov: 46,
  focus: 5.5,
  blur: 5,
  portrait: { pos: [1.6, 1.56, 4.6], look: [-0.6, 1.15, -1.5], fov: 60, shift: [0, 0.2], blur: 4 },
};
const CARD: Pose = { pos: [-0.55, 1.3, 6.35], look: [0.35, 1.12, 0], fov: 36, focus: 2.6, blur: 8 };

export interface RestaurantApi {
  /** hero, room, card, the name of a seat, or any other place in the room (for stills). */
  view(name: string | Pose, seconds?: number): void;
  /** Walk to a seat and sit down. */
  sit(seat: SeatId, seconds?: number): void;
  /** Get up; the camera follows the scroll again. */
  stand(seconds?: number): void;
  /** Light up one table, or all of them again. */
  show(seat: SeatId | null): void;
  /** Turn the head step by step (arrow keys), positive = to the right. */
  turn(steps: number): void;
  /** The table at a point of the picture (-1..1, y up). */
  at(x: number, y: number): SeatId | null;
  /** Called when a table in the picture is tapped. */
  onPick(callback: (seat: SeatId) => void): void;
  /** Upright screens: share of the picture that stays free above the text. */
  fit(free: number): void;
}

export async function create(ctx: SceneContext): Promise<SceneInstance<RestaurantApi>> {
  const { renderer, quality, mode, reducedMotion, invalidate } = ctx;
  const preview = mode === 'preview';
  const direct = quality === 'low';
  const small = preview || direct;
  const mirrored = !small;

  const map = async (url: string): Promise<Texture> => {
    const texture = await loadTexture(url, { color: false, anisotropy: 1 });
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    return texture;
  };
  const [roomModel, itemModel, roomLight, roomCandle, itemLight, itemCandle, city, card] = await Promise.all([
    loadModel(preview ? roomSmallUrl : roomUrl),
    loadModel(preview ? itemsSmallUrl : itemsUrl),
    map(small ? roomLightSmallUrl : roomLightUrl),
    map(small ? roomCandleSmallUrl : roomCandleUrl),
    map(preview ? itemsLightSmallUrl : itemsLightUrl), // tables are seen from close by, even on weak devices
    map(small ? itemsCandleSmallUrl : itemsCandleUrl),
    map(cityUrl),
    menuCard(),
  ]);

  const scene = new Scene();
  const camera = new PerspectiveCamera(40, ctx.width / ctx.height, 0.05, 40);
  const shared = createShared();
  const kit: Kit = { shared, lamps: layout.lamps, direct, mirror: mirrored };
  const patterns = new Patterns(['linen', 'leather', 'plaster', 'oak', 'marble'], direct ? 0.5 : 1);
  const patternsReady = patterns.compile(renderer);
  const time = { value: 0 };

  // Fixed room ----------------------------------------------------------------
  const roomMaps: LightMaps = { tLight: { value: roomLight }, tCandle: { value: roomCandle }, uPeak: { value: new Vector2(lightData.room, lightData.roomCandle) } };
  const itemMaps: LightMaps = { tLight: { value: itemLight }, tCandle: { value: itemCandle }, uPeak: { value: new Vector2(lightData.items, lightData.itemsCandle) } };
  const oak = lit(kit, 'oak', roomMaps, { pattern: patterns.get('oak'), color: [0.07, 0.04, 0.024] });
  const brass = metal(kit, [0.72, 0.5, 0.24], 0.24);
  const surfaces: Record<string, Material> = {
    Plaster: lit(kit, 'plaster', roomMaps, { pattern: patterns.get('plaster') }),
    Panel: lit(kit, 'painted', roomMaps, { color: [0.06, 0.052, 0.046] }),
    Ceiling: lit(kit, 'matte', roomMaps, { color: [0.066, 0.054, 0.045] }),
    Oak: oak,
    Reeds: oak,
    Floor: lit(kit, 'floor', roomMaps, { pattern: patterns.get('oak') }),
    Leather: lit(kit, 'leather', roomMaps, { pattern: patterns.get('leather') }),
    Marble: lit(kit, 'marble', roomMaps, { pattern: patterns.get('marble') }),
    Curtain: lit(kit, 'curtain', roomMaps, { pattern: patterns.get('linen'), doubleSided: true }),
    Ceramic: lit(kit, 'ceramic', roomMaps, { color: [0.03, 0.028, 0.027] }),
    Bark: lit(kit, 'matte', roomMaps, { color: [0.045, 0.03, 0.022] }),
    Strip: glow(kit, 'strip'),
    Counter: glow(kit, 'counter'),
    Slot: glow(kit, 'slot'),
    Backlight: glow(kit, 'backlight', patterns.get('plaster')),
    Brass: brass,
    Steel: metal(kit, [0.07, 0.07, 0.074], 0.4),
  };
  const order: Record<string, number> = { Floor: 2, Ceiling: 1, Backlight: 1, Plaster: 1 };
  const inMirror = ['Plaster', 'Ceiling', 'Oak', 'Reeds', 'Leather', 'Marble', 'Curtain', 'Backlight', 'Strip', 'Counter', 'Brass', 'Ceramic', 'Steel'];
  const notInRoom = ['Brass', 'Steel', 'Bark', 'Ceramic', 'Slot'];
  roomModel.scene.updateMatrixWorld(true);
  // Coarse versions ("Leather@1") are for the mirror image and for weak devices.
  const parts = new Map([...roomModel.scene.children].map((node) => [node.name, node as Mesh]));
  Object.entries(surfaces).forEach(([name, material]) => {
    const fine = parts.get(name);
    if (!fine) return;
    const coarse = parts.get(`${name}@1`);
    const mesh = (small && coarse) || fine;
    const image = mirrored && inMirror.includes(name) ? (coarse ?? fine) : null;
    for (const part of new Set([mesh, image])) {
      if (!part) continue;
      (part.material as Material).dispose();
      part.material = material;
      part.renderOrder = order[name] ?? 0;
      if (part !== mesh) part.layers.set(MIRROR_LAYER);
      else if (image === mesh) part.layers.enable(MIRROR_LAYER);
      if (part === mesh && !notInRoom.includes(name)) part.layers.enable(ENV_LAYER);
      scene.add(part);
    }
  });

  const outside = street(kit, { value: city }, layout.street, time);
  outside.layers.enable(MIRROR_LAYER);
  outside.layers.enable(ENV_LAYER);
  outside.renderOrder = 2;
  scene.add(outside, panes(kit), blossoms(kit, layout.blossoms, quality === 'high' && !preview), haze(kit, time));

  // Furniture and tableware ---------------------------------------------------
  const model = (name: string): Object3D | undefined => itemModel.scene.getObjectByName(name);
  itemModel.scene.updateMatrixWorld(true);
  const crowds: Crowd[] = [];
  const crowd = (kinds: string[], name: string, material: Material, options: CrowdOptions, adjust?: (row: number[], tile: [number, number, number, number]) => [number, number, number, number], stretch = false) => {
    const places = kinds.flatMap((kind) => placesOf(layout, kind));
    if (adjust) places.forEach((place) => (place.tile = adjust(place.row, place.tile)));
    const made = new Crowd([model(name), model(`${name}@1`)], material, places, { ...options, mirror: options.mirror && mirrored }, stretch);
    crowds.push(made);
    scene.add(made.group);
    return made;
  };
  const candles = layout.items.candle;
  /** Position of the flame that a glass on the same table reflects. */
  const flameNear = ([x, , z]: number[]): [number, number, number, number] => {
    const [d, row] = candles.reduce<[number, number[]]>((best, c) => (Math.hypot(c[0] - x, c[2] - z) < best[0] ? [Math.hypot(c[0] - x, c[2] - z), c] : best), [9, candles[0]]);
    return [row[0], row[1] + row[5] + 0.012, row[2], d < 1.1 ? 1 : 0];
  };
  const linen = lit(kit, 'linen', itemMaps, { pattern: patterns.get('linen'), doubleSided: true });
  const seat = lit(kit, 'seat', itemMaps, { pattern: patterns.get('plaster') });
  const porcelain = lit(kit, 'porcelain', itemMaps);
  const silver = metal(kit, [0.82, 0.8, 0.76], 0.16, true);
  const pressed = lit(kit, 'linen', itemMaps, { pattern: patterns.get('linen'), doubleSided: true, pressed: true });
  for (const name of ['round', 'square', 'square2', 'large']) crowd([`cloth-${name}`], `cloth-${name}`, pressed, { near: name === 'round' ? 4.6 : 3.6, mirror: true });
  crowd(['chair'], 'chair', seat, { near: 3.6, mirror: true });
  crowd(['stool'], 'stool', seat, { near: 3.0, mirror: true });
  crowd(['pedestal'], 'pedestal', seat, { near: 9, mirror: true, far: 11 });
  crowd(['plate', 'plate-small'], 'plate', porcelain, { near: 2.9 });
  crowd(['napkin'], 'napkin', linen, { near: 2.9, far: 9 });
  crowd(['menu'], 'menu', lit(kit, 'card', itemMaps, { pattern: card.texture, doubleSided: true }), { near: 9 });
  for (const name of ['fork', 'knife', 'spoon']) crowd([name], name, silver, { near: 3.1, far: 8 }, ([, y]) => [y < 1 ? 1 : 0, 0, 0, 0]); // on linen or on the marble of the bar
  crowd(['pendant'], 'pendant-Brass', metal(kit, [0.42, 0.29, 0.14], 0.3), { near: 3.2, mirror: true });
  crowd(['pendant'], 'pendant-ShadeInside', glow(kit, 'shade'), { near: 3.2, mirror: true });
  crowd(['pendant'], 'pendant-Bulb', glow(kit, 'bulb'), { near: 3.2, mirror: true });
  const flameTile = (row: number[]): [number, number, number, number] => [row[1] + row[5], row[6], 0, 0];
  crowd(['candle'], 'candle-wax', wax(kit), { near: 3, far: 14 }, flameTile, true);
  crowd(['candle'], 'candle-glass', glass(kit, 0.119, true), { near: 3, order: 5 }, flameTile);
  crowd(['wine'], 'wine', glass(kit, 0.309), { near: 2.8, far: 12.5, order: 6 }, flameNear);
  crowd(['water'], 'water', glass(kit, 0.127), { near: 2.4, far: 10.5, order: 6 }, flameNear);
  scene.add(flames(kit, candles.map((row) => [row[0], row[1] + row[5] - 0.001, row[2], row[6]]), time));

  const drinks = bottleGlass(kit);
  const bottlesFine = preview ? null : bottles(layout, model, drinks, 0);
  const bottlesCoarse = bottles(layout, model, drinks, 1);
  bottlesCoarse.layers.enable(ENV_LAYER);
  scene.add(bottlesCoarse);
  if (bottlesFine) scene.add(bottlesFine);

  scene.traverse((object) => {
    object.updateMatrixWorld();
    object.matrixAutoUpdate = false;
  });

  // Reflections ---------------------------------------------------------------
  const cube = new WebGLCubeRenderTarget(small ? 128 : 256, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  const cubeCamera = new CubeCamera(0.1, 40, cube);
  cubeCamera.layers.set(ENV_LAYER);
  cubeCamera.children.forEach((c) => c.layers.set(ENV_LAYER));
  cubeCamera.position.copy(ENV_AT);
  const mirror = new WebGLRenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  const mirrorCamera = new PerspectiveCamera();
  mirrorCamera.layers.set(MIRROR_LAYER);
  const sides = new Float32Array(6);

  const lens = direct
    ? null
    : new Lens(renderer, { samples: 4, taps: quality === 'high' ? 24 : 12, levels: quality === 'high' ? 6 : 5, bloom: 0.55, threshold: 1.5, vignette: 0.32, grain: 0.014, exposure: 1.25 });

  lens?.warm();
  /**
   * What the materials are compiled for. They all write finished colours themselves, so the screen of weak
   * devices needs no shaders of its own next to those for the reflections: render() draws with the same set.
   */
  const output = lens?.output ?? cube;

  /** Draws everything that is generated on the graphics card; repeated if the browser drops the context. */
  const prepare = () => {
    patterns.draw(renderer);
    const mix = shared.uMirrorMix.value.clone();
    shared.uMirrorMix.value.set(0, 0, 1, 1);
    shared.tEnv.value = null;
    const lensState = shared.uLens.value.clone();
    shared.uLens.value.y = direct ? 1 : 0; // see put() in materials.ts
    bottlesCoarse.visible = true;
    cubeCamera.updateMatrixWorld();
    cubeCamera.update(renderer, scene);
    shared.tEnv.value = cube.texture;
    shared.uEnv.value.set(ENV_AT.x, ENV_AT.y, ENV_AT.z, Math.log2(cube.width) - 1.5);
    shared.uLens.value.copy(lensState);
    shared.uMirrorMix.value.copy(mix);
    renderer.setRenderTarget(null);
  };
  for (const texture of [roomLight, roomCandle, itemLight, itemCandle, city, card.texture]) {
    renderer.initTexture(texture);
    await nextFrame();
  }
  renderer.setRenderTarget(output);
  await Promise.all([renderer.compileAsync(scene, camera).catch(() => undefined), patternsReady]);
  prepare();
  renderer.domElement.addEventListener('webglcontextrestored', prepare);

  // State ---------------------------------------------------------------------
  const walker = new Walker(camera, preview ? CARD : HERO, reducedMotion ? 0 : preview ? 0.03 : 0.014);
  let sitting: SeatId | null = null;
  let shown: SeatId | null = null;
  let fixed: Pose | null = null;
  let spotGain = 0;
  let picked: ((seat: SeatId) => void) | null = null;
  let plane = 0; // height of the mirror: the floor, or the bar top for guests at the bar
  let planeMix = 1;
  const flicker = [1, 1, 1];
  let detail = 1;

  // Reduced motion: two still pictures instead of a walk.
  let inside = false;
  const poseNow = (track: number): Pose =>
    fixed ?? (sitting ? SEATS[sitting] : preview ? CARD : reducedMotion ? (inside ? ROOM : HERO) : between(HERO, ROOM, smoothstep(0.04, 0.96, track)));

  const drawMirror = () => {
    if (!lens || !mirrored) return;
    const e = camera.matrixWorld.elements;
    mirrorCamera.position.set(e[12], 2 * plane - e[13], e[14]);
    mirrorCamera.up.set(e[4], -e[5], e[6]);
    mirrorCamera.lookAt(e[12] - e[8], 2 * plane - e[13] + e[9], e[14] - e[10]);
    mirrorCamera.updateMatrixWorld();
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrix.elements[8] *= -1; // a mirror image is flipped, so the lens shift is too
    if (plane > 0) clipBelow(mirrorCamera, plane);
    mirrorCamera.projectionMatrixInverse.copy(mirrorCamera.projectionMatrix).invert();
    shared.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
    const blur = shared.uLens.value.y;
    const mix = shared.uMirrorMix.value;
    const [x, y] = [mix.x, mix.y];
    mix.x = mix.y = 0;
    shared.uLens.value.y = -1;
    shared.tMirror.value = null;
    renderer.setRenderTarget(mirror);
    renderer.render(scene, mirrorCamera);
    shared.tMirror.value = mirror.texture;
    shared.uLens.value.y = blur;
    mix.x = x;
    mix.y = y;
  };

  const update = (dt: number, t: number, input: StageInput) => {
    time.value = t;
    if (reducedMotion && !sitting && !fixed && inside !== input.track > 0.55) {
      inside = !inside;
      if (dt) walker.go(poseNow(input.track), { still: true });
    }
    walker.follow(poseNow(input.track));
    walker.glance = shown && !sitting ? (SEATS[shown].glance ?? 0) : 0;
    walker.update(dt, t, input);

    // Three candle groups, each breathing on its own.
    for (let g = 0; g < 3; g++) {
      const slow = Math.sin(t * (1.9 + g * 0.37) + g * 2.1) * 0.05 + Math.sin(t * (4.3 + g * 0.71) + g) * 0.035;
      const gust = Math.max(0, Math.sin(t * (0.61 + g * 0.13) + g * 4.0) - 0.82) * Math.sin(t * 17 + g) * 0.55;
      flicker[g] = reducedMotion ? 1 : 1 + slow + gust;
    }
    shared.uFlicker.value.set(flicker[0], flicker[1], flicker[2]);

    const target = shown ?? sitting;
    const spot = shared.uSpot.value;
    if (target) {
      const [x, z, r] = SEATS[target].spot;
      const k = spotGain < 0.05 ? 1 : 1 - Math.exp(-5 * (dt || 1));
      spot.set(spot.x + (x - spot.x) * k, spot.y + (z - spot.y) * k, spot.z + (r - spot.z) * k, spot.w);
    }
    spotGain = damp(spotGain, shown ? 1 : sitting ? 0.35 : 0, 4, dt || 1);
    spot.w = spotGain;

    const wanted = sitting === 'bar' && !walker.moving ? 1.1 : 0;
    planeMix = damp(planeMix, wanted === plane ? 1 : 0, 9, dt || 1);
    if (wanted !== plane && planeMix < 0.04) plane = wanted;
    shared.uMirrorMix.value.x = plane === 0 && lens ? planeMix : 0;
    shared.uMirrorMix.value.y = plane > 0 && lens ? planeMix : 0;

    shared.uLens.value.set(walker.now.focus, lens ? 1 : 0, 1.25 * walker.fade, t);
    if (lens) {
      lens.blur = walker.now.blur;
      lens.options.exposure = 1.25 * walker.fade;
    }
    viewSides(camera, sides);
    crowds.forEach((c) => c.choose(camera.position, sides, detail));
    const close = Boolean(bottlesFine) && camera.position.z < -1.5;
    if (bottlesFine) bottlesFine.visible = close;
    bottlesCoarse.visible = !close;
  };

  const go = (pose: Pose, seconds: number | undefined, seat: SeatId | null) => {
    if (reducedMotion && seconds === undefined) walker.go(pose, { still: true, sit: Boolean(seat), gate: seat ? SEATS[seat].gate : undefined });
    else walker.go(pose, { seconds, sit: Boolean(seat), gate: seat ? SEATS[seat].gate : undefined, interest: seat ? [SEATS[seat].spot[0], 0.95, SEATS[seat].spot[1]] : undefined });
    invalidate();
  };
  let track = 0;
  const ray = new Vector3();
  const to = new Vector3();
  const api: RestaurantApi = {
    view(name, seconds) {
      sitting = null;
      fixed = null;
      if (SEAT_IDS.includes(name as SeatId)) {
        api.sit(name as SeatId, seconds);
        return;
      }
      fixed = typeof name === 'object' ? name : name === 'room' ? ROOM : name === 'card' ? CARD : HERO;
      go(fixed, seconds, null);
    },
    sit(seat, seconds) {
      fixed = null;
      if (sitting === seat && seconds === undefined) return;
      sitting = seat;
      go(SEATS[seat], seconds, seat);
    },
    stand(seconds) {
      if (!sitting && !fixed) return;
      sitting = null;
      fixed = null;
      go(poseNow(track), seconds, null);
    },
    show(seat) {
      shown = seat;
      invalidate();
    },
    turn(steps) {
      walker.turn(steps);
      invalidate();
    },
    at(x, y) {
      // The table closest to the line of sight, no more than a few hand widths beside it.
      ray.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
      let best: SeatId | null = null;
      let score = 1;
      SEAT_IDS.forEach((id) => {
        if (id === sitting) return;
        const [sx, sz, r] = SEATS[id].spot;
        to.set(sx, id === 'bar' ? 1.15 : 0.8, sz).sub(camera.position);
        const d = to.length();
        const s = (Math.acos(Math.min(1, to.normalize().dot(ray))) * d) / (r * 0.62);
        if (s < score) {
          score = s;
          best = id;
        }
      });
      return best;
    },
    onPick(callback) {
      picked = callback;
    },
    fit(free) {
      walker.raise = Math.min(0.16, Math.max(0, 0.49 - free));
      invalidate();
    },
  };

  return {
    scene,
    camera,
    target: output,
    api,
    setup(r) {
      r.toneMappingExposure = 1;
      r.setClearColor(0x000000, 1);
    },
    resize(width, height, dpr) {
      // The same border between wide and upright as in the text layout and the posters.
      walker.resize(width, height, matchMedia('(max-aspect-ratio: 1/1)').matches);
      lens?.resize(width, height, dpr);
      // Small pictures do with fewer fine models.
      detail = (preview ? 0.8 : quality === 'high' ? 1.25 : quality === 'medium' ? 1 : 0.7) * Math.min(1, Math.max(0.6, (height * dpr) / 900));
      const k = quality === 'high' ? 0.5 : 0.36;
      const w = Math.max(16, Math.round(width * dpr * k)), h = Math.max(16, Math.round(height * dpr * k));
      if (mirrored) mirror.setSize(w, h);
      // Pixels of one metre at a distance of one metre.
      shared.uMirrorMix.value.w = h * 1.35;
    },
    update(dt, t, input) {
      track = input.track;
      update(dt, t, input);
    },
    render() {
      drawMirror();
      if (lens) lens.render(scene, camera);
      else {
        const { outputColorSpace } = renderer;
        renderer.outputColorSpace = LinearSRGBColorSpace; // the same shaders as for a texture, see `output`
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        renderer.outputColorSpace = outputColorSpace;
      }
    },
    tap(x, y) {
      const seat = picked && !preview ? api.at(x, y) : null;
      if (seat) picked!(seat);
    },
    dispose() {
      renderer.domElement.removeEventListener('webglcontextrestored', prepare);
      crowds.forEach((c) => c.dispose());
      disposeDeep(scene);
      disposeDeep(itemModel.scene);
      [roomLight, roomCandle, itemLight, itemCandle, city].forEach((texture) => texture.dispose());
      card.texture.dispose();
      patterns.dispose();
      cube.dispose();
      mirror.dispose();
      lens?.dispose();
    },
  };
}

const plane4 = new Vector4();
const q4 = new Vector4();
const inverse = new Matrix4();

/** Moves the near plane of a mirrored camera onto the mirror (Lengyel), so that nothing below it shows. */
function clipBelow(camera: PerspectiveCamera, height: number): void {
  // Plane y = height in view space, facing up.
  inverse.copy(camera.matrixWorld).transpose();
  plane4.set(0, 1, 0, -height - 0.002).applyMatrix4(inverse);
  const p = camera.projectionMatrix.elements;
  q4.set((Math.sign(plane4.x) + p[8]) / p[0], (Math.sign(plane4.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
  plane4.multiplyScalar(2 / plane4.dot(q4));
  p[2] = plane4.x;
  p[6] = plane4.y;
  p[10] = plane4.z + 1;
  p[14] = plane4.w;
}
