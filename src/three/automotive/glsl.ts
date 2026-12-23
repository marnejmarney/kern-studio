/**
 * Shader code shared by the car, the floor and the scan.
 *
 * The light panels of the studio are analytic: every pixel reflects the view
 * ray, intersects it with each rectangle and gets a sharp, moving highlight
 * for the price of a few multiplications. A prefiltered environment map
 * (uEnv) adds the quiet rest of the room.
 */
export const PANELS = 6;

export const STUDIO = /* glsl */ `
#define PANELS ${PANELS}
uniform vec4 uPc[PANELS]; // centre, softness across
uniform vec4 uPu[PANELS]; // long axis, half length
uniform vec4 uPv[PANELS]; // short axis, half width
uniform vec4 uPl[PANELS]; // radiance, softness along
uniform vec4 uPg[PANELS]; // glow around the panel: strength, 1 / reach along, above and below (squared)
uniform vec4 uPn[PANELS]; // direction it faces, centre along that direction
uniform vec2 uPo[PANELS]; // centre along the long and the short axis
uniform vec4 uHoop;       // light hoop around the car: z, half thickness, radiance, radius
uniform vec2 uPool;       // lit floor around the car: radius, radiance
uniform vec2 uLow;        // soft light lying on the floor behind the car: radiance, its z in the car's space
uniform samplerCube uEnv;
uniform float uEnvGain;
uniform mat4 uToCar;
uniform sampler2D uContact; // r tyres, g body, b wide: how much the car shades the floor

const float ENV_LOD = 5.0;

float sat(float x) { return clamp(x, 0.0, 1.0); }

vec3 envAt(vec3 dir, float rough) {
  return textureLod(uEnv, dir, ENV_LOD * rough * (2.0 - rough)).rgb * uEnvGain;
}

// A box blurred by w: right for edges, and for panels thinner than the blur.
vec2 blurredBox(vec2 q, vec2 h, vec2 w) {
  return smoothstep(-w, w, q + h) - smoothstep(-w, w, q - h);
}

/** Soft light spilling onto the wall around a panel, as from a graduated softbox: short above, long below. */
float glowAt(int i, vec2 q, vec2 h) {
  vec2 d = max(abs(q) - h, 0.0);
  float k = d.x * d.x * uPg[i].y + d.y * d.y * (q.y > 0.0 ? uPg[i].z : uPg[i].w);
  return uPg[i].x / (1.0 + k * (1.0 + k));
}

/** Where a ray meets the wall a panel hangs on: metres from the middle of the panel, and the way there. */
vec3 meet(int i, vec3 p, vec3 r) {
  float k = dot(r, uPn[i].xyz);
  float t = (uPn[i].w - dot(p, uPn[i].xyz)) / (abs(k) < 1e-4 ? 1e-4 : k);
  vec3 at = p + r * t;
  return vec3(vec2(dot(at, uPu[i].xyz), dot(at, uPv[i].xyz)) - uPo[i], t);
}

vec3 lightAt(int i, vec3 q, vec2 blur) {
  vec2 h = vec2(uPu[i].w, uPv[i].w);
  vec2 a = blurredBox(q.xy, h, vec2(uPl[i].a, uPc[i].w) + blur);
  return uPl[i].rgb * ((a.x * a.y + glowAt(i, q.xy, h)) * step(0.0, q.z));
}

/*
 * SHEET: all panels are the same light tube, side by side on one wall, as over the paint in the
 * close-up. The way there and the length are then the same for all of them: only the short axis
 * is left to do, and only the two nearest can be seen glowing.
 */
#ifdef SHEET
/** Tubes met at q (from the middle of the first one), once per blur. */
vec2 tubes(vec2 q, vec2 along, vec2 across) {
  vec2 h = vec2(uPu[0].w, uPv[0].w);
  vec2 inv = 0.5 / across;
  vec2 sum = vec2(0.0);
  vec2 near = vec2(99.0);
  for (int i = 0; i < PANELS; i++) {
    float y = q.y + uPo[0].y - uPo[i].y;
    float d = abs(y);
    vec2 a = clamp((y + h.y) * inv + 0.5, 0.0, 1.0);
    vec2 b = clamp((y - h.y) * inv + 0.5, 0.0, 1.0);
    sum += a * a * (3.0 - 2.0 * a) - b * b * (3.0 - 2.0 * b);
    near = vec2(min(near.x, d), min(near.y, max(near.x, d)));
  }
  return sum * blurredBox(q.xx, h.xx, along) + glowAt(0, vec2(q.x, near.x), h) + glowAt(0, vec2(q.x, near.y), h);
}
#endif

/** Light panels seen along r with two lobes at once: a mirror-like one and a wide one. */
void panels(vec3 p, vec3 r, float blurA, float blurB, out vec3 sharp, out vec3 wide) {
  sharp = wide = vec3(0.0);
#ifdef SHEET
  vec3 q = meet(0, p, r);
  vec2 soft = vec2(uPl[0].a, uPc[0].w) + min(fwidth(q.xy), vec2(6.0));
  vec2 blur = vec2(blurA, blurB) * abs(q.z);
  vec2 light = tubes(q.xy, soft.x + blur, soft.y + blur) * step(0.0, q.z);
  sharp = uPl[0].rgb * light.x;
  wide = uPl[0].rgb * light.y;
#else
  for (int i = 0; i < PANELS; i++) {
    vec3 q = meet(i, p, r);
    vec2 h = vec2(uPu[i].w, uPv[i].w);
    vec2 soft = vec2(uPl[i].a, uPc[i].w) + min(fwidth(q.xy), vec2(6.0));
    vec2 a = blurredBox(q.xy, h, soft + blurA * abs(q.z));
    vec2 b = blurredBox(q.xy, h, soft + blurB * abs(q.z));
    vec3 light = uPl[i].rgb * step(0.0, q.z);
    float glow = glowAt(i, q.xy, h);
    sharp += light * (a.x * a.y + glow);
    wide += light * (b.x * b.y + glow);
  }
#endif
}

vec3 panelsOne(vec3 p, vec3 r, float blur) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < PANELS; i++) {
    vec3 q = meet(i, p, r);
    sum += lightAt(i, q, blur * abs(q.z) + min(fwidth(q.xy), vec2(6.0)));
  }
  return sum;
}

/** The same inside a branch, where neighbouring pixels know nothing of each other: blur has to include the pixel. */
vec3 panelsIn(vec3 p, vec3 r, float blur) {
#ifdef SHEET
  vec3 q = meet(0, p, r);
  vec2 w = vec2(uPl[0].a, uPc[0].w) + blur * abs(q.z);
  return uPl[0].rgb * (tubes(q.xy, w.xx, w.yy).x * step(0.0, q.z));
#else
  vec3 sum = vec3(0.0);
  for (int i = 0; i < PANELS; i++) {
    vec3 q = meet(i, p, r);
    sum += lightAt(i, q, vec2(blur * abs(q.z)));
  }
  return sum;
#endif
}

/** Soft light of the panels on a matt surface (irradiance / pi). */
vec3 panelsDiffuse(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < PANELS; i++) {
    vec3 u = uPu[i].xyz, v = uPv[i].xyz;
    vec3 d = p - uPc[i].xyz;
    float hu = uPu[i].w, hv = uPv[i].w;
    // nearest point of the panel, pulled towards its middle
    vec3 l = uPc[i].xyz + u * clamp(dot(d, u), -hu, hu) * 0.7 + v * clamp(dot(d, v), -hv, hv) * 0.7 - p;
    float d2 = dot(l, l);
    l *= inversesqrt(d2);
    float area = 4.0 * hu * hv;
    float face = abs(dot(l, uPn[i].xyz));
    sum += uPl[i].rgb * (area * face * sat(dot(n, l) * 0.9 + 0.1) / (3.14159 * d2 + area));
  }
  return sum;
}

/** The hoop of light that runs along the car. Returns where along z the ray meets it (in the car's space). */
float hoopAt(vec3 p, vec3 r) {
  vec2 o = p.xy - vec2(0.0, 0.6);
  float a = max(dot(r.xy, r.xy), 1e-4);
  float b = dot(o, r.xy);
  float c = dot(o, o) - uHoop.w * uHoop.w;
  float t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  return clamp(p.z + r.z * min(t, 9.0), -6.5, 6.5);
}

float schlick(float f0, float nv) {
  float k = 1.0 - nv;
  float k2 = k * k;
  return f0 + (1.0 - f0) * k2 * k2 * k;
}

/** Split-sum approximation (Karis): reflectance of a rough surface. */
vec3 envBrdf(vec3 f0, float rough, float nv) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}

vec3 contactAt(vec3 carPos) {
  vec2 uv = carPos.xz / vec2(4.0, 7.0) + 0.5;
  return texture(uContact, uv).rgb;
}

/** Light of the floor as the lower half of the body sees it. */
vec3 floorSeen(vec3 p, vec3 r) {
  float down = max(-r.y, 0.0);
  float t = min(p.y / max(down, 0.02), 12.0);
  vec3 g = (uToCar * vec4(p + r * t, 1.0)).xyz;
  vec3 k = contactAt(g);
  float shade = (1.0 - 0.95 * k.b) * (1.0 - 0.9 * k.g);
  vec2 d = g.xz / uPool.x;
  vec2 e = vec2(g.x, g.z - uLow.y) / vec2(1.5, 0.9);
  // The light behind the car is not in the car's own shadow.
  return vec3((uPool.y * exp(-dot(d, d)) * shade + uLow.x * exp(-dot(e, e))) * smoothstep(0.0, 0.12, down));
}

/** The dark wall behind the car with its faint glow just above the horizon; d is the direction from the middle of the room. */
const vec3 GLOW = vec3(0.0088, 0.0094, 0.0104);
vec3 wallAt(vec3 d, vec3 empty, vec4 glow) {
  float side = max(dot(normalize(d.xz + 1e-5), glow.xy), 0.0);
  float h = d.y - 0.012;
  float g = exp(-(h > 0.0 ? h * 5.2 : -h * 9.0)) * side * side * side * side;
  return empty + GLOW * glow.z * g;
}

/** Keeps thin, very bright edges from turning into stairs when the samples of a pixel are averaged. */
vec3 tame(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  float over = max(m - 1.0, 0.0);
  return c * ((min(m, 1.0) + over / (1.0 + 0.5 * over)) / max(m, 1e-4));
}

float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
`;

/** World position, world normal and position in the car's own space; "centroid" keeps them on the surface at its edges. */
export const CAR_VERTEX = /* glsl */ `
centroid varying vec3 vWorld;
centroid varying vec3 vNormal;
centroid varying vec3 vCar;
centroid varying float vAo;
uniform mat4 uToCar;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(modelMatrix) * normal;
  vCar = (uToCar * world).xyz;
  #ifdef USE_COLOR_ALPHA
    vAo = color.r;
  #elif defined( USE_COLOR )
    vAo = color.r;
  #else
    vAo = 1.0;
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const CAR_HEAD = /* glsl */ `
centroid varying vec3 vWorld;
centroid varying vec3 vNormal;
centroid varying vec3 vCar;
centroid varying float vAo;
${STUDIO}
uniform vec4 uScan; // diagnostics: z of the plane, strength (0 = off), strength of the pane
uniform vec3 uInk;
uniform vec2 uNear; // close-ups: how fast it gets dark behind the point in focus, its distance

/**
 * Seams and small radii are thinner than a pixel, and one sample of them flickers between
 * black and mirror. Seen from here they face everywhere at once, so they reflect like a
 * surface that is looked at from the front.
 */
float facing(vec3 N, float nv) {
  return min(nv + 0.75 * length(fwidth(N)), 1.0);
}

/** In a close-up only what is in focus is lit; the rest sinks into the dark. */
float lit() {
  return exp(-uNear.x * max(length(cameraPosition - vWorld) - uNear.y, 0.0));
}

/** What the plane has passed makes room for the drawing underneath. */
void cut() {
  if (uScan.y > 0.0 && vCar.z > uScan.x) discard;
}

/** The body lights up where the plane touches it. */
vec3 cutGlow(float nv) {
  if (uScan.y <= 0.0) return vec3(0.0);
  float d = uScan.x - vCar.z;
  return uInk * uScan.y * (3.0 * exp(-d * 110.0) + (0.05 + 0.3 * (1.0 - nv)) * exp(-d * 6.0));
}
`;

/** Ends a fragment shader: tone mapping only happens when drawing straight to the screen. */
export const FINISH = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
