// Scroll choreography for the homepage: everything here is driven by the
// scroll position itself (not one-off reveals), so the page reacts while it moves.
//
// - Section headings kern together letter by letter as they come in.
// - Service cards pin and stack, the covered card sinks back and dims.
// - "Selected work" pins and travels sideways (desktop) / swipes (touch).
// - The service ticker speeds up, reverses and leans with scroll velocity.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const hscrollQuery = window.matchMedia('(min-width: 961px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)');
const stackQuery = window.matchMedia('(min-width: 901px) and (min-height: 760px) and (prefers-reduced-motion: no-preference)');

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

type Tick = (vh: number, velocity: number) => void;

/* -------------------------------------------------------------------------- */
/*  Headings that kern together                                                */
/* -------------------------------------------------------------------------- */

function splitLetters(root: HTMLElement): HTMLElement[] {
  const letters: HTMLElement[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? '';
      if (!text.trim()) return;
      const frag = document.createDocumentFragment();
      text.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) {
          frag.append(document.createTextNode(' '));
          return;
        }
        const word = document.createElement('span');
        word.className = 'skw';
        for (const ch of part) {
          const l = document.createElement('span');
          l.className = 'skl';
          l.textContent = ch;
          word.append(l);
          letters.push(l);
        }
        frag.append(word);
      });
      node.parentNode?.replaceChild(frag, node);
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) Array.from(node.childNodes).forEach(walk);
  };
  walk(root);
  return letters;
}

function initHeadingKern(): Tick | null {
  if (reduceMotion.matches) return null;
  const titles = Array.from(document.querySelectorAll<HTMLElement>('.section-head__title, .about__title, .contact__title, .ai-section__title'))
    .filter((el) => el.querySelector('.line-mask > span'));
  if (!titles.length) return null;

  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const items = titles.map((title) => {
    const spans = Array.from(title.querySelectorAll<HTMLElement>('.line-mask > span'));
    // Keep the real text for screen readers; the split copy is decorative.
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = spans.map((s) => s.textContent?.trim()).join(' ');
    title.append(sr);

    const letters = spans.flatMap((span) => {
      span.setAttribute('aria-hidden', 'true');
      return splitLetters(span);
    });
    const mid = (letters.length - 1) / 2 || 1;
    letters.forEach((l, i) => {
      const s = ((i - mid) / mid) * 0.9 + (rand() - 0.5) * 0.7;
      l.style.setProperty('--s', s.toFixed(3));
      l.style.setProperty('--a', Math.min(1, Math.abs(s)).toFixed(3));
    });
    title.classList.add('is-kern');
    title.style.setProperty('--sk', '1');
    return { title, last: -1 };
  });

  return (vh) => {
    for (const item of items) {
      const top = item.title.getBoundingClientRect().top;
      if (top > vh * 1.2 || top < -vh) continue;
      const p = clamp01((vh * 0.96 - top) / (vh * 0.46));
      const sk = Math.round((1 - easeOut(p)) * 1000) / 1000;
      if (sk !== item.last) {
        item.last = sk;
        item.title.style.setProperty('--sk', String(sk));
      }
    }
  };
}

/* -------------------------------------------------------------------------- */
/*  Stacking service cards                                                     */
/* -------------------------------------------------------------------------- */

function initServiceStack(): Tick | null {
  const cards = Array.from(document.querySelectorAll<HTMLElement>('.services__list > .service'));
  if (cards.length < 2) return null;
  const last = new Array(cards.length).fill(-1);

  return () => {
    if (!stackQuery.matches) {
      if (last[0] !== 0) cards.forEach((c, i) => ((last[i] = 0), c.style.setProperty('--stack', '0')));
      return;
    }
    for (let i = 0; i < cards.length - 1; i += 1) {
      const a = cards[i].getBoundingClientRect();
      const b = cards[i + 1].getBoundingClientRect();
      const v = Math.round(clamp01((a.bottom - b.top) / a.height) * 1000) / 1000;
      if (v !== last[i]) {
        last[i] = v;
        cards[i].style.setProperty('--stack', String(v));
      }
    }
  };
}

/* -------------------------------------------------------------------------- */
/*  Horizontal "Selected work"                                                 */
/* -------------------------------------------------------------------------- */

function initHorizontalWork(): Tick | null {
  const pin = document.querySelector<HTMLElement>('[data-hscroll]');
  const track = pin?.querySelector<HTMLElement>('[data-hscroll-track]');
  if (!pin || !track) return null;
  const bar = pin.querySelector<HTMLElement>('[data-hscroll-bar]');
  const index = pin.querySelector<HTMLElement>('[data-hscroll-index]');
  const count = track.children.length;
  let distance = 0;
  let active = false;
  let lastP = -1;

  const setProgress = (p: number) => {
    bar?.style.setProperty('--hp', (0.12 + p * 0.88).toFixed(4));
    if (index) index.textContent = String(Math.min(count, Math.round(p * (count - 1)) + 1)).padStart(2, '0');
  };

  const measure = () => {
    active = hscrollQuery.matches;
    if (!active) {
      pin.style.height = '';
      track.style.transform = '';
      return;
    }
    distance = Math.max(0, track.scrollWidth - window.innerWidth);
    // A short hold at the end so the last card rests fully in view.
    pin.style.height = `${distance + window.innerHeight * 1.3}px`;
    lastP = -1;
  };

  measure();
  new ResizeObserver(measure).observe(track);
  window.addEventListener('resize', measure);
  hscrollQuery.addEventListener('change', measure);

  // Touch / small screens: the row is natively swipeable; keep the counter in sync.
  track.addEventListener(
    'scroll',
    () => {
      if (active) return;
      const max = track.scrollWidth - track.clientWidth;
      setProgress(max > 0 ? track.scrollLeft / max : 0);
    },
    { passive: true },
  );
  setProgress(0);

  return (vh) => {
    if (!active) return;
    const top = pin.getBoundingClientRect().top;
    if (top > vh || top < -(distance + vh)) return;
    const p = distance > 0 ? clamp01(-top / distance) : 0;
    if (Math.abs(p - lastP) < 0.0002) return;
    lastP = p;
    track.style.transform = `translate3d(${(-p * distance).toFixed(1)}px, 0, 0)`;
    setProgress(p);
  };
}

/* -------------------------------------------------------------------------- */
/*  "How we work": steps change with the scroll                                */
/* -------------------------------------------------------------------------- */

function initProcessPin(): Tick | null {
  const pin = document.querySelector<HTMLElement>('[data-process-pin]');
  const widget = pin?.querySelector<HTMLElement>('[data-process]');
  if (!pin || !widget) return null;
  const fill = widget.querySelector<HTMLElement>('[data-process-fill]');
  const steps = widget.querySelectorAll('[data-process-tab]').length;
  if (steps < 2) return null;

  let active = false;
  let travel = 0;
  let stickyTop = 0;
  let lastIndex = -1;

  const measure = () => {
    const vh = window.innerHeight;
    // Only when the whole card fits under the header.
    widget.setAttribute('data-scroll-driven', '');
    widget.style.top = '';
    const minTop = parseFloat(getComputedStyle(widget).top) || 0;
    const fits = stackQuery.matches && widget.offsetHeight + minTop + 24 <= vh;
    // Sit in the middle of the screen, but never under the header.
    stickyTop = Math.max(minTop, Math.round((vh - widget.offsetHeight) / 2));
    if (!fits) {
      active = false;
      widget.style.top = '';
      widget.removeAttribute('data-scroll-driven');
      pin.style.height = '';
      if (fill) fill.style.transform = '';
      return;
    }
    active = true;
    widget.style.top = `${stickyTop}px`;
    travel = vh * 0.55 * steps;
    pin.style.height = `${widget.offsetHeight + travel}px`;
    lastIndex = -1;
  };

  measure();
  window.addEventListener('resize', measure);
  stackQuery.addEventListener('change', measure);

  // A tab click scrolls to the middle of that step's stretch.
  widget.addEventListener('process:goto', (event) => {
    const index = (event as CustomEvent<number>).detail;
    const start = pin.getBoundingClientRect().top + window.scrollY - stickyTop;
    const y = start + ((index + 0.5) / steps) * travel;
    const lenis = (window as unknown as { __kernLenis?: { scrollTo: (y: number, o?: object) => void } }).__kernLenis;
    if (lenis) lenis.scrollTo(y, { duration: 1 });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  });

  return (vh) => {
    if (!active) return;
    const top = pin.getBoundingClientRect().top;
    if (top > vh || top < -(pin.offsetHeight + vh)) return;
    const p = clamp01((stickyTop - top) / travel);
    if (fill) fill.style.transform = `scaleX(${(0.04 + p * 0.96).toFixed(4)})`;
    const index = Math.min(steps - 1, Math.floor(p * steps));
    if (index !== lastIndex) {
      lastIndex = index;
      widget.dispatchEvent(new CustomEvent('process:select', { detail: index }));
    }
  };
}

/* -------------------------------------------------------------------------- */
/*  "Built differently": columns drift, numbers light up as they pass          */
/* -------------------------------------------------------------------------- */

function initWhyScroll(): Tick | null {
  if (reduceMotion.matches) return null;
  const grid = document.querySelector<HTMLElement>('.why__grid');
  if (!grid) return null;
  const cards = Array.from(grid.querySelectorAll<HTMLElement>('.why-card'));
  const twoCols = window.matchMedia('(min-width: 761px)');
  let lastP = -1;

  return (vh) => {
    const rect = grid.getBoundingClientRect();
    if (rect.top > vh * 1.3 || rect.bottom < -vh * 0.3) return;
    // The right column starts lower and catches up while the grid crosses the screen.
    const p = twoCols.matches ? Math.round(clamp01((vh - rect.top) / (vh * 0.9)) * 1000) / 1000 : 1;
    if (p !== lastP) {
      lastP = p;
      grid.style.setProperty('--wp', String(p));
    }
    const line = vh * 0.66;
    cards.forEach((card) => {
      const r = card.getBoundingClientRect();
      card.classList.toggle('is-lit', r.top < line && r.bottom > vh * 0.12);
    });
  };
}

/* -------------------------------------------------------------------------- */
/*  About: the photo settles and the pillars slide in with the scroll          */
/* -------------------------------------------------------------------------- */

function initAboutScroll(): Tick | null {
  if (reduceMotion.matches) return null;
  const grid = document.querySelector<HTMLElement>('.about__grid');
  if (!grid) return null;
  const frame = grid.querySelector<HTMLElement>('.about__figure-frame');
  const pillars = Array.from(grid.querySelectorAll<HTMLElement>('.about-pillar'));
  pillars.forEach((p) => p.style.setProperty('--pp', '0'));
  frame?.style.setProperty('--ap', '0');
  const last = pillars.map(() => -1);
  let lastA = -1;

  return (vh) => {
    const rect = grid.getBoundingClientRect();
    if (rect.top > vh * 1.2 || rect.bottom < -vh * 0.2) return;
    if (frame) {
      const a = Math.round(clamp01((vh - rect.top) / (rect.height * 0.8)) * 1000) / 1000;
      if (a !== lastA) {
        lastA = a;
        frame.style.setProperty('--ap', String(a));
      }
    }
    pillars.forEach((pillar, i) => {
      // Measure the untransformed slot (the parent row), not the moving card.
      const top = pillar.getBoundingClientRect().top;
      const v = Math.round(easeOut(clamp01((vh * 0.98 - top) / (vh * 0.3))) * 1000) / 1000;
      if (v !== last[i]) {
        last[i] = v;
        pillar.style.setProperty('--pp', String(v));
      }
    });
  };
}

/* -------------------------------------------------------------------------- */
/*  Footer: the giant logo kerns together at the end of the page               */
/* -------------------------------------------------------------------------- */

function initFooterMega(): Tick | null {
  if (reduceMotion.matches) return null;
  const mega = document.querySelector<HTMLElement>('[data-footer-mega]');
  if (!mega) return null;
  let last = -1;
  mega.style.setProperty('--fk', '1');

  return (vh) => {
    const rect = mega.getBoundingClientRect();
    if (rect.top > vh * 1.5) return;
    const fk = Math.round((1 - easeOut(clamp01((vh - rect.top) / (rect.height * 0.92)))) * 1000) / 1000;
    if (fk !== last) {
      last = fk;
      mega.style.setProperty('--fk', String(fk));
    }
  };
}

/* -------------------------------------------------------------------------- */
/*  Ticker that reacts to scroll velocity                                      */
/* -------------------------------------------------------------------------- */

function initMarqueeVelocity(): Tick | null {
  if (reduceMotion.matches) return null;
  const marquee = document.querySelector<HTMLElement>('.marquee');
  const track = marquee?.querySelector<HTMLElement>('.marquee__track');
  if (!marquee || !track) return null;
  let rate = 1;
  let skew = 0;

  return (vh, velocity) => {
    const top = marquee.getBoundingClientRect().top;
    if (top > vh || top < -200) return;
    const anim = track.getAnimations()[0];
    // Scrolling down pushes it forward faster, scrolling up runs it backwards.
    const targetRate = 1 + Math.max(-7, Math.min(7, velocity * 0.0045));
    rate += (targetRate - rate) * 0.12;
    skew += (Math.max(-9, Math.min(9, -velocity * 0.006)) - skew) * 0.12;
    if (anim) anim.playbackRate = Math.abs(rate) < 0.05 ? 0.05 : rate;
    marquee.style.setProperty('--mskew', `${skew.toFixed(2)}deg`);
  };
}

/* -------------------------------------------------------------------------- */

export function initScrollFx(): void {
  // The footer effect runs on every page; the rest belongs to the homepage.
  const home = document.body.dataset.page === 'home';
  const ticks = [
    ...(home
      ? [initHeadingKern(), initServiceStack(), initHorizontalWork(), initWhyScroll(), initProcessPin(), initAboutScroll(), initMarqueeVelocity()]
      : []),
    initFooterMega(),
  ].filter((t): t is Tick => Boolean(t));
  if (!ticks.length) return;

  let lastY = window.scrollY;
  let lastT = performance.now();
  let velocity = 0;
  let idle = 0;
  let raf = 0;

  const frame = (now: number) => {
    const y = window.scrollY;
    const dt = Math.max(8, now - lastT);
    const instant = ((y - lastY) / dt) * 1000; // px per second
    velocity += (instant - velocity) * 0.25;
    lastY = y;
    lastT = now;

    const vh = window.innerHeight;
    for (const tick of ticks) tick(vh, velocity);

    // Sleep once the page has settled; wake again on the next scroll/resize.
    if (Math.abs(instant) < 0.5 && Math.abs(velocity) < 2) idle += 1;
    else idle = 0;
    raf = idle > 40 ? 0 : requestAnimationFrame(frame);
  };

  const wake = () => {
    idle = 0;
    if (!raf) {
      lastT = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };

  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('resize', wake);
  wake();
}
