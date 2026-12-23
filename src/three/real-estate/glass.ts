import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three';
import { rng } from '../core/util';
import { FILM, NOISE, SKY } from './glsl';
import { SEE_THROUGH, premultiplied, type Uniforms } from './surfaces';

/** All panes in one mesh. kind 0 windows, 1 balustrades, 2 inner glass. */
export function glass(panes: number[][], uniforms: Uniforms): Mesh {
  const position: number[] = [];
  const normal: number[] = [];
  const pane: number[] = [];
  const at: number[] = [];
  const index: number[] = [];
  const random = rng(5);
  panes.forEach(([ox, oy, oz, ux, uy, uz, vx, vy, vz, kind]) => {
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(n[0], n[1], n[2]);
    const tilt = [(random() - 0.5) * 0.012, (random() - 0.5) * 0.012];
    const first = position.length / 3;
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([s, t]) => {
      position.push(ox + ux * s + vx * t, oy + uy * s + vy * t, oz + uz * s + vz * t);
      normal.push(n[0] / l, n[1] / l, n[2] / l);
      pane.push(tilt[0], tilt[1], kind);
      at.push(s * Math.hypot(ux, uy, uz), t * Math.hypot(vx, vy, vz), Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz));
    });
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('pane', new Float32BufferAttribute(pane, 3));
  geometry.setAttribute('at', new Float32BufferAttribute(at, 4));
  geometry.setIndex(index);
  const material = new ShaderMaterial({
    name: 'Glass',
    ...premultiplied,
    side: DoubleSide,
    uniforms,
    vertexShader: /* glsl */ `
attribute vec3 pane; attribute vec4 at;
varying vec3 vW; varying vec3 vN; varying vec3 vPane; varying vec4 vAt;
void main() { vW = position; vN = normal; vPane = pane; vAt = at; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
${NOISE}
${FILM}
${SKY}
${SEE_THROUGH}
uniform vec3 uSun, uNoon, uLow, uSky, uIn, uUp, uSunDir, uNoonDir, uLowDir; uniform vec4 uLamps;
varying vec3 vW; varying vec3 vN; varying vec3 vPane; varying vec4 vAt;
/* what a ray sees outside: terrace, pool, soffit, or the landscape */
vec3 outside(vec3 p, vec3 r) {
  vec3 c = skyAt(r);
  if (r.y < -0.002) {
    vec3 q = p - r * (p.y / r.y);
    if (p.y > -0.01 && q.z > -0.1 && q.z < 9.0 && q.x > -13.0 && q.x < 12.6) {
      c = film(vec3(0.52, 0.47, 0.40) * (uSun * 0.36 + uNoon * 0.75 + uLow * 0.13 + uSky * 0.8 + uIn * 0.10 * exp(-q.z * 0.3)));
      if (q.x > -7.0 && q.x < 5.0 && q.z > 5.3) c = mix(c * vec3(0.35, 0.5, 0.5), air(vec3(r.x, -r.y, r.z)), 0.45);
    } else {
      c = mix(film(vec3(0.10, 0.13, 0.05) * (uSun * 0.5 + uNoon * 0.8 + uSky * 0.9)), c, smoothstep(-0.02, 0.0, r.y) * 0.6 + 0.25);
    }
  } else {
    vec3 q = p + r * (((p.y < 3.0 ? 3.0 : 6.13) - p.y) / max(r.y, 1e-3));
    if (q.z < 3.86 && q.z > -5.0 && q.x > -5.1 && q.x < 11.5 && (p.y < 3.0 || p.x > 4.2))
      c = film(vec3(0.33, 0.19, 0.09) * (uSun * 0.16 + uNoon * 0.2 + uLow * 0.1 + uSky * 0.35 + uIn * 0.16));
  }
  return c;
}
void main() {
  vec3 v = normalize(cameraPosition - vW);
  vec3 n = normalize(vN);
  bool inner = dot(n, v) < 0.0;
  if (inner) n = -n;
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.001), n));
  n = normalize(n + side * vPane.x + vec3(0.0, vPane.y, 0.0));
  float c = clamp(dot(n, v), 0.0, 1.0);
  float kind = vPane.z;
  float f0 = kind < 0.5 ? 0.12 : kind < 1.5 ? 0.05 : 0.04; /* double glazing reflects from four faces */
  float F = f0 + (1.0 - f0) * pow(1.0 - c, 5.0);
  vec3 r = reflect(-v, n);
  vec3 image;
  if (kind < 1.5 && !inner) image = outside(vW, r);
  else if (kind > 0.5 && kind < 1.5) image = skyAt(r);
  else image = film(vec3(0.42, 0.36, 0.29) * (uSky * 0.16 + (vW.y > 3.2 ? uUp * 0.25 : uIn * 0.14)));
  float sun = pow(max(dot(r, uSunDir), 0.0), 700.0), noon = pow(max(dot(r, uNoonDir), 0.0), 700.0), low = pow(max(dot(r, uLowDir), 0.0), 500.0);
  image += film((uSun * sun + uNoon * noon + uLow * low) * 3.0) * step(kind, 1.5);
  float veil = kind < 0.5 ? 0.06 : 0.035;
  /* polished edge of a balustrade pane */
  float rim = 0.0;
  if (kind > 0.5 && kind < 1.5) {
    float w = max(fwidth(vAt.x), 1e-4);
    rim = clamp((0.006 + w * 0.5 - min(vAt.x, vAt.z - vAt.x)) / w, 0.0, 1.0) * clamp(0.012 / w, 0.0, 1.0);
  }
  vec3 color = image * F + vec3(0.55, 0.72, 0.66) * film(uSky * 0.5) * (rim * 0.5);
  seeThrough(color, F + (1.0 - F) * max(veil, rim * 0.5));
}`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Glass';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return mesh;
}
