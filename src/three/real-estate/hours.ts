import { Color, Vector3, Vector4 } from 'three';
import { clamp, lerp, smooth } from '../core/util';

/**
 * The light of the day as key frames. Sky, haze and hills are written as they
 * look on the screen (#f4f4f4 is the paper of the page); sun, ambient light
 * and lamps are light: 1 on a white wall is a bright white.
 */
type Light = readonly [number, number, number];
const NONE: Light = [0, 0, 0];

interface Key {
  h: number;
  zenith: string;
  horizon: string;
  glow: string;
  /** Strength, width and fall-off with height of the glow around the sun. */
  glowShape: [number, number, number];
  hill: string;
  /** Air density, valley mist, height of the mist. */
  haze: [number, number, number];
  /** Clearness of the air over the valley, mist on its floor, how much of the glow the mist takes. */
  veil: [number, number, number];
  /** Sun in the morning, at noon and in the evening, then the light of the sky. */
  sun: Light;
  noon: Light;
  low: Light;
  sky: Light;
  /** Living floor, upper floor, garden, fire and pool. */
  lamps: [number, number, number, number];
  city: number;
  stars: number;
  bloom: number;
  vignette: number;
}

const DAY: Key[] = [
  {
    h: 7.33,
    zenith: '#b9cad8', horizon: '#f3eee6', glow: '#f7f1e8', glowShape: [0.9, 1.3, 1.6], hill: '#76857a',
    haze: [0.0034, 0.9, -5.8], veil: [0.62, 0.74, 1],
    sun: [2.05, 1.66, 1.2], noon: NONE, low: NONE, sky: [0.44, 0.5, 0.6],
    lamps: [0.2, 0.16, 0, 0.1], city: 0, stars: 0, bloom: 0, vignette: 0,
  },
  {
    h: 9.4,
    zenith: '#9fbad2', horizon: '#eceeec', glow: '#f3f1ea', glowShape: [0.9, 1.8, 2], hill: '#6c7d6c',
    haze: [0.0026, 0.45, -6.6], veil: [0.95, 0.45, 0.8],
    sun: [2.15, 1.86, 1.5], noon: NONE, low: NONE, sky: [0.46, 0.55, 0.68],
    lamps: [0, 0, 0, 0.05], city: 0, stars: 0, bloom: 0, vignette: 0.04,
  },
  {
    h: 13,
    zenith: '#7fa6c9', horizon: '#dbe6ea', glow: '#e9eeec', glowShape: [0.8, 2.4, 2.6], hill: '#64775f',
    haze: [0.0017, 0.16, -8], veil: [1.5, 0.05, 0.4],
    sun: NONE, noon: [2.25, 2.06, 1.78], low: NONE, sky: [0.46, 0.57, 0.72],
    lamps: [0, 0, 0, 0.05], city: 0, stars: 0, bloom: 0, vignette: 0.05,
  },
  {
    h: 16.8,
    zenith: '#8fafcb', horizon: '#e6e3d8', glow: '#f3e6cc', glowShape: [0.9, 2.4, 2.8], hill: '#6b7861',
    haze: [0.0022, 0.24, -7.5], veil: [1.3, 0.1, 0.4],
    sun: NONE, noon: [0.2, 0.17, 0.13], low: [1.95, 1.5, 0.98], sky: [0.47, 0.53, 0.63],
    lamps: [0.04, 0.02, 0, 0.12], city: 0, stars: 0, bloom: 0.03, vignette: 0.08,
  },
  {
    h: 19.2,
    zenith: '#8ba2bb', horizon: '#ecd3b3', glow: '#ffd79c', glowShape: [1.1, 2.6, 3.4], hill: '#6a6d61',
    haze: [0.0031, 0.36, -6.8], veil: [1.05, 0.2, 0.42],
    sun: NONE, noon: NONE, low: [2.45, 1.45, 0.7], sky: [0.39, 0.42, 0.5],
    lamps: [0.5, 0.2, 0.05, 0.5], city: 0.05, stars: 0, bloom: 0.12, vignette: 0.12,
  },
  {
    h: 20.35,
    zenith: '#40587c', horizon: '#b9a7a6', glow: '#f6a765', glowShape: [1.05, 5, 6.2], hill: '#3a4150',
    haze: [0.0018, 0.13, -7], veil: [1.2, 0.18, 0.2],
    sun: NONE, noon: NONE, low: [0.12, 0.055, 0.026], sky: [0.15, 0.165, 0.2],
    lamps: [1.15, 0.7, 0.55, 0.9], city: 0.5, stars: 0, bloom: 0.3, vignette: 0.2,
  },
  {
    h: 20.95,
    zenith: '#14274c', horizon: '#6c86ab', glow: '#efa871', glowShape: [0.92, 7, 8.5], hill: '#1a2333',
    haze: [0.001, 0.05, -7.2], veil: [1.3, 0.12, 0.1],
    sun: NONE, noon: NONE, low: NONE, sky: [0.062, 0.076, 0.104],
    lamps: [1.3, 0.9, 0.85, 1], city: 1, stars: 0.1, bloom: 0.42, vignette: 0.28,
  },
  {
    h: 22.6,
    zenith: '#050a15', horizon: '#141f34', glow: '#28324a', glowShape: [0.6, 4, 6], hill: '#080c14',
    haze: [0.001, 0.08, -7.2], veil: [1.5, 0.05, 0.2],
    sun: NONE, noon: NONE, low: NONE, sky: [0.0115, 0.015, 0.025],
    lamps: [1.1, 0.75, 0.85, 1], city: 1, stars: 1, bloom: 0.46, vignette: 0.36,
  },
];

/** Up to this hour the light of the first download is enough. */
export const EARLY_HOUR = 9.4;
export const FIRST_HOUR = DAY[0].h;
export const LAST_HOUR = DAY[DAY.length - 1].h;
export const NAMED_HOURS = { morning: DAY[0].h, dusk: DAY[6].h, night: DAY[7].h } as const;

const linear = (hex: string) => new Color(hex); // three converts to linear by itself
const COLORS = DAY.map((k) => ({ zenith: linear(k.zenith), horizon: linear(k.horizon), glow: linear(k.glow), hill: linear(k.hill) }));

const WARM = [1.0, 0.62, 0.33];
const LAMP_GAIN = { in: 1.55, up: 1.25, out: 1.1, fx: 1.6 };

/** All uniforms that depend on the hour. Every material shares these very objects. */
export const dayUniforms = () => ({
  uZenith: { value: new Color() },
  uHorizon: { value: new Color() },
  uGlow: { value: new Color() },
  uHill: { value: new Color() },
  uCity: { value: new Color() },
  uGlowDir: { value: new Vector4(-1, 0, 2, 2) },
  uGlowAmount: { value: 1 },
  uVeil: { value: new Vector3(1, 0, 1) },
  uHaze: { value: new Vector3() },
  uSun: { value: new Color() },
  uNoon: { value: new Color() },
  uLow: { value: new Color() },
  uSky: { value: new Color() },
  uIn: { value: new Color() },
  uUp: { value: new Color() },
  uOut: { value: new Color() },
  uFx: { value: new Color() },
  uLamps: { value: new Vector4() },
  uStars: { value: 0 },
});
export type DayUniforms = ReturnType<typeof dayUniforms>;

export interface Mood {
  bloom: number;
  vignette: number;
}

/** Fills the uniforms for a time of day between FIRST_HOUR and LAST_HOUR. */
export function setHour(u: DayUniforms, hour: number, peaks: Record<string, number>, out: Mood): Mood {
  const h = clamp(hour, FIRST_HOUR, LAST_HOUR);
  let i = 0;
  while (i < DAY.length - 2 && h > DAY[i + 1].h) i += 1;
  const a = DAY[i];
  const b = DAY[i + 1];
  const t = smooth(clamp((h - a.h) / (b.h - a.h)));
  const mix = (x: number, y: number) => lerp(x, y, t);
  // dark values blend by ratio, otherwise the blue hour would arrive too late
  const fade = (x: number, y: number) => (x > 0 && y > 0 ? Math.exp(lerp(Math.log(x), Math.log(y), t)) : lerp(x, y, t));
  u.uZenith.value.lerpColors(COLORS[i].zenith, COLORS[i + 1].zenith, t);
  u.uHorizon.value.lerpColors(COLORS[i].horizon, COLORS[i + 1].horizon, t);
  u.uGlow.value.lerpColors(COLORS[i].glow, COLORS[i + 1].glow, t);
  u.uHill.value.lerpColors(COLORS[i].hill, COLORS[i + 1].hill, t);
  u.uGlowAmount.value = mix(a.glowShape[0], b.glowShape[0]);
  u.uGlowDir.value.set(-0.94, 0.34, mix(a.glowShape[1], b.glowShape[1]), mix(a.glowShape[2], b.glowShape[2]));
  u.uHaze.value.set(mix(a.haze[0], b.haze[0]), mix(a.haze[1], b.haze[1]), mix(a.haze[2], b.haze[2]));
  u.uVeil.value.set(mix(a.veil[0], b.veil[0]), mix(a.veil[1], b.veil[1]), mix(a.veil[2], b.veil[2]));
  const light = (color: Color, x: Light, y: Light, gain: number) =>
    color.setRGB(fade(x[0], y[0]) * gain, fade(x[1], y[1]) * gain, fade(x[2], y[2]) * gain);
  light(u.uSun.value, a.sun, b.sun, peaks.sunm);
  light(u.uNoon.value, a.noon, b.noon, peaks.sunn ?? 1);
  light(u.uLow.value, a.low, b.low, peaks.sune);
  light(u.uSky.value, a.sky, b.sky, peaks.sky);
  const lamp = (color: Color, n: number, gain: number, tint: readonly number[]) => {
    const on = mix(a.lamps[n], b.lamps[n]);
    color.setRGB(tint[0] * on * gain, tint[1] * on * gain, tint[2] * on * gain);
    return on;
  };
  u.uLamps.value.set(
    lamp(u.uIn.value, 0, peaks.in * LAMP_GAIN.in, WARM),
    lamp(u.uUp.value, 1, peaks.up * LAMP_GAIN.up * 2.2, WARM),
    lamp(u.uOut.value, 2, peaks.out * LAMP_GAIN.out, WARM),
    lamp(u.uFx.value, 3, peaks.fx * LAMP_GAIN.fx, [1, 0.5, 0.18]),
  );
  const city = mix(a.city, b.city);
  u.uCity.value.setRGB(2.6 * city, 1.65 * city, 0.8 * city);
  u.uStars.value = mix(a.stars, b.stars);
  out.bloom = mix(a.bloom, b.bloom);
  out.vignette = mix(a.vignette, b.vignette);
  return out;
}
