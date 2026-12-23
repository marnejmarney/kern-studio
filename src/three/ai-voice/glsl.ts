/** Sizes shared by the pins, the floor and the reflections in the lacquer. Metres and seconds. */
export const BANDS = 48; // directions around the phone
export const ROWS = 128; // moments kept in the voice texture
export const RATE = 80; // moments per second
export const SPEED = 0.36; // the sound crosses the table this fast
export const REACH = 0.52; // the field ends this far from the base

/** Footprint of the phone: a rounded rectangle (half sizes without the corner, corner radius, centre). */
export const BASE = { x: 0.04, z: 0.0215, r: 0.04, cz: 0.0045 };

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

/**
 * The voice on the table. The texture holds what was heard in every direction
 * (across) at every moment (up): red the assistant, green the caller, blue the
 * bell and the handset touching down. Distance from the phone is time.
 */
export const VOICE = /* glsl */ `
uniform sampler2D tVoice;
uniform float uHead;
float away(vec2 p) { return length(max(abs(p - vec2(0.0, ${f(BASE.cz)})) - vec2(${f(BASE.x)}, ${f(BASE.z)}), 0.0)) - ${f(BASE.r)}; }
/** x: assistant, y: caller, z: bell; already faded by distance. blur 0 is sharp, 3 a soft reflection. */
vec3 heard(float d, float turn, float blur) {
  float gone = clamp(d, 0.0, ${f(REACH)}) * ${f(RATE / SPEED)};
  float due = clamp(${f(REACH)} - d, 0.0, ${f(REACH)}) * ${f(RATE / SPEED)};
  vec4 a = textureLod(tVoice, vec2(turn, uHead - (gone + 1.0 + blur) * ${f(1 / ROWS)}), blur);
  vec4 b = textureLod(tVoice, vec2(turn, uHead - (due + 1.0 + blur) * ${f(1 / ROWS)}), blur);
  float rim = 1.0 - smoothstep(${f(REACH * 0.62)}, ${f(REACH)}, d);
  float near = smoothstep(-0.03, 0.09, d);
  return vec3(a.r * near * exp(-2.6 * d), b.g * mix(0.35, 1.0, near) * mix(1.0, 0.35, d * ${f(1 / REACH)}), a.b * near * exp(-3.4 * d)) * rim;
}`;
