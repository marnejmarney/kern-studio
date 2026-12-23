import { ACESFilmicToneMapping, Color, PerspectiveCamera, Scene, Vector3, type ShaderMaterial } from 'three';
import carUrl from '@/assets/models/automotive/car-b.glb?url';
import carLightUrl from '@/assets/models/automotive/car-b-low.glb?url';
import { Film } from '../core/film';
import { loadModel } from '../core/load';
import { precompile } from '../core/precompile';
import { CameraRig } from '../core/rig';
import { warmStudio } from '../core/studio';
import type { SceneContext, SceneInstance } from '../core/types';
import { clamp, damp, easeInOut, easeOut, lerp, smoothstep } from '../core/util';
import { bakeContact, buildCar, hideUnseen, showAll } from './car';
import { Floor, VOID } from './floor';
import { LIGHTS, LightRig, roomLight } from './lights';
import { CarMaterials, PAINTS, sharedUniforms, writePaint, type PaintName } from './materials';
import { Scan } from './scan';
import { TURN, fitViews, makeViews } from './views';

/** Length of the opening in seconds: an edge, a band of light, the headlamps, the hero shot. */
const OPENING = 5.2;
/** Metres per second in the moving close-up. */
const SPEED = 3.4;
/** Detailing: seconds after the camera has arrived until the light starts to polish, and how long it takes to cross the picture. */
const POLISH = [0.35, 1.5];
/** ... and where the hoop of light enters and leaves that picture (its place along the car). */
const WAVE = [2.6, -3.6];
/** Views that show the whole car in the studio. */
const WHOLE = /^(hero|front|side|rear|opening|card)$/;
/** Views that explain a service. */
const SERVICE = /^(diagnostics|detailing|performance)$/;
/** "diagnostics-still" is the same scene as "diagnostics". */
const kind = (view: string) => view.split('-')[0];

export interface VantaApi {
  /** hero, front, side, rear, wheel, diagnostics, detailing, performance */
  view(name: string, seconds?: number): void;
  /** A hoop of light runs over the car and leaves the new colour behind. */
  paint(name: PaintName, instant?: boolean): void;
  lights(on: boolean): void;
  /** The page has scrolled by this share of the picture's height: in the hero the car leaves together with the texts around it. */
  lift(amount: number): void;
}

export async function create(ctx: SceneContext): Promise<SceneInstance<VantaApi>> {
  const { renderer, quality, reducedMotion } = ctx;
  let { width, height } = ctx;
  const low = quality === 'low';
  const preview = ctx.mode === 'preview';

  // Only strong graphics cards get the full car. It travels while the shaders of the studio are prepared.
  const url = quality === 'high' && !preview ? carUrl : carLightUrl;
  const [file] = await Promise.all([loadModel(url), warmStudio(renderer)]);
  const shared = sharedUniforms(roomLight(renderer));
  const materials = new CarMaterials(shared, !low);
  let colour: PaintName = 'black';
  writePaint(materials.paintA.value, PAINTS[colour]);
  writePaint(materials.paintB.value, PAINTS[colour]);

  const car = buildCar(file.scene, materials, preview);
  shared.uContact.value = bakeContact(renderer, car.root);
  shared.uLow.value.y = car.box.min.z - 0.35;

  const scene = new Scene();
  scene.add(car.root);
  const floor = new Floor(shared, low ? 0 : quality === 'high' ? 14 : 8, 0.5);
  floor.uniforms.uLampL.value.copy(car.headlamps[0]);
  floor.uniforms.uLampR.value.copy(car.headlamps[1]);
  floor.uniforms.uTail.value.set(car.tail.z, car.tail.y, 0, 0);
  scene.add(floor.floor, floor.backdrop);
  const scan = preview ? null : new Scan(shared, car, low);
  if (scan) car.root.add(scan.group);

  const views = makeViews(car);
  const lenses: Record<string, [number, number]> = {};
  const camera = new PerspectiveCamera(21, 1, 0.08, 60);
  const calm = reducedMotion || preview;
  const rig = new CameraRig(camera, views, preview ? 'card' : calm ? 'hero' : 'opening');
  rig.arc = true;
  rig.parallax = preview ? [0.5, 0.12] : [0.24, 0.08];
  rig.drift = reducedMotion ? [0, 0] : [0.09, 0.03];
  const studio = new LightRig(shared, LIGHTS.hero);
  // Thin seams and spokes need more samples than usual.
  const samples = quality === 'high' ? Math.min(8, renderer.capabilities.maxSamples) : 4;
  const film = low ? null : new Film(renderer, { samples, bloom: 0.32, threshold: 1.2, vignette: 0.3, grain: 0.015 });

  // Scratches, dust and water pearls are in shaders of their own, which are compiled in the background once the opening is over.
  const paintwork = (car.parts.get('Paint') ?? []).map((mesh) => {
    const usual = mesh.material as ShaderMaterial;
    return { mesh, usual, care: materials.cared(usual, false), tubes: materials.cared(usual, true) };
  });
  let prepared = false;
  let patience = 1.5; // seconds to wait for them at most
  const prepareCare = () => {
    if (prepared || !paintwork.length) return;
    prepared = true;
    void precompile(renderer, [...new Set(paintwork.flatMap((p) => [p.care, p.tubes]))], paintwork[0].mesh.geometry, film?.output ?? null).then(() => {
      patience = 0;
      ctx.invalidate();
    });
  };

  // A phone may take the graphics away in the background and give them back empty: what was painted once has to be painted again.
  const restore = () => {
    // The shadow is taken from the complete car, standing straight in the middle of the room; the next frame puts it back.
    car.root.position.set(0, 0, 0);
    car.root.rotation.y = 0;
    showAll(car);
    scan?.show(0, 9);
    shared.uEnv.value = roomLight(renderer);
    shared.uContact.value = bakeContact(renderer, car.root);
    if (prepared) {
      prepared = false;
      patience = 1.5;
      prepareCare();
    }
    ctx.invalidate();
  };
  renderer.domElement.addEventListener('webglcontextrestored', restore);

  /* State ---------------------------------------------------------------- */

  let opening = calm ? OPENING : 0;
  let hurry = 1; // the opening runs faster once the visitor takes over
  let started = calm; // the first flight has begun
  let lamps = true;
  let lampOn = calm ? 1 : 0;
  let lampPeak = 0;
  let turn = 0;
  let zero = 0; // drag at the last change of view
  let lastDrag = 0;
  let residual = 0; // turn left over from the last view, unwound during the flight
  let unwind = 1;
  let unwindTime = 1;
  let rise = 0; // how far the page has scrolled, in heights of the picture
  let hold = 1; // 1: the car goes along with the page, 0: it stays (services)
  let holdFrom = 1;
  let wave = 1; // 0..1 while a new colour runs over the car
  let next: PaintName | null = null;
  let scanning = 0;
  let scanTime = 0;
  let speed = 0;
  let travelled = 0;
  let heat = 0;
  let care = 0;
  let careTime = 0; // seconds since the camera has arrived at the paint, negative while it flies
  let crossed = false; // the light has polished what one sees
  let polished = false; // ... and once is enough: who comes back finds the paint glossy
  const target = new Vector3(...views.detailing.look);
  let steer = -0.2;
  let band = 0; // light of the travelling band
  const ahead = new Vector3();

  /** The colour the hoop has left behind becomes the colour it finds next time. */
  const keepPaint = () => materials.paintA.value.forEach((v, i) => v.copy(materials.paintB.value[i]));
  const startWave = (name: PaintName, instant: boolean) => {
    keepPaint();
    writePaint(materials.paintB.value, PAINTS[name]);
    if (instant) keepPaint();
    colour = name;
    wave = instant ? 1 : 0;
  };

  /** The film's first seconds, as light levels over time. */
  const open = (dt: number) => {
    opening = Math.min(OPENING, opening + dt * hurry);
    const t = opening;
    const edge = smoothstep(0.1, 1.1, t);
    const walls = smoothstep(2.4, 4.3, t);
    studio.gain[0] = edge * lerp(0.4, 1, smoothstep(1.8, 3.6, t));
    studio.gain[1] = studio.gain[2] = studio.gain[4] = walls;
    studio.gain[3] = smoothstep(2.2, 4, t);
    studio.room = smoothstep(1.2, 4.4, t) * 0.96 + 0.04 * edge;
    if (!started && t > 0.35) {
      started = true;
      rig.go('hero', 4.4);
    }
  };

  /** The long band of light: once in the opening, then every now and then. */
  const sweep = (time: number) => {
    let p = -1;
    let power = 0;
    if (opening < OPENING) {
      p = (opening - 0.7) / 2.7;
      power = 1;
    } else if (!reducedMotion && WHOLE.test(rig.view)) {
      p = ((time + 2) % 12) / 4.2;
      power = preview ? 0.8 : 0.5;
    }
    const on = p > 0 && p < 1;
    studio.shift[17] = on ? lerp(6.5, -8.5, p * 0.65 + 0.35 * easeInOut(p)) : 0;
    band = on ? 11 * power * smoothstep(0, 0.12, p) * smoothstep(1, 0.86, p) : 0;
  };

  const api: VantaApi = {
    view(name, seconds = 2.2) {
      if (!views[name]) return;
      const time = reducedMotion ? 0 : seconds;
      if (SERVICE.test(kind(name))) prepareCare();
      if (opening < OPENING) hurry = time > 0 ? 4 : 1000;
      if (started && name === rig.view) return;
      started = true;
      rig.go(name, time);
      studio.go(LIGHTS[kind(name)] ?? LIGHTS.hero, time);
      residual = turn - Math.PI * 2 * Math.round(turn / (Math.PI * 2));
      zero = lastDrag;
      unwind = time > 0 ? 0 : 1;
      unwindTime = Math.max(0.01, time);
      holdFrom = hold;
      if (kind(name) === 'diagnostics') scanTime = 0;
      if (kind(name) === 'detailing') {
        careTime = -time;
        polished = crossed || reducedMotion;
      }
      ctx.invalidate();
    },
    paint(name, instant = false) {
      if (!PAINTS[name] || name === (next ?? colour)) return;
      if (opening < OPENING) hurry = Math.max(hurry, 4);
      if (instant || reducedMotion) startWave(name, true);
      else if (wave < 1) next = name;
      else startWave(name, false);
      ctx.invalidate();
    },
    lights(on) {
      if (on && !lamps) lampPeak = 1;
      lamps = on;
      ctx.invalidate();
    },
    lift(amount) {
      rise = clamp(amount, 0, 1.4);
      ctx.invalidate();
    },
  };

  return {
    scene,
    camera,
    setup(r) {
      r.toneMapping = ACESFilmicToneMapping;
      r.toneMappingExposure = 1;
      r.setClearColor(new Color(VOID.x, VOID.y, VOID.z), 1);
    },
    resize(w, h, dpr) {
      width = w;
      height = h;
      fitViews(views, lenses, w, h);
      rig.resize(w, h);
      film?.resize(w, h, dpr);
      floor.resize(w, h, dpr);
    },
    update(dt, time, input) {
      const view = kind(rig.view);
      if (opening < OPENING) {
        // Someone who arrives in the middle of the page does not need the opening.
        if (opening === 0 && input.track > 0.02) hurry = 1000;
        if (input.dragging) hurry = Math.max(hurry, 4);
        open(dt);
        if (opening === OPENING) prepareCare();
      }

      // Turning by hand, plus the slow turn that keeps the reflections alive.
      lastDrag = input.dragX;
      unwind = Math.min(1, unwind + dt / unwindTime);
      const free = input.dragX - zero;
      const limit = TURN[view];
      turn = residual * (1 - easeInOut(unwind)) + (limit ? limit * Math.tanh(free / limit) : free);
      const idle = reducedMotion ? 0 : preview ? Math.sin(time * 0.16) * 0.2 : WHOLE.test(view) ? Math.sin(time * 0.13) * 0.035 : 0;
      const angle = turn + idle;
      car.root.rotation.y = angle;

      // It rolls into its place while the light finds it.
      const roll = -1.5 * (1 - easeOut(clamp(opening / 4.4)));
      car.root.position.set(Math.sin(angle) * roll, 0, Math.cos(angle) * roll);
      speed = damp(speed, view === 'performance' && !reducedMotion ? SPEED : 0, 1.1, dt);
      travelled += speed * dt;
      const spin = (travelled + roll) / car.radius;
      car.wheels.forEach((w) => (w.rotation.x = spin));
      steer = damp(steer, /^(hero|card|opening)$/.test(view) ? -0.2 : view === 'wheel' ? -0.12 : 0, reducedMotion ? 1000 : 2.4, dt);
      car.steer.forEach((k) => (k.rotation.y = steer));
      // On the move the car sits lower on its springs.
      const lowered = smoothstep(0, SPEED, speed);
      car.body.position.y = lowered * (-0.018 + 0.0016 * Math.sin(time * 17) * Math.sin(time * 5.3));
      car.root.updateMatrixWorld();
      shared.uToCar.value.copy(car.root.matrixWorld).invert();
      floor.uniforms.uRoll.value.set(Math.sin(angle) * travelled, Math.cos(angle) * travelled);
      studio.travel = travelled * 2.6;

      rig.pitch = clamp(-input.dragY * 0.4, -0.25, 0.03);
      rig.update(dt, time, input);
      hold = lerp(holdFrom, SERVICE.test(view) ? 0 : 1, easeInOut(unwind));
      if (rise * hold > 0.0005) {
        const at = camera.view?.enabled ? camera.view : null;
        camera.setViewOffset(width, height, at?.offsetX ?? 0, (at?.offsetY ?? 0) + rise * hold * height, width, height);
      }
      camera.getWorldDirection(ahead);
      const flat = Math.hypot(ahead.x, ahead.z) || 1;
      sweep(time);
      studio.update(dt, time, Math.atan2(-ahead.x, -ahead.z));
      for (let i = 0; i < 3; i++) shared.uPl.value[20 + i] += band;
      floor.glow.value.set(ahead.x / flat, ahead.z / flat, studio.back * 1.6, 0);
      floor.uniforms.uGloss.value.set(studio.gloss, studio.floor);

      // The lamps wake from the middle outwards, flare up and calm down.
      const awake = opening > 2.5 && lamps;
      if (awake && lampOn === 0) lampPeak = 1;
      lampOn = reducedMotion ? Number(awake) : clamp(lampOn + (awake ? dt / 0.55 : -dt / 0.3));
      lampPeak = damp(lampPeak, 0, 2.6, dt);
      const lit = easeInOut(lampOn);
      materials.front.uWake.value = materials.rear.uWake.value = lit;
      materials.front.uLamp.value.w = 7 * (1 + 0.9 * lampPeak) * (1 - 0.62 * care);
      materials.rear.uLamp.value.w = 1.5 * (1 + 0.6 * lampPeak);
      floor.uniforms.uBeam.value.w = 1.1 * lit * (1 + 0.8 * lampPeak) * (1 - care);
      floor.uniforms.uTail.value.z = 0.7 * lit * (1 - care);
      materials.cabinGlow.value.setRGB(2.3, 1.85, 1.4).multiplyScalar(lit * (1 - care) * (1 - 0.75 * scanning));

      const hoop = shared.uHoop.value;
      if (wave < 1) {
        // A new colour follows the hoop of light.
        wave = Math.min(1, wave + (dt / 1.9) * (next ? 3 : 1));
        const strength = 7 * smoothstep(0, 0.1, wave) * smoothstep(1, 0.9, wave);
        hoop.set(lerp(7, -7, wave * 0.6 + 0.4 * easeInOut(wave)), 0.42, strength, 2.3);
        if (wave === 1) {
          keepPaint();
          if (next) startWave(next, false);
          next = null;
        }
      } else if (view === 'detailing' || care > 0.001) {
        // Detailing: the same light takes the scratches and the dust with it and leaves water pearls behind.
        const here = view === 'detailing';
        careTime += dt;
        care = reducedMotion ? Number(here) : damp(care, Number(here), here ? 2.4 : 5, dt);
        const [wait, length] = POLISH;
        const p = clamp((careTime - wait) / length);
        // It hurries to the edge of the picture, crosses it calmly and runs out over the rest of the car.
        const at = lerp(7, WAVE[0], smoothstep(-0.6, wait, careTime)) + (WAVE[1] - WAVE[0]) * p - 5.4 * smoothstep(0, 0.7, careTime - wait - length);
        hoop.set(polished ? -9 : at, 0.3, here && !polished && at > -7 ? 5 * smoothstep(-0.3, wait, careTime) : 0, 2.3);
        crossed ||= here && p > 0.7;
      } else {
        hoop.set(-20, 0.3, 0, 2.3);
      }
      // The focus is pulled along with the flight, so that the car stays in the light until the camera has arrived.
      const focus = camera.position.distanceTo(target);
      materials.care.value.set(polished ? 0 : care, care, care, focus);
      if (care > 0.001) patience -= dt;
      const shader = care <= 0.001 || patience > 0 ? 'usual' : studio.sheet ? 'tubes' : 'care';
      for (const p of paintwork) p.mesh.material = p[shader];
      shared.uNear.value.set(1.5 * care, focus + 0.25);

      // Diagnostics: down to the tail, back to the middle, then to and fro.
      const wanted_ = Number(view === 'diagnostics');
      if (scan && (wanted_ || scanning > 0.001)) {
        scanTime += dt;
        // Where frames are drawn on demand only, the pane needs a little longer than usual to come to rest in the middle.
        if (wanted_ && scanTime < 2) ctx.invalidate();
        const nose = car.box.max.z + 0.25;
        const tail = car.box.min.z - 0.15;
        const there = lerp(nose, tail, easeInOut(clamp((scanTime - 0.9) / 3.2)));
        const rest = 0.05 + Math.sin(Math.max(0, scanTime - 6.8) * 0.45) * 0.55;
        const z = reducedMotion || view !== rig.view ? 0.05 : lerp(there, rest, easeInOut(clamp((scanTime - 4.2) / 2.6)));
        scanning = reducedMotion ? wanted_ : damp(scanning, wanted_, wanted_ ? 3 : 5, dt);
        // On leaving, the bodywork closes again from the plane forwards.
        const at = wanted_ ? z : lerp(nose + 0.2, shared.uScan.value.x, Math.exp(-4 * dt));
        // Over the tail the pane dissolves, or it would run into the texts beside the car.
        scan.show(scanning, at, smoothstep(tail + 0.55, tail + 1.3, at));
      }
      const eye = ahead.copy(camera.position).applyMatrix4(shared.uToCar.value).x;
      hideUnseen(car, eye, shared.uScan.value.y > 0 ? shared.uScan.value.x : Infinity);

      heat = damp(heat, Number(view === 'performance'), reducedMotion ? 1000 : 1.4, dt);
      materials.heat.value.z = 1.5 * heat;
      materials.heat.value.w = heat;
      materials.caliperGlow.value.setRGB(0.035 * heat, 0.014 * heat, 0.003 * heat);
    },
    render() {
      // Over the paint floor and walls have gone dark, so they need not be drawn, nor what they reflect.
      const room = care < 0.985;
      floor.floor.visible = floor.backdrop.visible = room;
      if (room) floor.render(renderer, scene, camera);
      if (film) film.render(scene, camera);
      else renderer.render(scene, camera);
    },
    target: film?.output,
    dispose() {
      renderer.domElement.removeEventListener('webglcontextrestored', restore);
      film?.dispose();
      floor.dispose();
      scan?.dispose();
      materials.dispose();
      shared.uEnv.value.dispose();
      shared.uContact.value?.dispose();
      car.parts.forEach((list) => list.forEach((m) => m.geometry.dispose()));
    },
    api,
  };
}
