/**
 * MD KERN — hero generative geometry
 * A slowly rotating light-sculpture knot rendered with Canvas 2D, softened by
 * CSS into an ambient hero glow. It tilts toward the pointer and respects
 * reduced-motion settings.
 */

type Vec3 = [number, number, number];
type Projected = { x: number; y: number; z: number; a: number };

const TAU = Math.PI * 2;

function knotPoint(t: number, u: number, p: number, q: number, R: number, r: number, a: number): Vec3 {
  // Torus knot centreline + tube cross-section
  const cu = Math.cos(q * t);
  const su = Math.sin(q * t);
  const cp = Math.cos(p * t);
  const sp = Math.sin(p * t);

  const cx = (R + r * cu) * cp;
  const cy = (R + r * cu) * sp;
  const cz = r * su;

  // Analytic tangent
  const dx = -r * q * su * cp - (R + r * cu) * p * sp;
  const dy = -r * q * su * sp + (R + r * cu) * p * cp;
  const dz = r * q * cu;

  // Normal-ish frame using a reference vector
  const refX = 0;
  const refY = 0.15;
  const refZ = 1;
  // n = normalize(tangent × ref)
  let nx = dy * refZ - dz * refY;
  let ny = dz * refX - dx * refZ;
  let nz = dx * refY - dy * refX;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  // b = normalize(tangent × n)
  let bx = dy * nz - dz * ny;
  let by = dz * nx - dx * nz;
  let bz = dx * ny - dy * nx;
  const bl = Math.hypot(bx, by, bz) || 1;
  bx /= bl;
  by /= bl;
  bz /= bl;

  const cosU = Math.cos(u) * a;
  const sinU = Math.sin(u) * a;

  return [cx + nx * cosU + bx * sinU, cy + ny * cosU + by * sinU, cz + nz * cosU + bz * sinU];
}

export function initHeroCanvas(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!canvas || !hero) return;

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const P = 2;
  const Q = 3;
  const R = 1.0;
  const r = 0.44;
  const tube = 0.145;
  const N = 150; // samples along the knot
  const M = 12; // strands around the tube

  // Precompute model-space grid
  const grid: Vec3[][] = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * TAU;
    const ring: Vec3[] = [];
    for (let j = 0; j < M; j++) {
      const u = (j / M) * TAU + 0.35;
      ring.push(knotPoint(t, u, P, Q, R, r, tube));
    }
    grid.push(ring);
  }

  // Deterministic floating dust around the sculpture
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dust: Vec3[] = Array.from({ length: 90 }, () => {
    const theta = rand() * TAU;
    const phi = Math.acos(2 * rand() - 1);
    const radius = 1.45 + rand() * 1.15;
    return [
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta) * 0.8,
      radius * Math.cos(phi),
    ];
  });

  // Orbital rings in world space
  const orbitA: Vec3[] = Array.from({ length: 97 }, (_, i) => {
    const a = (i / 96) * TAU;
    const rad = 1.92;
    return [Math.cos(a) * rad, Math.sin(a) * rad * 0.27, Math.sin(a) * rad * 0.96];
  });
  const orbitB: Vec3[] = Array.from({ length: 97 }, (_, i) => {
    const a = (i / 96) * TAU;
    const rad = 2.12;
    return [Math.cos(a) * rad * 0.94, Math.sin(a) * rad * 0.9, Math.cos(a + 1.1) * rad * 0.14];
  });

  let width = 0;
  let height = 0;
  let dpr = 1;
  let raf = 0;
  let running = false;
  let visible = true;
  let last = 0;
  let time = 0;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  function resize(): void {
    const rect = canvas!.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    canvas!.width = Math.round(width * dpr);
    canvas!.height = Math.round(height * dpr);
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!running) drawFrame();
  }

  function project(v: Vec3, cosY: number, sinY: number, cosX: number, sinX: number, cosZ: number, sinZ: number, scale: number, cx: number, cy: number): Projected {
    // rotate Y
    const x1 = v[0] * cosY - v[2] * sinY;
    const z1 = v[0] * sinY + v[2] * cosY;
    // rotate X
    const y2 = v[1] * cosX - z1 * sinX;
    const z2 = v[1] * sinX + z1 * cosX;
    // rotate Z
    const x3 = x1 * cosZ - y2 * sinZ;
    const y3 = x1 * sinZ + y2 * cosZ;
    const persp = 3.55 / (3.55 - z2);
    return {
      x: cx + x3 * persp * scale,
      y: cy + y3 * persp * scale,
      z: z2,
      a: 0,
    };
  }

  function drawFrame(): void {
    const c = ctx!;
    c.clearRect(0, 0, width, height);

    const mobile = width < 760;
    const scale = mobile ? Math.min(width * 0.36, height * 0.27) : Math.min(width * 0.2, height * 0.33);
    const cx = width * 0.5;
    const cy = mobile ? height * 0.34 : height * 0.46;

    const rotY = time * 0.13 + pointer.x * 0.42 + 0.4;
    const rotX = 0.62 + pointer.y * 0.24 + Math.sin(time * 0.21) * 0.05;
    const rotZ = -0.22 + pointer.x * 0.06;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const cosX = Math.cos(rotX);
    const sinX = Math.sin(rotX);
    const cosZ = Math.cos(rotZ);
    const sinZ = Math.sin(rotZ);

    const dustAlphaMul = mobile ? 0.5 : 0.72;

    // Soft local glow behind the object
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, scale * 2.4);
    glow.addColorStop(0, 'rgba(255,255,255,0.075)');
    glow.addColorStop(0.45, 'rgba(255,255,255,0.022)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = glow;
    c.fillRect(cx - scale * 2.5, cy - scale * 2.5, scale * 5, scale * 5);

    c.lineCap = 'round';
    c.globalCompositeOperation = 'lighter';

    // Orbit rings
    const drawPolyline = (pts: Vec3[], baseAlpha: number, lineWidth: number) => {
      c.beginPath();
      let started = false;
      for (const p of pts) {
        const q = project(p, cosY, sinY, cosX, sinX, cosZ, sinZ, scale, cx, cy);
        if (!started) {
          c.moveTo(q.x, q.y);
          started = true;
        } else {
          c.lineTo(q.x, q.y);
        }
      }
      c.strokeStyle = `rgba(255,255,255,${baseAlpha})`;
      c.lineWidth = lineWidth;
      c.stroke();
    };

    drawPolyline(orbitA, mobile ? 0.12 : 0.2, 0.8);
    drawPolyline(orbitB, mobile ? 0.07 : 0.11, 0.7);

    // Dust
    for (const d of dust) {
      const q = project(d, cosY, sinY, cosX * 0.45 + 0.45, sinX * 0.45 + 0.45, cosZ, sinZ, scale, cx, cy);
      const depth = Math.max(0, Math.min(1, (q.z + 1.9) / 3.8));
      c.fillStyle = `rgba(255,255,255,${(0.08 + depth * 0.42) * dustAlphaMul})`;
      c.beginPath();
      c.arc(q.x, q.y, 0.55 + depth * 1.05, 0, TAU);
      c.fill();
    }

    // Project the knot grid
    const proj: Projected[][] = [];
    for (let i = 0; i < N; i++) {
      const ring: Projected[] = [];
      for (let j = 0; j < M; j++) {
        const v = grid[i][j];
        const x1 = v[0] * cosY - v[2] * sinY;
        const z1 = v[0] * sinY + v[2] * cosY;
        const y2 = v[1] * cosX - z1 * sinX;
        const z2 = v[1] * sinX + z1 * cosX;
        const x3 = x1 * cosZ - y2 * sinZ;
        const y3 = x1 * sinZ + y2 * cosZ;
        const persp = 3.55 / (3.55 - z2);
        ring.push({
          x: cx + x3 * persp * scale,
          y: cy + y3 * persp * scale,
          z: z2,
          a: Math.max(0.04, Math.min(0.86, 0.12 + ((z2 + 1.65) / 3.3) * 0.7)),
        });
      }
      proj.push(ring);
    }

    // Longitudinal strands
    for (let j = 0; j < M; j++) {
      for (let i = 0; i < N; i++) {
        const a = proj[i][j];
        const b = proj[(i + 1) % N][j];
        const alpha = ((a.a + b.a) * 0.5) * (mobile ? 0.62 : 0.8);
        c.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
        c.lineWidth = 0.55 + (a.z + 1.6) * 0.29;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
      }
    }

    // Cross-section rings — every few samples along the knot
    const step = 4;
    for (let i = 0; i < N; i += step) {
      for (let j = 0; j < M; j++) {
        const a = proj[i][j];
        const b = proj[i][(j + 1) % M];
        const alpha = ((a.a + b.a) * 0.5) * (mobile ? 0.55 : 0.95);
        c.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
        c.lineWidth = 0.65 + (a.z + 1.6) * 0.38;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
      }
    }

    // Bright nodes at ring intersections add a machined, jewelled quality
    for (let i = 0; i < N; i += step) {
      for (let j = 0; j < M; j += 2) {
        const p = proj[i][j];
        const depth = Math.max(0, Math.min(1, (p.z + 1.65) / 3.3));
        const alpha = (0.16 + depth * 0.72) * (mobile ? 0.65 : 1);
        c.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
        c.beginPath();
        c.arc(p.x, p.y, 0.7 + depth * 1.2, 0, TAU);
        c.fill();
      }
    }

    c.globalCompositeOperation = 'source-over';
  }

  function loop(now: number): void {
    if (!running) return;
    if (!last) last = now;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;

    // Ease pointer influence
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3.4);
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3.4);

    if (visible) drawFrame();
    raf = requestAnimationFrame(loop);
  }

  function start(): void {
    if (running || reduceMotion.matches) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(loop);
  }

  function stop(): void {
    running = false;
    cancelAnimationFrame(raf);
  }

  function onPointerMove(event: PointerEvent): void {
    const rect = hero!.getBoundingClientRect();
    if (event.clientY < rect.top || event.clientY > rect.bottom) return;
    pointer.tx = (event.clientX / window.innerWidth - 0.5) * 2;
    pointer.ty = (event.clientY / window.innerHeight - 0.5) * 2;
  }

  resize();

  const resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(hero);

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && !running) start();
      },
      { threshold: 0.01 },
    );
    io.observe(hero);
  }

  if (reduceMotion.matches) {
    // Single static frame
    drawFrame();
  } else {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', () => {
      pointer.tx = 0;
      pointer.ty = 0;
    });
    start();
  }

  reduceMotion.addEventListener?.('change', () => {
    if (reduceMotion.matches) {
      stop();
      time = 0;
      pointer.x = pointer.y = pointer.tx = pointer.ty = 0;
      drawFrame();
    } else {
      start();
    }
  });
}
