import { Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, ShaderChunk, Vector3, Vector4, type BufferGeometry, type IUniform } from 'three';
import fullUrl from '@/assets/models/ai-voice/phone.glb?url';
import lightUrl from '@/assets/models/ai-voice/phone-light.glb?url';
import { loadModel } from '../core/load';
import { BASE, REACH, VOICE } from './glsl';

/** Printed by scripts/models/ai-voice.py ("KERN numbers"). Metres, front is +z. */
export const REST = new Vector3(0, 0.0623, -0.017);
const PLUNGERS = 0.05413;
const PRESS = 0.0034; // the plungers come up this far when the handset is gone
const DIAL_AT = 'vec3(0.0, 0.025, 0.04355556)';
const DIAL_N = 'vec3(0.0, 0.7432941, 0.6689647)';
const DIAL_Y = 'vec3(0.0, 0.6689647, -0.7432941)';

/** Radius of the handset's curve and height of the brass line on it. */
const ARC = '0.236';
const BAND = '-0.002';

type Kind = 'lacquer' | 'leather' | 'brass' | 'dial' | 'glass' | 'grille' | 'rubber';

/** How much the non-metals mirror when looked at straight on (0.04 is plain plastic). */
const SHEEN: Partial<Record<Kind, number>> = { lacquer: 0.085, leather: 0.045, glass: 0.06, rubber: 0.02 };

/** What the light does on each material, on top of three's standard shading. */
const SURFACE: Record<Kind, string> = {
  lacquer: '',
  rubber: '',
  brass: '',
  leather: /* glsl */ `
    { // pebbled grain with fine creases, only where it is large enough to be seen
      float seen = clamp(0.0007 / length(fwidth(vAt)) - 0.3, 0.0, 1.0);
      vec4 g = grain(vAt * 1250.0);
      normal = normalize(normal + (viewMatrix * vec4(g.xyz, 0.0)).xyz * 0.42 * seen);
      float crease = mix(0.8, g.w, seen);
      diffuseColor.rgb *= 0.35 + 0.65 * crease;
      roughnessFactor += (1.0 - crease) * 0.3;
    }`,
  dial: /* glsl */ `
    vec2 q = vec2(vWorld.x, dot(vWorld - ${DIAL_AT}, ${DIAL_Y}));
    float ring = length(q);
    { // sixty engraved marks, every fifth a little longer
      float turn = atan(q.x, q.y) * 9.5492966;
      float i = floor(turn + 0.5);
      float off = abs(turn - i) * 0.10471976 * ring;
      float five = step(abs(mod(i + 300.0, 5.0)), 0.1);
      float w = length(fwidth(q)) * 0.6;
      float mark = (1.0 - smoothstep(0.00016 - w, 0.00016 + w, off)) * min(1.0, 0.00032 / w);
      mark *= smoothstep(0.0, w * 2.0, ring - mix(0.0191, 0.0179, five)) * smoothstep(0.0, w * 2.0, 0.0203 - ring);
      diffuseColor.rgb *= 1.0 - 0.85 * mark;
      roughnessFactor = mix(roughnessFactor, 0.7, mark);
    }`,
  glass: /* glsl */ `
    {
      vec2 q = (vUv0 - 0.5) * 0.0315;
      float ring = length(q);
      float w = length(fwidth(q)) * 0.6;
      // The dome of the glass, exactly
      normal = normalize(mat3(viewMatrix) * (${DIAL_N} + (vec3(1.0, 0.0, 0.0) * q.x + ${DIAL_Y} * q.y) * 6.0));
      float turn = mod(atan(q.x, q.y) * 9.5492966 + 60.0, 60.0);
      float i = floor(turn + 0.5);
      float off = abs(turn - i) * 0.10471976 * ring;
      i = mod(i, 60.0);
      float mark = (1.0 - smoothstep(0.00024 - w, 0.00024 + w, off)) * min(1.0, 0.00048 / w);
      mark *= smoothstep(-w, w, ring - 0.0109) * smoothstep(-w, w, 0.0133 - ring);
      float lit = step(i + 0.5, uDial.x);
      float lamp = 1.0 - smoothstep(0.0014 - w, 0.0014 + w, ring);
      float halo = exp(-ring * ring * 90000.0);
      totalEmissiveRadiance += uDialColor * (mark * mix(0.012, 0.5 + 1.4 * uDial.y, lit) + (lamp * 2.2 + halo * 0.35) * uDial.z);
    }`,
  grille: /* glsl */ `
    { vec2 q = (vUv0 - 0.5) * 0.0371; float hole = holes(q, 0.00205, 0.00064, 0.0171); diffuseColor.rgb *= 1.0 - hole * 0.97; roughnessFactor = mix(roughnessFactor, 1.0, hole); dark = 1.0 - hole * 0.96; }`,
};

/** `centroid`: a pixel that an edge covers only in part is lit where the edge is, not beside it. */
const NORMAL = 'centroid varying vec3 vNormal;';
const COLOR = ShaderChunk.color_pars_fragment.replace(/varying/g, 'centroid varying');

/** On a small card the brass line would be thinner than a pixel and break into dots: it grows to 1.3 pixels. */
const THICKEN = /* glsl */ `#include <begin_vertex>
transformed += objectNormal * clamp(length((modelViewMatrix * vec4(position, 1.0)).xyz) * uPixel * 0.65 - 0.00075, 0.0, 0.0008);`;

/** In small pictures an edge much brighter than white and thinner than a pixel would break into dots. */
const calm = (kind: Kind, handset: boolean) => /* glsl */ `
{
  float peak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
  float grid = length(vViewPosition) * uPixel; // metres in one pixel
  float knee = mix(4.0, 0.4, smoothstep(${kind === 'brass' ? '0.0002, 0.00045' : '0.0003, 0.0006'}, grid));
  ${kind === 'lacquer' && handset ? /* glsl */ `// the lips of the groove around the brass line
  float lip = 1.0 - smoothstep(0.0012, 0.0019, abs(length(vAt.xy + vec2(0.0, ${ARC})) - ${ARC} - (${BAND})));
  knee *= mix(1.0, 0.1, lip * smoothstep(0.00012, 0.0003, grid));` : ''}
  float over = max(0.0, peak - knee);
  outgoingLight *= (peak - over + over / (1.0 + over / knee)) / max(peak, 0.0001);
}`;

const PARS = /* glsl */ `
centroid varying vec3 vWorld; centroid varying vec3 vAt;
#ifdef PATTERN
varying vec2 vUv0;
#endif
uniform vec4 uDial; uniform vec3 uDialColor; uniform vec2 uOpen; uniform vec3 uGold, uCool; uniform vec2 uNear; uniform float uPixel;
${VOICE}
float holes(vec2 p, float pitch, float radius, float last) {
  float k = floor(length(p) / pitch + 0.5);
  float n = max(1.0, 6.0 * k);
  float a = floor(atan(p.y, p.x) * n / 6.2831853 + 0.5) / n * 6.2831853;
  vec2 c = k * pitch * vec2(cos(a), sin(a));
  float w = length(fwidth(vUv0)) * 0.0371 * 0.5;
  float area = radius * radius * 3.4 / (pitch * pitch); // far away the holes melt into an even tone
  float hole = mix(1.0 - smoothstep(radius - w, radius + w, length(p - c)), area, clamp(w / pitch * 2.4 - 0.4, 0.0, 1.0));
  return hole * step(k * pitch, last);
}
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
/** Cells of leather: slope of the bump and, in w, 0 in the crease between two cells. */
vec4 grain(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  vec3 to = vec3(0.0); float best = 9.0, second = 9.0;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    vec3 g = vec3(float(a), float(b), float(c));
    vec3 o = g + 0.5 + 0.38 * (2.0 * vec3(hash3(i + g), hash3(i + g + 7.1), hash3(i + g + 3.7)) - 1.0) - f;
    float d = dot(o, o);
    if (d < best) { second = best; best = d; to = o; } else second = min(second, d);
  }
  float crease = smoothstep(0.02, 0.22, sqrt(second) - sqrt(best));
  return vec4(-to * (1.4 - crease), crease);
}
/** The lit tips of the pins, mirrored in a surface at p that looks along r. */
vec3 mirrored(vec3 p, vec3 r) {
  if (r.y > -0.03) return vec3(0.0);
  float t = (p.y - 0.018) / -r.y;
  vec2 q = p.xz + r.xz * t;
  float d = away(q);
  vec3 v = heard(d, atan(q.y - ${BASE.cz}, q.x) * 0.15915494, 3.4);
  float there = smoothstep(-0.002, 0.012, d) * (1.0 - smoothstep(${(REACH * 0.6).toFixed(3)}, ${REACH.toFixed(3)}, d)) * smoothstep(0.03, 0.16, -r.y);
  return (uGold * v.x + uCool * v.y) * there;
}`;

export interface PhoneUniforms extends Record<string, IUniform> {
  /** seconds of the call, brightness of its marks, brightness of the lamp, - */
  uDial: IUniform<Vector4>;
  uDialColor: IUniform<Color>;
  /** How far the handset has left the body, for the baked shading. */
  uOpen: IUniform<{ x: number; y: number }>;
}

function surface(kind: Kind, parameters: ConstructorParameters<typeof MeshStandardMaterial>[0], uniforms: PhoneUniforms, handset: boolean): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, ...parameters });
  const pattern = kind === 'glass' || kind === 'grille';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <normal_pars_vertex>', NORMAL)
      .replace('#include <color_pars_vertex>', COLOR)
      .replace('varying vec3 vViewPosition;', 'centroid varying vec3 vViewPosition;')
      .replace('#include <common>', `#include <common>\ncentroid varying vec3 vWorld; centroid varying vec3 vAt; uniform float uPixel;\n${pattern ? '#define PATTERN\nattribute vec2 uv0; varying vec2 vUv0;' : ''}`)
      .replace('#include <begin_vertex>', kind === 'brass' && handset ? THICKEN : '#include <begin_vertex>')
      .replace('#include <project_vertex>', `#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vAt = position;\n${pattern ? 'vUv0 = uv0;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_pars_fragment>', NORMAL)
      .replace('#include <color_pars_fragment>', COLOR)
      .replace('varying vec3 vViewPosition;', 'centroid varying vec3 vViewPosition;')
      .replace('#include <common>', `#include <common>\n${pattern ? '#define PATTERN' : ''}\n${pattern ? PARS : PARS.replace(/float holes[\s\S]*?\n}\n/, '')}`)
      .replace('#include <color_fragment>', 'float dark = 1.0;') // the vertex colours are baked shading, not paint
      .replace('#include <emissivemap_fragment>', SURFACE[kind])
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${kind in SHEEN ? `material.specularColor = vec3(${SHEEN[kind]});` : ''}`)
      .replace(
        '#include <lights_fragment_maps>',
        /* glsl */ `
        {
          vec3 wn = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
          vec3 wv = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix);
          vec3 wr = reflect(-wv, wn);
          // The lamps stand close by, so a flat face shows a gradient instead of one even tone.
          vec3 toLamp = normalize(wr + (vWorld - vec3(0.0, 0.09, 0.0)) * 2.2);
          vec3 bent = normalize(toLamp + wv);
          ${kind === 'dial' ? /* glsl */ `
          // Turned on a lathe: the grooves spread every highlight across the ring
          vec3 along = normalize(cross(${DIAL_N}, vWorld - ${DIAL_AT}));
          bent = normalize(mix(normalize(cross(cross(along, wv), along)), bent, 0.22));` : ''}
          radiance += getIBLRadiance(geometryViewDir, normalize(mat3(viewMatrix) * bent), material.roughness);
          irradiance += getIBLIrradiance(geometryNormal);
          // The lit pins below: sharp where the surface mirrors them, a soft glow everywhere else
          vec3 glow = mix(uGold, vec3(0.6), 0.45) * uNear.x + uCool * uNear.y + vec3(0.1, 0.092, 0.082);
          vec2 spot = vWorld.xz + wr.xz * (vWorld.y / max(0.08, -wr.y));
          float around = away(spot);
          radiance += mirrored(vWorld, wr) * 1.1 + glow * (1.0 - smoothstep(-0.95, 0.05, wr.y)) * (0.12 + 1.5 * smoothstep(-0.05, 0.07, around) * exp(-around * 5.0));
          float below = 0.5 - 0.5 * wn.y;
          irradiance += glow * below * below * 0.8;
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        float open = saturate(mix(vColor.r, vColor.g, ${handset ? 'uOpen.x' : 'uOpen.y'}));
        reflectedLight.indirectDiffuse *= open;
        reflectedLight.indirectSpecular *= clamp(pow(saturate(dot(geometryNormal, geometryViewDir)) + open, exp2(-16.0 * material.roughness - 1.0)) - 1.0 + open, 0.0, 1.0) * dark;`,
      )
      .replace('#include <opaque_fragment>', `${kind === 'glass' ? '' : calm(kind, handset)}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `voice-${kind}-${handset}`;
  return material;
}

/** Quantised attributes to plain metres, so that every part shares one coordinate system. */
function flatten(mesh: Mesh): BufferGeometry {
  const { geometry } = mesh;
  mesh.updateWorldMatrix(true, false);
  const source = geometry.getAttribute('position');
  const values = new Float32Array(source.count * 3);
  const p = new Vector3();
  for (let i = 0; i < source.count; i++) p.fromBufferAttribute(source, i).applyMatrix4(mesh.matrixWorld).toArray(values, i * 3);
  geometry.setAttribute('position', new Float32BufferAttribute(values, 3));
  const uv = geometry.getAttribute('uv');
  if (uv) {
    geometry.setAttribute('uv0', uv);
    geometry.deleteAttribute('uv');
  }
  geometry.boundingBox = null; // the one from the file is in quantised units, and taps would miss
  geometry.computeBoundingSphere();
  return geometry;
}

export class Phone {
  readonly root = new Group();
  /** Origin in the middle of the grip; at REST the handset lies on the saddles. */
  readonly handset = new Group();
  readonly body = new Group();
  private readonly plungers = new Group();
  readonly uniforms: PhoneUniforms;
  private readonly materials: MeshStandardMaterial[] = [];

  constructor(shared: Record<string, IUniform>) {
    this.uniforms = {
      tVoice: shared.tVoice,
      uHead: shared.uHead,
      uGold: shared.uGold,
      uCool: shared.uCool,
      uPixel: shared.uPixel,
      uDial: { value: new Vector4(0, 0, 0, 0) },
      uDialColor: { value: new Color('#ffbe73') },
      uOpen: { value: { x: 0, y: 0 } },
      uNear: { value: { x: 0, y: 0 } },
    };
    this.root.add(this.handset, this.body, this.plungers);
    this.handset.position.copy(REST);
    this.plungers.position.y = PLUNGERS;
  }

  async load(light: boolean): Promise<void> {
    const gltf = await loadModel(light ? lightUrl : fullUrl);
    const looks: Record<string, [Kind, ConstructorParameters<typeof MeshStandardMaterial>[0]]> = {
      Lacquer: ['lacquer', { color: '#0d0d0e', roughness: 0.32, metalness: 0 }],
      Leather: ['leather', { color: '#4a2411', roughness: 0.44, metalness: 0 }],
      Brass: ['brass', { color: '#d9a866', roughness: 0.3, metalness: 1 }],
      BrassDial: ['dial', { color: '#d9a866', roughness: 0.3, metalness: 1 }],
      GrilleEar: ['grille', { color: '#b9986a', roughness: 0.42, metalness: 1 }],
      GrilleMouth: ['grille', { color: '#b9986a', roughness: 0.42, metalness: 1 }],
      Rubber: ['rubber', { color: '#050505', roughness: 0.9, metalness: 0 }],
      Glass: ['glass', { color: '#020202', roughness: 0.08, metalness: 0 }],
    };
    const cache = new Map<string, MeshStandardMaterial>();
    const meshes: Mesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });
    for (const mesh of meshes) {
      const name = (mesh.material as MeshStandardMaterial).name;
      // The exporter keeps the part's name on the mesh or on its parent.
      let owner = mesh as { name: string; parent: unknown } | null;
      while (owner && !/^(Handset|Body|Plungers)/.test(owner.name)) owner = owner.parent as typeof owner;
      const part = owner?.name.startsWith('Handset') ? this.handset : owner?.name.startsWith('Plungers') ? this.plungers : this.body;
      const [kind, parameters] = looks[name];
      const key = `${kind}-${part === this.handset}`;
      let material = cache.get(key);
      if (!material) {
        material = surface(kind, parameters, this.uniforms, part === this.handset);
        material.name = name;
        cache.set(key, material);
        this.materials.push(material);
      }
      (mesh.material as MeshStandardMaterial).dispose();
      const copy = new Mesh(flatten(mesh), material);
      copy.name = `${part === this.handset ? 'Handset' : part === this.plungers ? 'Plungers' : 'Body'}-${name}`;
      copy.frustumCulled = false;
      part.add(copy);
    }
  }

  /** gap: distance between handset and saddles in metres. */
  settle(gap: number): void {
    this.plungers.position.y = PLUNGERS + Math.min(PRESS, Math.max(0, gap));
  }

  dispose(): void {
    this.root.traverse((o) => (o as Mesh).geometry?.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
