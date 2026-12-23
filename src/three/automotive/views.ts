import type { V3, View } from '../core/rig';
import { clamp } from '../core/util';
import { heightAt, type Car } from './car';

/**
 * Camera places. The car stands at the origin, nose towards +Z, its left side
 * towards +X. Long lenses and a low camera, as in a car advertisement.
 */
const orbit = (degrees: number, distance: number, height: number, look: V3): V3 => {
  const a = (degrees * Math.PI) / 180;
  return [look[0] + Math.sin(a) * distance, height, look[2] + Math.cos(a) * distance];
};

const MIDDLE: V3 = [0, 0.6, 0];

/** Close-ups are measured from the car itself, so that another model file fits as well. */
export function makeViews(car: Car): Record<string, View> {
  const hub = car.hubs[0] ?? { x: 0.84, y: 0.36, z: 1.37 };
  const wheel: V3 = [hub.x, hub.y + 0.03, hub.z];
  const bonnet = heightAt(car, 0.35, hub.z);
  const views: Record<string, View> = {
    // The hero shot and the walk around the car. On a phone the whole car fits into the width with
    // 12 px of air on both sides, even at the far end of its slow idle turn (measured at 390 x 844).
    hero: {
      pos: orbit(38, 10.6, 1.12, MIDDLE),
      look: MIDDLE,
      fov: 20.4,
      shift: [0.23, -0.13],
      portrait: { pos: orbit(27, 13, 1.35, MIDDLE), fov: 35.3, shift: [0.013, 0.19] },
    },
    front: { pos: orbit(8, 10.4, 0.86, MIDDLE), look: MIDDLE, fov: 16, shift: [0.27, -0.13], portrait: { fov: 32.4, shift: [0.03, 0.19] } },
    side: { pos: orbit(90, 12.5, 0.95, MIDDLE), look: MIDDLE, fov: 21.5, shift: [0.17, -0.15], portrait: { pos: orbit(90, 14, 1.1, MIDDLE), fov: 43, shift: [-0.006, 0.19] } },
    rear: { pos: orbit(147, 10.6, 1.2, MIDDLE), look: MIDDLE, fov: 21.8, shift: [0.21, -0.15], portrait: { pos: orbit(153, 13, 1.35, MIDDLE), fov: 35.8, shift: [-0.031, 0.19] } },
    wheel: { pos: [hub.x + 3.5, 0.66, hub.z + 2.6], look: wheel, fov: 17, shift: [0.22, -0.12], portrait: { fov: 24, shift: [0, 0.19] } },

    // One view for every service
    diagnostics: {
      pos: orbit(52, 12, 2.7, MIDDLE),
      look: MIDDLE,
      fov: 25.5,
      shift: [-0.335, 0.02],
      // On a tall screen from higher up: engine, shaft and seats lie one above the other.
      portrait: { pos: orbit(30, 10.4, 7.2, MIDDLE), fov: 34.5, shift: [0.012, 0.185] },
    },
    // Over the edge of the bonnet: seam, headlamp and the bend of the paint show where we are.
    detailing: {
      pos: [0.85, bonnet + 0.215, hub.z + 1.31],
      look: [0.64, bonnet - 0.095, hub.z + 0.47],
      fov: 27,
      shift: [-0.38, 0],
      portrait: { look: [0.55, bonnet - 0.115, hub.z + 0.53], fov: 45, shift: [0, 0.225] },
    },
    performance: {
      pos: [hub.x + 2.7, 0.42, hub.z + 2.5],
      look: [wheel[0], wheel[1] + 0.06, wheel[2] - 0.1],
      fov: 21,
      shift: [-0.3, 0],
      portrait: { fov: 27, shift: [0, 0.155] },
    },

    // Where the first flight begins, and the card on the homepage
    opening: { pos: orbit(56, 9.2, 0.92, [0, 0.72, 0.5]), look: [0, 0.72, 0.5], fov: 17, shift: [0.12, -0.1], portrait: { fov: 27, shift: [0, 0.19] } },
    card: { pos: orbit(35, 10.8, 1.05, MIDDLE), look: MIDDLE, fov: 18.2, shift: [0.185, -0.2], portrait: { fov: 27, shift: [0, -0.1] } },
  };
  // The same three pictures without room for a list beside them (still images), so a little closer.
  for (const [name, closer] of [['diagnostics', 0.68], ['detailing', 0.94], ['performance', 0.94]] as const) {
    const { pos, look, fov = 25 } = views[name];
    views[`${name}-still`] = { pos, look, fov: fov * closer };
  }
  return views;
}

/** The lens that sees k times as much. */
const wider = (fov: number, k: number) => (Math.atan(Math.tan((fov * Math.PI) / 360) * k) * 360) / Math.PI;

/**
 * Narrow landscape windows see as much of the car as wide ones, and on small ones (a tablet on
 * its side) the car steps back a little, because the words beside it do not shrink with it.
 * Phones that are narrower than most see as much of the car as the others.
 * Call before CameraRig.resize().
 */
export function fitViews(views: Record<string, View>, lenses: Record<string, [number, number]>, width: number, height: number): void {
  const full = 1.6 + clamp((1250 - width) / 1500, 0, 0.17);
  const k = clamp(((full * height) / width) ** 1.35, 1, 1.4);
  const slim = Math.max(1, (0.462 * height) / width);
  for (const [name, view] of Object.entries(views)) {
    const [wide, tall] = (lenses[name] ??= [view.fov ?? 35, view.portrait?.fov ?? view.fov ?? 35]);
    view.fov = wider(wide, k);
    if (view.portrait) view.portrait.fov = wider(tall, slim);
  }
  if (views.hero) views.hero.shift = [0.23 + (k - 1) * 0.09, -0.13];
}

/** How far the visitor may turn the car by hand (radians) where the camera is close; free elsewhere. */
export const TURN: Record<string, number> = { wheel: 0.4, detailing: 0.22, performance: 0.3 };
