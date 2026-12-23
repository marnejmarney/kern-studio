/**
 * MD KERN — signature interactions
 *  - intro:     logo lit by a sweeping light, counter 0 → 100, curtain lifts
 *  - kerning:   hero letters converge ("kern") after the intro and spread
 *               again as the hero scrolls away; a readout shows the value
 *  - manifesto: words light up one by one as the statement scrolls past
 *  - demos:     service demos only animate while on screen
 */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

type LenisLike = { stop(): void; start(): void };
const lenis = () => (window as unknown as { __kernLenis?: LenisLike }).__kernLenis;

/* ------------------------------------------------------------------ intro */

function runIntro(): Promise<void> {
  const root = document.documentElement;
  const el = document.querySelector<HTMLElement>('[data-preloader]');
  if (!el || !root.classList.contains('show-intro')) return Promise.resolve();

  const count = el.querySelector<HTMLElement>('[data-preloader-count]');
  lenis()?.stop();
  window.scrollTo(0, 0);

  return new Promise((resolve) => {
    const duration = 1500;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const p = Math.round(easeInOutCubic(t) * 100);
      el.style.setProperty('--p', String(p));
      if (count) count.textContent = String(p).padStart(3, '0');
      if (t < 1) {
        requestAnimationFrame(tick);
        return;
      }
      window.setTimeout(() => {
        el.classList.add('is-done');
        try {
          sessionStorage.setItem('kern:intro', '1');
        } catch {
          /* private mode */
        }
        // Start the headline while the curtain is still lifting.
        window.setTimeout(resolve, 250);
        window.setTimeout(() => {
          root.classList.remove('show-intro');
          lenis()?.start();
        }, 1000);
      }, 220);
    };
    requestAnimationFrame(tick);
  });
}

/* ---------------------------------------------------------------- kerning */

function initKerning(ready: Promise<void>): void {
  const title = document.querySelector<HTMLElement>('[data-kern-title]');
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!title || !hero) return;
  const value = document.querySelector<HTMLElement>('[data-kern-value]');
  const bar = document.querySelector<HTMLElement>('[data-kern-bar]');

  const START = 1.2;
  let intro = START;
  let scroll = 0;

  const render = () => {
    const k = intro + scroll;
    title.style.setProperty('--k', intro.toFixed(4));
    title.style.setProperty('--ks', scroll.toFixed(4));
    if (value) value.textContent = `${k > 0.0005 ? '+' : '±'}${k.toFixed(3)}em`;
    if (bar) bar.style.transform = `scaleX(${(1 - Math.min(1, k / START)).toFixed(3)})`;
  };

  if (reducedMotion) {
    intro = 0;
    render();
    return;
  }

  render();

  ready.then(() => {
    const duration = 2400;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      intro = START * (1 - easeOutCubic(t));
      render();
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  // Spread the letters again as the hero leaves the screen.
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const r = hero.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height * 0.8)));
      scroll = Math.pow(progress, 1.6) * 0.9;
      render();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
}

/* -------------------------------------------------------------- manifesto */

function initManifesto(): void {
  const text = document.querySelector<HTMLElement>('[data-manifesto]');
  if (!text) return;
  const words = Array.from(text.querySelectorAll<HTMLElement>('.mw'));
  if (!words.length) return;

  if (reducedMotion) {
    words.forEach((w) => w.classList.add('is-lit'));
    return;
  }

  let lit = -1;
  let queued = false;
  const update = () => {
    queued = false;
    const r = text.getBoundingClientRect();
    const vh = window.innerHeight;
    // 0 when the text's top reaches 80% of the viewport, 1 when its bottom reaches 55%.
    const progress = (vh * 0.8 - r.top) / Math.max(1, r.height + vh * 0.25);
    const target = Math.floor(Math.min(1, Math.max(0, progress)) * words.length) - 1;
    if (target === lit) return;
    words.forEach((w, i) => w.classList.toggle('is-lit', i <= target));
    lit = target;
  };
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();
}

/* ------------------------------------------------------------------ demos */

function initDemos(): void {
  const demos = Array.from(document.querySelectorAll<HTMLElement>('[data-demo]'));
  if (!demos.length) return;
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => e.target.classList.toggle('is-playing', e.isIntersecting)),
    { rootMargin: '0px 0px -10% 0px' },
  );
  demos.forEach((d) => io.observe(d));
}

/** `after`: the intro and the headline start moving once this has resolved. */
export function initSignature(after: Promise<void>): void {
  const ready = after.then(runIntro);
  initKerning(ready);
  initManifesto();
  initDemos();
}
