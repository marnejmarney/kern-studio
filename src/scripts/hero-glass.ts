/**
 * MD KERN — hero "glass MD"
 * A WebGL fragment shader that paints a slow, dark liquid-metal field and sets
 * the MD ligature from the logo into it as a refracting glass sculpture. The
 * glass shape comes from a pre-baked heightfield (public/brand/md-height.png):
 * its gradient gives the surface normals used for refraction, a specular
 * highlight that follows the pointer and a warm Fresnel rim.
 *
 * Without WebGL the canvas stays empty and the CSS aurora behind it shows.
 * With reduced motion a single still frame is drawn.
 */

import { withBase } from '@/data/routes';

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform float uScroll;
uniform float uReveal;
uniform float uHasGlass;
uniform sampler2D uHeight;
uniform vec2 uHeightSize;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Dark liquid metal: flowing bands warped by noise, warm grey with gold glints.
vec3 field(vec2 p) {
  float t = uTime * 0.045;
  vec2 q = p + 0.65 * vec2(fbm(p * 1.1 + t), fbm(p * 1.1 - t + 4.3));
  float w = fbm(q * 1.6 + t * 0.7);
  float b = sin((q.x * 1.6 + q.y * 1.1) * 2.6 + w * 5.0 + t * 5.0);
  float band = smoothstep(-0.15, 1.0, b);
  float v = band * band * 0.5 + w * 0.22;
  vec3 col = mix(vec3(0.028, 0.026, 0.024), vec3(0.36, 0.34, 0.31), v);
  col += vec3(0.79, 0.62, 0.38) * pow(max(b, 0.0), 14.0) * 0.32;
  return col;
}

float heightAt(vec2 g) {
  if (g.x < 0.0 || g.y < 0.0 || g.x > 1.0 || g.y > 1.0) return 0.0;
  return texture2D(uHeight, g).r;
}

void main() {
  float asp = uRes.x / uRes.y;
  vec2 p = (vUv - 0.5) * vec2(asp, 1.0);
  vec3 col = field(p);

  if (uHasGlass > 0.5) {
    // Glass placement: wide, centred a touch high, swelling as the hero scrolls away.
    // On portrait screens it grows to the full width and sits behind the headline.
    float portrait = 1.0 - smoothstep(0.75, 1.05, asp);
    float gw = mix(min(asp * 0.92, 2.05), asp * 1.12, portrait) * (1.0 + uScroll * 0.28);
    vec2 gc = vec2(0.0, mix(0.03, 0.17, portrait)) + uMouse * vec2(0.018, -0.012);
    float gh = gw * uHeightSize.y / uHeightSize.x;
    vec2 g = (p - gc) / vec2(gw, gh) + 0.5;
    g.y = 1.0 - g.y;

    float h = heightAt(g);
    if (h > 0.004) {
      vec2 e = vec2(1.6 / uHeightSize.x, 1.6 / uHeightSize.y);
      float hl = heightAt(g - vec2(e.x, 0.0));
      float hr = heightAt(g + vec2(e.x, 0.0));
      float hd = heightAt(g + vec2(0.0, e.y));
      float hu = heightAt(g - vec2(0.0, e.y));
      vec3 n = normalize(vec3((hl - hr) * 7.0, (hd - hu) * 7.0, 1.0));

      vec2 off = n.xy * (0.11 + 0.05 * h);
      vec3 refr = vec3(field(p + off).r, field(p + off * 1.07).g, field(p + off * 1.15).b);

      vec3 L = normalize(vec3(uMouse.x * 0.9 - 0.35, -uMouse.y * 0.9 + 0.55, 0.85));
      float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 36.0);
      float fres = pow(max(1.0 - n.z, 0.0), 1.6);

      vec3 glass = refr * 1.35 + vec3(0.035, 0.033, 0.03);
      glass += spec * vec3(1.0, 0.97, 0.92) * 1.1;
      glass += fres * vec3(0.86, 0.71, 0.48) * 0.75;
      // thin bright edge where the surface turns away fastest
      glass += smoothstep(0.55, 0.95, fres) * 0.25;

      float a = smoothstep(0.01, 0.22, h) * uReveal * (1.0 - uScroll * 0.55);
      col = mix(col, glass, a);
    }
  }

  // Vignette and film grain.
  float vig = 1.0 - smoothstep(0.25, 1.25, length(p * vec2(0.85, 1.1)));
  col *= mix(0.45, 1.0, vig);
  float grain = hash(vUv * uRes + fract(uTime) * 91.0) - 0.5;
  col += grain * 0.045;

  gl_FragColor = vec4(col, 1.0);
}`;

/** Compiles in the background where the browser can, so that the page does not freeze while it loads. */
async function compile(gl: WebGLRenderingContext): Promise<WebGLProgram | null> {
  const program = gl.createProgram();
  if (!program) return null;
  const shaders = ([[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const).map(([type, source]) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    return shader;
  });
  gl.linkProgram(program);
  const background = gl.getExtension('KHR_parallel_shader_compile');
  if (background) {
    while (!gl.isContextLost() && !gl.getProgramParameter(program, background.COMPLETION_STATUS_KHR)) {
      await new Promise(requestAnimationFrame);
    }
  }
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (!gl.isContextLost()) console.warn('[hero-glass]', shaders.map((shader) => gl.getShaderInfoLog(shader)).join('\n'));
  return null;
}

export async function initHeroGlass(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!canvas || !hero) return;

  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return;

  // Phones may take the graphics memory away in the background: start again when it is back.
  const life = new AbortController();
  const { signal } = life;
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    canvas.classList.remove('is-live');
    life.abort();
  }, { signal });
  canvas.addEventListener('webglcontextrestored', () => void initHeroGlass(), { once: true });

  const program = await compile(gl);
  if (!program) return;
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(program, name);
  const uRes = u('uRes');
  const uTime = u('uTime');
  const uMouse = u('uMouse');
  const uScroll = u('uScroll');
  const uReveal = u('uReveal');
  const uHasGlass = u('uHasGlass');
  const uHeightSize = u('uHeightSize');
  gl.uniform1i(u('uHeight'), 0);
  gl.uniform1f(uHasGlass, 0);

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  let width = 0;
  let height = 0;
  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    // The field is soft, so it is rendered below device resolution.
    const scale = Math.min(window.devicePixelRatio || 1, coarse ? 1 : 1.35) * (rect.width > 1600 ? 0.8 : 1);
    width = Math.max(1, Math.round(rect.width * scale));
    height = Math.max(1, Math.round(rect.height * scale));
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(uRes, width, height);
  };
  resize();
  const sizes = new ResizeObserver(() => {
    resize();
    if (canvas.classList.contains('is-live')) draw(performance.now()); // a new size empties the canvas
  });
  sizes.observe(canvas);
  signal.addEventListener('abort', () => sizes.disconnect());

  // Pointer (smoothed) and scroll progress through the hero.
  let mx = 0;
  let my = 0;
  let tx = 0;
  let ty = 0;
  if (!coarse) {
    window.addEventListener(
      'pointermove',
      (e) => {
        tx = (e.clientX / window.innerWidth) * 2 - 1;
        ty = (e.clientY / window.innerHeight) * 2 - 1;
      },
      { passive: true, signal },
    );
  }
  const scrollProgress = () => {
    const r = hero.getBoundingClientRect();
    return Math.min(1, Math.max(0, -r.top / Math.max(1, r.height)));
  };

  let glassReadyAt = 0;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    if (signal.aborted) return;
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform2f(uHeightSize, img.naturalWidth, img.naturalHeight);
    gl.uniform1f(uHasGlass, 1);
    glassReadyAt = performance.now();
    if (reduced) draw(performance.now());
  };
  img.src = withBase('/brand/md-height.png');

  const start = performance.now();
  const draw = (now: number) => {
    mx += (tx - mx) * 0.06;
    my += (ty - my) * 0.06;
    const t = reduced ? 12 : (now - start) / 1000;
    const reveal = reduced ? 1 : glassReadyAt ? Math.min(1, (now - glassReadyAt) / 1800) : 0;
    gl.uniform1f(uTime, t);
    gl.uniform2f(uMouse, mx, my);
    gl.uniform1f(uScroll, scrollProgress());
    gl.uniform1f(uReveal, 1 - Math.pow(1 - reveal, 3));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  canvas.classList.add('is-live');

  if (reduced) {
    draw(performance.now());
    return;
  }

  // Animate only while the hero is on screen and the tab is visible.
  let raf = 0;
  let onScreen = true;
  const loop = (now: number) => {
    draw(now);
    raf = requestAnimationFrame(loop);
  };
  const sync = () => {
    const run = onScreen && !document.hidden && !signal.aborted;
    if (run && !raf) raf = requestAnimationFrame(loop);
    if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    sync();
  });
  io.observe(hero);
  document.addEventListener('visibilitychange', sync, { signal });
  signal.addEventListener('abort', () => {
    io.disconnect();
    sync();
  });
  sync();
}
