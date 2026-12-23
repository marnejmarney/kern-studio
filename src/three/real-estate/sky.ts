import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { NOISE, SKY } from './glsl';
import type { Uniforms } from './surfaces';

/** Sky, hills and valley, always centred on the camera. */
export function skyDome(uniforms: Uniforms): Mesh {
  const mesh = new Mesh(
    // directions are computed per pixel, so a few faces are enough
    new SphereGeometry(1, 12, 6),
    new ShaderMaterial({
      name: 'Sky',
      side: BackSide,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
      uniforms,
      vertexShader: /* glsl */ `
varying vec3 vD;
void main() {
  vD = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
      fragmentShader: /* glsl */ `
${NOISE}
${SKY}
uniform float uStars, uTime;
varying vec3 vD;
/* street lamps down in the valley: points that stay sharp at any size of the picture */
vec3 town(vec2 a, float px) {
  vec3 sum = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 cell = k == 0 ? vec2(0.0067, 0.0031) : vec2(0.0104, 0.0047);
    vec2 g = a / cell, i = floor(g), at = i;
    vec4 p = vec4(0.0);
    /* the best of three places in its cell: that way lamps gather along the streets */
    for (int j = 0; j < 3; j++) {
      vec2 t = i + 0.15 + 0.7 * hash22(i + float(k) * 41.0 + float(j) * 17.0 + 300.0);
      vec4 s = textureLod(tPano, vec2(t.x * cell.x * 0.15915494 + 0.5, (t.y * cell.y + 0.24) * 2.0), 0.0);
      if (s.b > p.b) { p = s; at = t; }
    }
    vec2 r = hash22(i + float(k) * 13.0 + 700.0);
    vec2 e = (g - at) * cell / max(px * 0.75, 0.0004);
    float s = step(0.32 + 0.9 * r.x, p.b) * exp(-dot(e, e)) * (0.16 + 0.84 * r.y * r.y * r.y) * min(1.0, 1.35 * (1.0 - p.r));
    sum += s * mix(vec3(0.62, 0.52, 0.36), vec3(0.62, 0.80, 1.05), step(0.8, fract(r.y * 7.0))) * (0.88 + 0.12 * sin(uTime * (1.0 + r.x * 2.0) + r.y * 60.0));
  }
  return sum;
}
void main() {
  vec3 d = normalize(vD);
  vec3 c = air(d);
  if (uStars > 0.0 && d.y > 0.03) {
    vec2 q = vec2(atan(d.x, -d.z), asin(min(d.y, 1.0))) * 95.0; vec2 i = floor(q);
    vec2 r = hash22(i); float k = hash2(i + 9.0);
    float px = fwidth(q.y);
    float s = (1.0 - smoothstep(0.0, max(0.05, px), length(fract(q) - 0.2 - 0.6 * r))) * step(0.86, k);
    c += vec3(0.75, 0.82, 1.0) * s * uStars * (k - 0.86) * 6.0 * smoothstep(0.03, 0.3, d.y) * (0.8 + 0.2 * sin(uTime * 2.0 + k * 90.0));
  }
  vec2 uv = panoUv(d);
  if (uv.y < 0.995) {
    vec4 p = texture2D(tPano, vec2(uv.x, max(uv.y, 0.004)));
    c = landscape(d, c, p);
    if (d.y < 0.0 && p.b > 0.0) c += town(vec2(atan(d.x, -d.z), asin(d.y)), length(vec2(dFdx(d.y), dFdy(d.y)))) * (uCity + uHorizon * 0.2 * (1.0 - uVeil.y));
  }
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; // after everything solid, so that only visible sky is computed
  mesh.name = 'Sky';
  return mesh;
}
