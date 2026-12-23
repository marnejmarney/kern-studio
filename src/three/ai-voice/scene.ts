import { ACESFilmicToneMapping, Color, PerspectiveCamera, Plane, Raycaster, Scene, Vector2, Vector3 } from 'three';
import { Film } from '../core/film';
import { CameraRig, type V3, type View } from '../core/rig';
import { studioEnvironment, warmStudio, type Softbox } from '../core/studio';
import type { SceneContext, SceneInstance, StageInput } from '../core/types';
import { clamp, damp, lerp, smoothstep } from '../core/util';
import { Director, type CallState, type DemoLine, type Step } from './director';
import { Field, Ripples, VoiceMap } from './field';
import { BANDS } from './glsl';
import { Handset } from './handset';
import { Phone } from './phone';

export type { CallState, DemoLine } from './director';

export interface VoiceApi {
  /** Camera: 'hero' beside the headline, 'demo' next to the call panel. */
  view(name: string, seconds?: number): void;
  /** 0 = hero, 1 = demo; follows the scroll. */
  travel(progress: number): void;
  /** Tall layout: the phone stands in the middle, and in the demo view only this part of the stage
      (from its lower edge) is visible. 1 = wide layout with the phone on the right. */
  dock(part: number): void;
  /** A whole call: rings, somebody asks, the assistant answers, hangs up. */
  ring(): void;
  /** One call after the other with long rests between them. */
  loop(): void;
  /** Rings until the simulated call starts. */
  alarm(): void;
  /** Hangs up and waits. */
  rest(): void;
  /** Acts out the simulated call of the page (event "ai-demo"). */
  follow(line: DemoLine): void;
  /** Reports every change of state; returns the current one. */
  watch(listener: (state: CallState) => void): CallState;
  /** Length of the running call. */
  seconds(): number;
  /** Called when the visitor taps the phone; without it the phone rings. */
  onTap?: () => void;
  /** For pictures and tests. */
  pose(state: CallState): void;
  point(at: [number, number]): void;
}

/** The camera stands to the right of the phone, so that the dial looks towards the text on the left. */
const AZIMUTH = 0.45;
/** Between the foot and the floating handset. */
const LOOK: V3 = [0, 0.112, 0];
/** Height of the phone with the handset up, as part of the picture, seen from one metre. */
const TALL = 0.555;
/** Tall layout: distance of the camera and where the foot stands, as part of the picture from above. */
const TALL_DIST = 1.35;
const TALL_FOOT = 0.87;

const ASK = 'Dobrý den, máte dnes večer volný stůl pro čtyři?';
const ANSWER = 'Ano, v sedm hodin máme volný stůl u okna. Na jaké jméno ho mám zapsat?';
const CALL: Step[] = [
  { state: 'ringing', length: 2.2 },
  { state: 'answered', length: 0.8 },
  { state: 'listening', text: ASK },
  { state: 'speaking', text: ANSWER },
  { state: 'ended', length: 3.2 },
];
const CARD: Step[] = [
  { state: 'idle', length: 1.3 },
  { state: 'ringing', length: 1.45 },
  { state: 'answered', length: 0.7 },
  { state: 'speaking', text: 'Ano, v sedm hodin máme volný stůl u okna.', length: 3.9 },
  { state: 'ended', length: 2.7 },
];

/** Background of the page (--k-black). */
const PAGE = new Color('#0b0a09');

const orbit = (azimuth: number, elevation: number, distance: number, look: V3): V3 => [
  look[0] + Math.sin(azimuth) * Math.cos(elevation) * distance,
  look[1] + Math.sin(elevation) * distance,
  look[2] + Math.cos(azimuth) * Math.cos(elevation) * distance,
];

/** Lets the page answer the visitor between two heavier pieces of work. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve));

export async function create(ctx: SceneContext): Promise<SceneInstance<VoiceApi>> {
  const { renderer, quality, reducedMotion } = ctx;
  const preview = ctx.mode === 'preview';
  const direct = quality === 'low';

  const scene = new Scene();
  const camera = new PerspectiveCamera(24, ctx.width / ctx.height, 0.08, 8);
  const black = new Color(0.0124, 0.0115, 0.0109); // comes out of the tone mapping as the page's own black
  const ahead = new Vector2(-Math.sin(AZIMUTH), -Math.cos(AZIMUTH));

  // ---- the table and its voice
  await breathe();
  const voice = new VoiceMap();
  const ripples = new Ripples();
  const field = new Field(voice, ripples, {
    spacing: preview ? 0.0125 : { high: 0.0084, medium: 0.0091, low: 0.0114 }[quality],
    radius: preview ? 0.0017 : { high: 0.00115, medium: 0.00122, low: 0.0015 }[quality],
    camera: ahead.clone().negate(),
    direct,
    black,
  });
  scene.add(field.pins, field.floor);

  // ---- the phone
  const phone = new Phone(field.uniforms);
  await Promise.all([phone.load(preview || quality !== 'high'), warmStudio(renderer)]);
  scene.add(phone.root);
  const handset = new Handset(phone.handset);

  // ---- light: one long soft strip behind, a weak side, a warm accent low on the right
  const side: V3 = [Math.cos(AZIMUTH), 0, -Math.sin(AZIMUTH)];
  const at = (right: number, up: number, away: number): V3 => [side[0] * right + ahead.x * away, up, side[2] * right + ahead.y * away];
  const boxes: Softbox[] = [
    { pos: at(0.1, 1.95, 1.45), size: [3.6, 0.4], power: 30, feather: 0.45 },
    { pos: at(-2.2, 0.95, 0.5), size: [0.5, 2.0], power: 17, feather: 0.7 },
    { pos: at(-1.35, 2.1, -0.75), size: [1.2, 1.1], power: 4.2, feather: 1 },
    { pos: at(1.9, 0.3, -0.7), size: [1.3, 0.3], color: '#ffa85a', power: 9, feather: 0.8 },
  ];
  const light = () => studioEnvironment(renderer, boxes, { ground: '#020202', horizon: '#050505', sky: '#040404', size: direct ? 128 : 256, position: [0, 0.08, 0] });
  let environment = light();
  scene.environment = environment;
  // Phones may take the graphics memory away in the background; the reflections were painted there.
  const relight = () => {
    environment = scene.environment = light();
    ctx.invalidate();
  };
  renderer.domElement.addEventListener('webglcontextrestored', relight);
  await breathe();

  // ---- camera
  const close = (azimuth: number, elevation: number, distance: number, look: V3): View => ({ pos: orbit(azimuth, elevation, distance, look), look, fov: 24 });
  const views: Record<string, View> = {
    hero: close(AZIMUTH, 0.37, 1, LOOK),
    demo: close(AZIMUTH, 0.4, 1.5, LOOK),
    dial: close(0.3, 0.6, 0.34, [0, 0.03, 0.03]),
    saddle: close(0.5, 0.55, 0.4, [0, 0.05, -0.01]),
    ear: close(0.45, 0.2, 0.45, [0.05, 0.2, 0]),
    pins: close(0.45, 0.3, 0.5, [0.1, 0.02, 0.15]),
  };
  const rig = new CameraRig(camera, views, 'hero');
  rig.parallax = preview ? [0.05, 0.02] : [0.035, 0.018];
  rig.drift = reducedMotion ? [0, 0] : [0.006, 0.004];
  let wanted = 0;
  let travelled = -1; // -1: named views, otherwise the way from the hero to the demo
  let docked = ctx.width < ctx.height ? 0.42 : 1;

  /** x and y: middle of the phone, measured from the middle of the picture in heights of the picture. */
  const place = (view: View, azimuth: number, elevation: number, distance: number, x: number, y: number) => {
    view.pos = orbit(azimuth, elevation, distance, LOOK);
    view.shift = [x, y];
    view.portrait = { shift: [x, y] };
  };
  const frame = (width: number, height: number) => {
    const aspect = width / height;
    const { hero, demo } = views;
    if (preview) {
      place(hero, AZIMUTH, 0.36, 1.13, aspect * 0.235, -0.05);
    } else if (docked >= 1) {
      // Measured from the right edge, like the still image (2:1, cropped on the left).
      const zoom = Math.max(1, aspect / 2);
      const low = 1 - smoothstep(400, 560, height); // a phone on its side: room for the words below
      place(hero, AZIMUTH, 0.37, (1.08 + 0.14 * low) / zoom, aspect / 2 - 0.34 * zoom, -0.053 * zoom + 0.127 * low);
      place(demo, AZIMUTH * 0.8, 0.4, lerp(1.5, 1.2, smoothstep(1.75, 2.15, aspect)), aspect / 2 - Math.min(0.27, 0.19 * aspect), -0.02);
    } else {
      // Like the still image (3:4), which covers the stage.
      const zoom = Math.max(1, aspect / 0.75);
      place(hero, AZIMUTH, 0.37, TALL_DIST / zoom, 0, -(TALL_FOOT - TALL / 2 / TALL_DIST - 0.5) * zoom);
      // Between the words at the lower edge and the header
      place(demo, AZIMUTH, 0.37, Math.max(1.16, TALL / (docked * 0.76)), 0, -(0.5 - docked * 0.59));
    }
  };

  // ---- the call
  const director = new Director();
  let listener: ((state: CallState) => void) | undefined;
  director.onChange = (state) => {
    listener?.(state);
    ctx.invalidate();
  };
  const loop = () => {
    const call = preview ? CARD : [{ state: 'idle', length: 5.5 } as Step, ...CALL];
    director.play(director.lifted ? [{ state: 'ended', length: 3.2 }, ...call] : call, loop);
  };

  handset.onLand = (speed) => {
    director.bump(Math.min(1, speed * 0.6));
    if (!preview) ripples.poke(0, 0, -0.22 * Math.min(1, speed), 0.07);
  };

  // What is heard in each direction; the vowel decides the pattern.
  const shape = { ai: new Float32Array(BANDS).fill(0.6), caller: new Float32Array(BANDS).fill(0.6) };
  const hear = (time: number, line: Float32Array) => {
    (['ai', 'caller'] as const).forEach((who, channel) => {
      const { level, tone, index } = director.voice(who, time);
      const petals = 2 + Math.round(tone * 3);
      const phase = index * 2.4 + channel * 1.3;
      const now = shape[who];
      for (let i = 0; i < BANDS; i++) {
        const a = (i / BANDS) * Math.PI * 2;
        const want = 0.56 + 0.28 * Math.cos(petals * a + phase) + 0.2 * Math.cos((petals + 3) * a - phase * 1.7);
        now[i] += (want - now[i]) * 0.3;
        line[i * 4 + channel] = level * now[i];
      }
    });
    const bell = director.bell(time) * 0.8 + director.thud(time);
    for (let i = 0; i < BANDS; i++) line[i * 4 + 2] = bell;
  };

  // ---- pointer on the table
  const ray = new Raycaster();
  const table = new Plane(new Vector3(0, 1, 0), -0.018);
  const hit = new Vector3();
  const last = new Vector2(9, 9);
  const aim = new Vector2();
  let touching = 0;
  let pressed = 0;
  const onTable = (x: number, y: number): boolean => {
    ray.setFromCamera(aim.set(x, y), camera);
    return ray.ray.intersectPlane(table, hit) !== null && hit.length() < 0.75;
  };
  const canvas = renderer.domElement;
  const onPointer = (event: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width || event.clientY < r.top || event.clientY > r.bottom) return;
    if ((event.target as Element | null)?.closest?.('a, button, [data-ai-demo]')) return;
    if (!onTable(((event.clientX - r.left) / r.width) * 2 - 1, 1 - ((event.clientY - r.top) / r.height) * 2)) return;
    const speed = touching ? Math.min(0.05, Math.hypot(hit.x - last.x, hit.z - last.y)) : 0;
    touching = 0.5;
    last.set(hit.x, hit.z);
    if (speed > 0.0004) ripples.poke(hit.x, hit.z, speed * 5, 0.02);
    ctx.invalidate();
  };
  if (!preview && !reducedMotion) window.addEventListener('pointermove', onPointer, { passive: true });

  const film = direct
    ? null
    : new Film(renderer, { bloom: 0.42, threshold: 0.85, levels: quality === 'high' ? 5 : 4, vignette: 0, grain: 0.016, samples: 4 });

  // ---- everything that moves
  const gold = new Color('#ffb765');
  const white = new Color('#e8edf8');
  const { uniforms } = phone;
  let time = 0;
  let near = 0; // how loud the assistant is, softened
  let far = 0; // and the caller
  let lamp = 0;
  let warm = 1;
  let height = ctx.height;

  const advance = (dt: number) => {
    time += dt;
    director.update(dt);
    const { state } = director;
    const caller = state === 'listening';
    const now = director.voice(caller ? 'caller' : 'ai');
    const { level } = now;
    handset.update(dt, time, director.lifted, now, director.bell() * (preview ? 1.7 : 1), state === 'paused');
    phone.settle(handset.gap);
    uniforms.uOpen.value.x = smoothstep(0, 0.07, handset.gap);
    uniforms.uOpen.value.y = smoothstep(0, 0.1, handset.gap);
    voice.advance(director.time, hear);
    ripples.update(dt);

    near = damp(near, caller ? 0 : level, 9, dt);
    far = damp(far, caller ? level : 0, 7, dt);
    uniforms.uNear.value.x = near * 0.5;
    uniforms.uNear.value.y = far * 0.4;

    const glow = { idle: 0.16 + 0.1 * Math.sin(time * 1.3), ringing: 0.1 + director.bell() * 1.7, ended: 0.12, paused: 0.4 }[state as string] ?? 0.55 + level * 0.8;
    lamp = damp(lamp, glow, state === 'ringing' ? 26 : 8, dt);
    warm = damp(warm, caller ? 0 : 1, 6, dt);
    uniforms.uDial.value.set(director.seconds > 0 ? Math.floor(director.seconds % 60) + 1 : 0, near + far, lamp, 0);
    uniforms.uDialColor.value.copy(white).lerp(gold, warm);

    // The pins rise to the finger and let go slowly.
    touching = Math.max(0, touching - dt * 0.45);
    pressed = damp(pressed, touching > 0 ? 1 : 0, touching > 0 ? 9 : 3, dt);
    const p = field.uniforms.uPointer.value as Vector3;
    p.x = damp(p.x, last.x, 14, dt);
    p.y = damp(p.y, last.y, 14, dt);
    p.z = pressed * 0.016;
    field.uniforms.uTime.value = time;
  };
  const run = (seconds: number) => {
    for (let i = Math.round(seconds * 60); i > 0; i--) advance(1 / 60);
  };
  /** Visitors who asked for less movement see one finished picture per state. */
  const still = () => {
    if (reducedMotion) run(1.9);
    ctx.invalidate();
  };

  // The first picture is the still image of the page: in the air, in the middle of a sentence.
  const BEFORE = 2.15;
  director.time = -BEFORE;
  director.seconds = 14 - BEFORE;
  voice.rewind(-BEFORE);
  handset.jump(1);
  if (reducedMotion) director.play([{ state: 'speaking', text: ANSWER, length: 1e9 }]);
  else director.play([{ state: 'speaking', text: ANSWER }, { state: 'ended', length: 3.2 }], loop);
  run(BEFORE);
  time = 0;

  const api: VoiceApi = {
    view(name, seconds = 1.6) {
      travelled = -1;
      rig.go(name, reducedMotion ? 0 : seconds);
      ctx.invalidate();
    },
    travel(progress) {
      wanted = clamp(progress);
      if (travelled < 0) travelled = wanted;
    },
    dock(part) {
      if (Math.abs(part - docked) < 0.002) return;
      docked = part;
      instance.resize(size[0], size[1], size[2]);
    },
    ring() {
      if (reducedMotion) {
        director.clear();
        if (director.lifted) director.set('idle');
        else director.play([{ state: 'speaking', text: ANSWER, length: 1e9 }]);
        still();
      } else director.play(CALL, loop);
    },
    loop() {
      if (!reducedMotion) loop();
    },
    alarm() {
      if (!reducedMotion) director.alarm();
    },
    rest() {
      if (reducedMotion) {
        director.clear();
        director.set('idle');
        still();
      } else director.rest();
    },
    follow(line) {
      director.follow(line, reducedMotion);
      still();
    },
    watch(next) {
      listener = next;
      return director.state;
    },
    seconds: () => director.seconds,
    pose(state) {
      const text = { listening: ASK, speaking: ANSWER }[state as string];
      director.play([{ state, text, length: text ? undefined : 1e9 }, { state: 'answered', length: 1e9 }]);
      still();
    },
    point([x, y]) {
      if (!onTable(x, y)) return;
      last.set(hit.x, hit.z);
      touching = 9;
    },
  };

  let size: [number, number, number] = [ctx.width, ctx.height, 1];
  const instance: SceneInstance<VoiceApi> = {
    scene,
    camera,
    setup(r) {
      r.toneMapping = ACESFilmicToneMapping;
      r.toneMappingExposure = 1;
      r.setClearColor(direct ? PAGE : black, 1); // the clear colour itself is never tone mapped
    },
    target: film?.output,
    resize(w, h, dpr) {
      size = [w, h, dpr];
      height = h * dpr;
      frame(w, h);
      rig.resize(w, h);
      film?.resize(w, h, dpr);
    },
    update(dt, _time, input: StageInput) {
      if (!reducedMotion) advance(dt);
      if (travelled >= 0) {
        travelled = reducedMotion ? wanted : damp(travelled, wanted, 9, dt);
        rig.scrub(['hero', 'demo'], travelled, (t) => t * t * (3 - 2 * t));
      }
      rig.yaw = preview ? 0 : -0.8 * Math.tanh(input.dragX / 0.8);
      rig.update(dt, time, input);
      field.uniforms.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
    },
    render() {
      if (film) film.render(scene, camera);
      else renderer.render(scene, camera);
    },
    tap(x, y) {
      if (preview) return;
      ray.setFromCamera(aim.set(x, y), camera);
      if (ray.intersectObject(phone.root, true).length) (api.onTap ?? api.ring)();
      else if (onTable(x, y)) ripples.poke(hit.x, hit.z, 0.55, 0.026);
    },
    dispose() {
      window.removeEventListener('pointermove', onPointer);
      renderer.domElement.removeEventListener('webglcontextrestored', relight);
      phone.dispose();
      field.dispose();
      voice.texture.dispose();
      ripples.texture.dispose();
      environment.dispose();
      film?.dispose();
    },
    api,
  };
  return instance;
}
