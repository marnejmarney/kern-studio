import { DoubleSide, Euler, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Quaternion, ShaderMaterial, Sphere, Vector3, type BufferGeometry, type IUniform } from 'three';
import { clamp, rng } from '../core/util';
import { FILM, HAZE, NOISE, SKY } from './glsl';
import type { Uniforms } from './surfaces';

export interface Layout {
  atlas: number;
  ground: number[];
  sun: number[];
  noon: number[];
  low: number[];
  glass: number[][];
  clumps: number[][];
  beds: number[][][];
  hedges: Face[];
  trees: { model: string; pos: number[]; turn: number; scale: number }[];
  twigs: Record<string, number>;
  path: number[][];
  peaks: Record<string, number>;
  /** The painting upstairs, for the card that leaves out the furniture. */
  painting: Record<'position' | 'normal' | 'uv' | 'color' | 'index', number[]>;
}
interface Face {
  o: number[];
  u: number[];
  v: number[];
  /** Place in the light atlas in texels: x, y, width, height, turned. */
  rect: number[];
}

/**
 * A group of plants on its own: not drawn outside the picture, and with fewer
 * but larger leaves the farther away it is.
 */
export interface Patch {
  mesh: Mesh;
  /** Leaves come in layers, blades one by one; full up to `near` metres, never fewer than `least`. */
  layers: IUniform<number>;
  most: number;
  least: number;
  near: number;
  draw(layers: number): void;
}

export function thin(patches: Patch[], eye: Vector3): void {
  patches.forEach((p) => {
    const { center, radius } = p.mesh.geometry.boundingSphere!;
    const away = Math.max(0.1, eye.distanceTo(center) - radius);
    const n = clamp((p.most * p.near) / away, p.least, p.most);
    p.layers.value = n;
    p.draw(n);
  });
}

const WIND = /* glsl */ `
uniform float uTime, uWind;
/* long gusts that travel over the garden */
float gust(vec2 p) { return 0.55 + 0.45 * sin(uTime * 0.7 - p.x * 0.23 + p.y * 0.11) * sin(uTime * 0.31 + p.y * 0.17 + 1.7); }
`;

const LEAF_FRAGMENT = /* glsl */ `
${FILM}
uniform vec3 uSun, uNoon, uLow, uSky, uSunDir, uNoonDir, uLowDir; uniform vec4 uLamps;
varying float vNoon; varying vec3 vN; varying vec4 vLight; varying vec3 vTone; varying vec4 vFog; varying vec3 vEye;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vEye);
  if (dot(n, v) < 0.0) n = -n;
  float ns = dot(n, uSunDir), nn = dot(n, uNoonDir), nl = dot(n, uLowDir);
  /* light on the blade, or shining through it */
  vec3 through = vTone * vec3(1.5, 1.55, 0.6);
  vec3 c = vTone * (uSun * max(ns, 0.0) * vLight.x + uNoon * max(nn, 0.0) * vNoon + uLow * max(nl, 0.0) * vLight.y)
         + through * 0.55 * (uSun * max(-ns, 0.0) * vLight.x + uNoon * max(-nn, 0.0) * vNoon + uLow * max(-nl, 0.0) * vLight.y)
         + vTone * uSky * vLight.z * (0.75 + 0.35 * n.y)
         + vTone * vec3(1.0, 0.62, 0.33) * vLight.w * uLamps.z;
  vec3 h = normalize(uSunDir + v), k = normalize(uLowDir + v);
  c += (uSun * pow(max(dot(n, h), 0.0), 24.0) * vLight.x + uLow * pow(max(dot(n, k), 0.0), 24.0) * vLight.y) * 0.05;
  gl_FragColor = vec4(mix(film(c), vFog.rgb, vFog.a), 1.0);
  #include <colorspace_fragment>
}`;

const leafMaterial = (uniforms: Uniforms, defines: Record<string, string>, name: string) =>
  new ShaderMaterial({
    name,
    side: DoubleSide,
    toneMapped: false,
    uniforms,
    defines,
    vertexShader: /* glsl */ `
${NOISE}
${SKY}
${HAZE}
${WIND}
attribute vec4 iPos; attribute vec4 iTurn; attribute vec4 iLight; attribute float iTone;
#ifdef ATLAS
uniform sampler2D tSun, tLamp;
#endif
uniform vec3 uLeafA, uLeafB; uniform float uLayers, uMost;
varying float vNoon; varying vec3 vN; varying vec4 vLight; varying vec3 vTone; varying vec4 vFog; varying vec3 vEye;
vec3 spin(vec3 p, vec4 q) { return p + 2.0 * cross(q.xyz, cross(q.xyz, p) + q.w * p); }
void main() {
  /* fewer leaves far away, and larger ones instead; the last ones grow in smoothly */
  float tone = fract(iTone * 37.71);
  float size = iPos.w * clamp((uLayers - iTone) * 6.0 + clamp((uLayers - uMost) * 6.0 + 1.0, 0.0, 1.0), 0.0, 1.0) * (1.0 + 0.24 * (uMost - uLayers));
  vec3 p = spin(position * size, iTurn);
  vN = spin(normal, iTurn);
  float g = gust(iPos.xz) * uWind;
  float phase = tone * 40.0 + position.x * 23.0;
  p += vec3(sin(uTime * 3.1 + phase), sin(uTime * 4.3 + phase * 1.7) * 0.6, cos(uTime * 3.7 + phase)) * 0.011 * g;
  vec3 w = iPos.xyz + p;
  #ifndef ATLAS
  float high = max(iPos.y - uLift, 0.0);
  w.xz += vec2(sin(uTime * 0.9 + iPos.x * 0.5), cos(uTime * 0.8 + iPos.z * 0.5)) * 0.006 * high * g;
  #endif
  #ifdef ATLAS
  vec4 s = textureLod(tSun, iLight.xy, 0.0), l = textureLod(tLamp, iLight.xy, 0.0);
  vLight = vec4(s.r * s.r * 1.15, s.g * s.g * 1.15, s.b * s.b * 1.1, dot(l.rgb * l.rgb, vec3(0.6, 0.2, 1.3)));
  vNoon = s.a * s.a * 1.15;
  #else
  vLight = iLight * iLight * uCrown;
  vNoon = smoothstep(0.15, 0.85, vLight.z); /* high sun: whatever sees the sky */
  #endif
  vTone = mix(uLeafA, uLeafB, tone) * (0.8 + 0.4 * hash1(position.y * 57.0 + tone * 13.0));
  vEye = cameraPosition - w;
  vFog = vec4(mistColor(w), max(hazeOf(w), mistOf(w)));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`.replace('uniform vec3 uLeafA', 'uniform vec4 uCrown; uniform float uLift; uniform vec3 uLeafA'),
    fragmentShader: LEAF_FRAGMENT,
  });

/** A twig with a few folded leaves around the origin; `flat` leaves are single triangles of the same area, for small pictures. */
export function spray(leaves: number, reach: number, length: number, width: number, seed: number, flat = false): InstancedBufferGeometry {
  const random = rng(seed);
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const around = () => (random() + random() + random() - 1.5) / 1.5;
  for (let i = 0; i < leaves; i++) {
    const at = new Vector3(around(), around(), around()).multiplyScalar(reach);
    const along = new Vector3(around(), around() - 0.25, around()).normalize();
    const up = new Vector3(around() * 0.9, 1, around() * 0.9);
    const side = new Vector3().crossVectors(along, up).normalize();
    const n = new Vector3().crossVectors(side, along);
    const k = 0.75 + random() * 0.5;
    const first = position.length / 3;
    const add = (a: number, s: number, lift: number, tilt: number) => {
      const p = at.clone().addScaledVector(along, a * length * k).addScaledVector(side, s * width * k).addScaledVector(n, lift * width * k);
      const m = n.clone().addScaledVector(side, tilt).normalize();
      position.push(p.x, p.y, p.z);
      normal.push(m.x, m.y, m.z);
    };
    if (flat) {
      add(0.12, 0.57, 0, -0.35);
      add(1, 0, 0, 0);
      add(0.12, -0.57, 0, 0.35);
      index.push(first, first + 1, first + 2);
      continue;
    }
    add(0, 0, 0, 0);
    add(0.45, 0.5, 0.13, -0.35);
    add(1, 0, 0, 0);
    add(0.45, -0.5, 0.13, 0.35);
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

interface Sprig {
  pos: Vector3;
  scale: number;
  light: readonly [number, number, number, number];
}

/** Bunches of leaves at the given places as one mesh; `most` layers of them, one after the other. */
function foliage(name: string, bunch: InstancedBufferGeometry, sprigs: Sprig[], most: number, uniforms: Uniforms, defines: Record<string, string>, seed: number): Mesh {
  const random = rng(seed);
  // in random order within a layer, so that leaving out the last ones thins the crown evenly
  const each = Math.ceil(sprigs.length / most);
  for (let from = 0; from < sprigs.length; from += each) {
    for (let i = Math.min(each, sprigs.length - from) - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [sprigs[from + i], sprigs[from + j]] = [sprigs[from + j], sprigs[from + i]];
    }
  }
  const pos = new Float32Array(sprigs.length * 4);
  const turn = new Float32Array(sprigs.length * 4);
  const light = new Float32Array(sprigs.length * 4);
  const tone = new Float32Array(sprigs.length);
  const q = new Quaternion();
  const e = new Euler();
  sprigs.forEach((s, i) => {
    pos.set([s.pos.x, s.pos.y, s.pos.z, s.scale], i * 4);
    e.set((random() - 0.5) * 1.3, random() * Math.PI * 2, (random() - 0.5) * 1.3);
    q.setFromEuler(e);
    turn.set([q.x, q.y, q.z, q.w], i * 4);
    light.set(s.light, i * 4);
    tone[i] = i / each; // its place in the order, in layers
  });
  const geometry = new InstancedBufferGeometry();
  geometry.index = bunch.index;
  geometry.attributes = { ...bunch.attributes };
  geometry.setAttribute('iPos', new InstancedBufferAttribute(pos, 4));
  geometry.setAttribute('iTurn', new InstancedBufferAttribute(turn, 4));
  geometry.setAttribute('iLight', new InstancedBufferAttribute(light, 4));
  geometry.setAttribute('iTone', new InstancedBufferAttribute(tone, 1));
  geometry.instanceCount = sprigs.length;
  geometry.boundingSphere = new Sphere().setFromPoints(sprigs.map((s) => s.pos));
  geometry.boundingSphere.radius += 0.5;
  const mesh = new Mesh(geometry, leafMaterial({ ...uniforms, uLayers: { value: most }, uMost: { value: most } }, defines, name));
  mesh.name = name;
  return mesh;
}

const patch = (mesh: Mesh, most: number, near: number, least = 1): Patch => {
  const geometry = mesh.geometry as InstancedBufferGeometry;
  const all = geometry.instanceCount;
  return { mesh, most, near, least, layers: (mesh.material as ShaderMaterial).uniforms.uLayers as IUniform<number>, draw: (n) => (geometry.instanceCount = Math.min(all, Math.ceil(((n + 0.17) / most) * all))) };
};

/** Strength of the measured light relative to that of the house. */
const crownLight = (p: Record<string, number>) => [p.tsunm / p.sunm, p.tsune / p.sune, (p.tsky / p.sky) * 1.25, p.tlamps * 5];
const color = (r: number, g: number, b: number) => ({ value: new Vector3(r, g, b) });

/** Multi-stem trees: wood from the model, leaves on its twig points, light measured at every twig. */
export function trees(
  wood: Record<string, BufferGeometry>,
  layout: Layout,
  data: ArrayBuffer,
  uniforms: Uniforms,
  options: {
    /** Trees to draw, by number, each with its largest number of leaf bunches per twig. */
    most: Record<number, number>;
    /** Distance in metres at which a tree still has all of them. */
    near: number;
    /** Leaf bunches per twig that remain far away. */
    least?: number;
    leaves: number;
    size: number;
    flat?: boolean;
    /** All leaves in one mesh, for the mirror image. */
    merged?: boolean;
  },
): { wood: Mesh[]; leaves: Patch[] } {
  const names = Object.keys(layout.twigs);
  const total = names.reduce((n, k) => n + layout.twigs[k], 0);
  const points = new Uint16Array(data, 0, total * 3);
  const crowns = new Uint8Array(data, total * 3 * 2 + total * 3);
  const start: Record<string, number> = {};
  names.reduce((n, k) => ((start[k] = n), n + layout.twigs[k]), 0);
  const own = {
    ...uniforms,
    uCrown: { value: crownLight(layout.peaks) },
    uLeafA: color(0.085, 0.118, 0.04),
    uLeafB: color(0.2, 0.225, 0.075),
    uLift: { value: -3 },
  };
  const random = rng(17);
  const jitter = () => (random() - 0.5) * 0.3;
  const bunch = spray(options.leaves, 0.2, 0.105, 0.064, 3, options.flat);
  const groups: { sprigs: Sprig[]; most: number }[] = [];
  const places: Record<string, { place: number[]; turnY: number[]; mean: number[] }> = {};
  let read = 0;
  layout.trees.forEach((tree, index) => {
    const n = layout.twigs[tree.model];
    const from = read;
    read += n;
    const most = options.most[index] ?? 0;
    if (!most) return;
    const a = (tree.turn * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const sprigs: Sprig[] = [];
    let lamps = 0;
    for (let layer = 0; layer < most; layer++) {
      for (let i = 0; i < n; i++) {
        const o = (start[tree.model] + i) * 3;
        const x = points[o] / 5000 - 4;
        const y = points[o + 1] / 5000 - 4;
        const z = points[o + 2] / 5000 - 4;
        const l = Array.from(crowns.subarray((from + i) * 4, (from + i) * 4 + 4), (v) => v / 255) as unknown as Sprig['light'];
        if (!layer) lamps += l[3] / n;
        sprigs.push({
          // turning by a around Blender's z axis
          pos: new Vector3((x * c + z * s) * tree.scale + tree.pos[0] + jitter(), y * tree.scale + tree.pos[1] + jitter() * 0.7, (z * c - x * s) * tree.scale + tree.pos[2] + jitter()),
          scale: options.size * (0.8 + random() * 0.45),
          light: l,
        });
      }
    }
    if (options.merged && groups.length) groups[0].sprigs.push(...sprigs);
    else groups.push({ sprigs, most });
    const p = (places[tree.model] ??= { place: [], turnY: [], mean: [] });
    p.place.push(...tree.pos, tree.scale);
    p.turnY.push(c, s, 0, 0);
    p.mean.push(0.8, 0.8, 0.7, lamps);
  });

  const bark = new ShaderMaterial({
    name: 'Bark',
    toneMapped: false,
    uniforms: own,
    vertexShader: /* glsl */ `
${SKY}
${HAZE}
attribute vec4 iPlace; attribute vec4 iTurnY; attribute vec4 iLight;
varying vec3 vN; varying vec4 vLight; varying vec4 vFog; varying vec3 vP;
void main() {
  vec3 p = (modelMatrix * vec4(position, 1.0)).xyz * iPlace.w, n = normalize(mat3(modelMatrix) * normal);
  mat2 m = mat2(iTurnY.x, -iTurnY.y, iTurnY.y, iTurnY.x);
  p.xz = m * p.xz; n.xz = m * n.xz;
  vP = p; vN = n; vLight = iLight * iLight;
  vec3 w = p + iPlace.xyz;
  vFog = vec4(mistColor(w), max(hazeOf(w), mistOf(w)));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
${NOISE}
${FILM}
uniform vec3 uSun, uNoon, uLow, uSky, uSunDir, uNoonDir, uLowDir; uniform vec4 uCrown, uLamps;
varying vec3 vN; varying vec4 vLight; varying vec4 vFog; varying vec3 vP;
void main() {
  vec3 n = normalize(vN);
  float t = noise(vec2(atan(n.x, n.z) * 3.0, vP.y * 9.0)) * 0.6 + noise(vP.xy * 40.0) * 0.4;
  vec3 a = mix(vec3(0.11, 0.095, 0.075), vec3(0.36, 0.33, 0.28), t);
  float up = 0.45 - 0.35 * n.y;
  vec3 c = a * (uSun * max(dot(n, uSunDir), 0.0) * 0.8 + uNoon * max(dot(n, uNoonDir), 0.0) * 0.5 + uLow * max(dot(n, uLowDir), 0.0) * 0.8 + uSky * (0.55 + 0.25 * n.y)
    + vec3(1.0, 0.62, 0.33) * uLamps.z * (vLight.w * uCrown.w + 0.32 * exp(-vP.y * 0.55)) * up * 2.0);
  gl_FragColor = vec4(mix(film(c), vFog.rgb, vFog.a), 1.0);
  #include <colorspace_fragment>
}`,
  });
  const stems = Object.entries(places)
    .filter(([name]) => wood[name])
    .map(([name, { place, turnY, mean }]) => {
      const geometry = new InstancedBufferGeometry();
      geometry.index = wood[name].index;
      geometry.attributes = { ...wood[name].attributes };
      geometry.setAttribute('iPlace', new InstancedBufferAttribute(new Float32Array(place), 4));
      geometry.setAttribute('iTurnY', new InstancedBufferAttribute(new Float32Array(turnY), 4));
      geometry.setAttribute('iLight', new InstancedBufferAttribute(new Float32Array(mean), 4));
      geometry.instanceCount = place.length / 4;
      const mesh = new Mesh(geometry, bark);
      mesh.name = `Wood${name}`;
      mesh.frustumCulled = false;
      return mesh;
    });
  return { wood: stems, leaves: groups.map(({ sprigs, most }, i) => patch(foliage('Leaves', bunch, sprigs, most, own, {}, 8 + i), most, options.near, options.least)) };
}

/** Leaves on the clipped hedges; their light comes from the hedge faces in the atlas. */
export function hedges(layout: Layout, uniforms: Uniforms, perMetre: number, near: number): Patch[] {
  const random = rng(29);
  const bunch = spray(6, 0.16, 0.1, 0.07, 6, true);
  const own = { ...uniforms, uLeafA: color(0.045, 0.072, 0.022), uLeafB: color(0.13, 0.175, 0.055), uLift: { value: 0 }, uCrown: { value: [1, 1, 1, 1] } };
  const most = 3;
  const sides = 5; // faces of one hedge
  return Array.from({ length: layout.hedges.length / sides }, (_, h) => {
    const sprigs: Sprig[] = [];
    for (let layer = 0; layer < most; layer++) {
      layout.hedges.slice(h * sides, (h + 1) * sides).forEach((f) => {
        const u = new Vector3().fromArray(f.u);
        const v = new Vector3().fromArray(f.v);
        const n = new Vector3().crossVectors(u, v).normalize();
        const [x, y, w, tall, turned] = f.rect;
        const count = Math.round((u.length() * v.length() * perMetre) / most);
        for (let i = 0; i < count; i++) {
          const s = random();
          const t = random();
          const [a, b] = turned ? [t, s] : [s, t];
          sprigs.push({
            pos: new Vector3().fromArray(f.o).addScaledVector(u, s).addScaledVector(v, t).addScaledVector(n, 0.005 + random() * 0.045),
            scale: 0.42 * (0.8 + random() * 0.4),
            light: [(x + 0.5 + a * (w - 1)) / layout.atlas, 1 - (y + 0.5 + b * (tall - 1)) / layout.atlas, 0, 0],
          });
        }
      });
    }
    return patch(foliage('HedgeLeaves', bunch, sprigs, most, own, { ATLAS: '' }, 31 + h), most, near);
  });
}

/** Clumps of tall grass, bed by bed: bent blades that never get thinner than a pixel. */
export function grasses(layout: Layout, data: ArrayBuffer, uniforms: Uniforms, blades: number, segments: number, near: number): Patch[] {
  const random = rng(41);
  const at: number[] = [];
  const blade: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < blades; i++) {
    const angle = random() * Math.PI * 2;
    const root = Math.sqrt(random()) * 0.085;
    const plume = random() < 0.24 ? 1 : 0;
    const params = [angle, 0.12 + random() * 0.95 * (plume ? 0.35 : 1), plume ? 1.02 + random() * 0.25 : 0.5 + random() * 0.5, random()];
    const first = at.length / 4;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      [-1, 1].forEach((side) => {
        at.push(side * (1 + i), t, root, plume);
        blade.push(...params);
      });
      if (s < segments) {
        const a = first + s * 2;
        index.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }
  }
  const clump = new InstancedBufferGeometry();
  clump.setAttribute('position', new Float32BufferAttribute(new Float32Array((at.length / 4) * 3), 3));
  clump.setAttribute('aAt', new Float32BufferAttribute(at, 4));
  clump.setAttribute('aBlade', new Float32BufferAttribute(blade, 4));
  clump.setIndex(index);
  // the light at the clumps was measured after that of the trees
  const light = new Uint8Array(data.slice(data.byteLength - layout.clumps.length * 4));
  const beds = new Map<number, number[]>();
  layout.clumps.forEach((c, i) => beds.set(c[5] ?? 0, [...(beds.get(c[5] ?? 0) ?? []), i]));
  const material = new ShaderMaterial({
    name: 'Grass',
    side: DoubleSide,
    toneMapped: false,
    alphaToCoverage: true,
    vertexShader: /* glsl */ `
${NOISE}
${SKY}
${HAZE}
${WIND}
uniform vec4 uCrown; uniform float uPixel, uLayers, uMost;
attribute vec4 aAt; attribute vec4 aBlade; attribute vec4 iPos; attribute vec4 iLook; attribute vec4 iLight;
varying vec4 vLight; varying vec3 vTone; varying vec4 vFog; varying float vCover; varying vec3 vN; varying float vT;
void main() {
  float t = aAt.y, plume = aAt.w * iLook.y;
  float angle = aBlade.x + iLook.x;
  float size = iPos.w * (aAt.w > 0.5 && iLook.y < 0.5 ? 0.8 : aBlade.z);
  float lean = aBlade.y * mix(1.0, 0.55, iLook.y);
  vec2 dir = vec2(cos(angle), sin(angle));
  /* an arc that hangs over towards the tip */
  float bend = lean * t * t;
  vec3 p = vec3(dir.x * (aAt.z + size * bend * 0.75), size * (t - bend * t * 0.42), dir.y * (aAt.z + size * bend * 0.75));
  float g = gust(iPos.xz) * uWind;
  p.xz += vec2(0.8, 0.35) * t * t * size * (0.05 * g + 0.028 * sin(uTime * 2.3 + iLook.z * 30.0 + aBlade.w * 9.0) * g);
  vec3 w = iPos.xyz + p;
  float dist = distance(w, cameraPosition);
  float real = mix(0.0052, 0.0016, t) + plume * 0.008 * smoothstep(0.68, 0.8, t) * (1.0 - smoothstep(0.88, 1.01, t));
  real *= 1.0 + 0.5 * (1.0 - uLayers / uMost); /* fewer blades far away, and broader ones instead */
  float wide = max(real, uPixel * dist * 0.62);
  vCover = clamp(real / wide * 1.25, 0.12, 1.0);
  wide *= clamp(uLayers - abs(aAt.x) + 1.0, 0.0, 1.0);
  vec3 toEye = normalize(cameraPosition - w);
  vec3 side = normalize(cross(vec3(dir.x * lean, 1.0, dir.y * lean), toEye));
  w += side * sign(aAt.x) * wide;
  vN = normalize(vec3(dir.x, 0.55, dir.y));
  vLight = iLight * iLight * uCrown * mix(0.25, 1.0, smoothstep(0.0, 0.55, t));
  vec3 green = mix(vec3(0.10, 0.125, 0.04), vec3(0.23, 0.235, 0.085), aBlade.w);
  vec3 straw = mix(vec3(0.42, 0.34, 0.19), vec3(0.62, 0.52, 0.36), aBlade.w);
  vTone = mix(green, straw, clamp(max(smoothstep(0.45, 1.0, t) * 0.55 + iLook.z * 0.3 - 0.12, aAt.w * smoothstep(0.5, 0.75, t) * iLook.y), 0.0, 1.0));
  vT = t;
  vFog = vec4(mistColor(w), max(hazeOf(w), mistOf(w)));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
    fragmentShader: /* glsl */ `
${FILM}
uniform vec3 uSun, uNoon, uLow, uSky, uSunDir, uLowDir; uniform vec4 uLamps;
varying vec4 vLight; varying vec3 vTone; varying vec4 vFog; varying float vCover; varying vec3 vN; varying float vT;
void main() {
  vec3 n = normalize(vN);
  float s = 0.55 + 0.45 * abs(dot(n, uSunDir)), l = 0.6 + 0.4 * abs(dot(n, uLowDir));
  vec3 c = vTone * (uSun * vLight.x * s + uNoon * smoothstep(0.1, 0.6, vLight.z) * 0.62 + uLow * vLight.y * l * 1.15 + uSky * vLight.z + vec3(1.0, 0.62, 0.33) * vLight.w * (uLamps.z * 0.8 + uLamps.x * 0.4) * 1.5);
  gl_FragColor = vec4(mix(film(c), vFog.rgb, vFog.a), vCover);
  #include <colorspace_fragment>
}`,
  });
  return [...beds.values()].map((members) => {
    const pos: number[] = [];
    const look: number[] = [];
    const lit: number[] = [];
    members.forEach((i) => {
      const [x, y, z, h, kind] = layout.clumps[i];
      pos.push(x, z, -y, h);
      look.push(random() * Math.PI * 2, kind, random(), 0);
      lit.push(...light.subarray(i * 4, i * 4 + 4));
    });
    const geometry = new InstancedBufferGeometry();
    geometry.index = clump.index;
    geometry.attributes = { ...clump.attributes };
    geometry.setAttribute('iPos', new InstancedBufferAttribute(new Float32Array(pos), 4));
    geometry.setAttribute('iLook', new InstancedBufferAttribute(new Float32Array(look), 4));
    geometry.setAttribute('iLight', new InstancedBufferAttribute(new Uint8Array(lit), 4, true));
    geometry.instanceCount = members.length;
    geometry.boundingSphere = new Sphere().setFromPoints(members.map((_, i) => new Vector3(pos[i * 4], pos[i * 4 + 1] + 0.4, pos[i * 4 + 2])));
    geometry.boundingSphere.radius += 0.8;
    const layers = { value: blades };
    const own = material.clone();
    own.uniforms = { ...uniforms, uCrown: { value: crownLight(layout.peaks) }, uLayers: layers, uMost: { value: blades } };
    const mesh = new Mesh(geometry, own);
    mesh.name = 'Grass';
    return { mesh, layers, most: blades, least: Math.min(12, blades), near, draw: (n) => geometry.setDrawRange(0, Math.ceil(n - 1e-4) * segments * 6) };
  });
}
