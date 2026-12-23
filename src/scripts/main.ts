import Lenis from 'lenis';
import { initHeroGlass } from './hero-glass';
import { initSignature } from './signature';
import { initScrollFx } from './scroll-fx';

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

type LenisInstance = InstanceType<typeof Lenis>;
declare global {
  interface Window {
    __kernLenis?: LenisInstance | null;
  }
}

/* -------------------------------------------------------------------------- */
/*  Smooth scrolling (Lenis)                                                   */
/* -------------------------------------------------------------------------- */

let lenis: LenisInstance | null = null;

function initSmoothScroll(): void {
  if (prefersReducedMotion.matches) {
    window.__kernLenis = null;
    return;
  }

  // Do not initialise Lenis inside iframes or for bots without a real viewport
  if (window.innerWidth < 320) return;

  lenis = new Lenis({
    autoRaf: true,
    lerp: 0.095,
    wheelMultiplier: 0.95,
    touchMultiplier: 1.25,
    smoothWheel: true,
    syncTouch: false,
  });
  window.__kernLenis = lenis;
}

function scrollToTarget(target: HTMLElement, updateHash = true): void {
  const header = document.querySelector<HTMLElement>('[data-header]');
  const offset = -((header?.offsetHeight ?? 0) + 8);

  if (lenis) {
    lenis.scrollTo(target, { offset, duration: 1.35 });
  } else {
    const top = target.getBoundingClientRect().top + window.scrollY + offset;
    window.scrollTo({ top, behavior: prefersReducedMotion.matches ? 'auto' : 'smooth' });
  }

  if (updateHash) {
    const id = target.id;
    if (id) history.replaceState(null, '', `${location.pathname}${location.search}#${id}`);
  }
}

/** The page we are on, even when the visitor came with tracking parameters (?fbclid=…, ?utm_source=…). */
const isThisPage = (url: URL): boolean =>
  url.origin === location.origin && url.pathname === location.pathname && (!url.search || url.search === location.search);

function initAnchorLinks(): void {
  document.addEventListener('click', (event) => {
    const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;

    const href = anchor.getAttribute('href');
    if (!href) return;

    const prefill = anchor.dataset.prefill;
    if (prefill) {
      window.dispatchEvent(new CustomEvent('kern:prefill', { detail: prefill }));
    }

    // Same-page hash link
    if (href.startsWith('#')) {
      if (href === '#') return;
      const target = document.querySelector<HTMLElement>(href);
      if (!target) return;
      event.preventDefault();
      scrollToTarget(target);
      return;
    }

    // Link to a section of this page
    try {
      const url = new URL(anchor.href, location.href);
      if (isThisPage(url) && url.hash) {
        const target = document.querySelector<HTMLElement>(url.hash);
        if (target) {
          event.preventDefault();
          scrollToTarget(target);
        }
      }
    } catch {
      /* ignore malformed URLs */
    }
  });

  document.querySelectorAll<HTMLElement>('[data-back-to-top]').forEach((button) => {
    button.addEventListener('click', () => {
      if (lenis) lenis.scrollTo(0, { duration: 1.5 });
      else window.scrollTo({ top: 0, behavior: prefersReducedMotion.matches ? 'auto' : 'smooth' });
    });
  });
}

/* -------------------------------------------------------------------------- */
/*  Header: scroll state, progress bar, scroll spy                             */
/* -------------------------------------------------------------------------- */

function initHeader(): void {
  const header = document.querySelector<HTMLElement>('[data-header]');
  const progress = document.querySelector<HTMLElement>('[data-scroll-progress]');
  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('.nav-desktop [data-nav]'));
  const spySections = Array.from(document.querySelectorAll<HTMLElement>('[data-spy]'));
  let ticking = false;

  const update = () => {
    ticking = false;
    const y = window.scrollY || document.documentElement.scrollTop;

    if (header) header.classList.toggle('is-scrolled', y > 24);

    if (progress) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      progress.style.transform = `scaleX(${ratio})`;
    }

    if (spySections.length && navLinks.length) {
      const probe = y + (header?.offsetHeight ?? 0) + window.innerHeight * 0.32;
      let current = spySections[0].dataset.spy ?? '';
      for (const section of spySections) {
        if (section.offsetTop <= probe) current = section.dataset.spy ?? current;
      }
      if (y + window.innerHeight >= document.documentElement.scrollHeight - 4) {
        current = spySections[spySections.length - 1].dataset.spy ?? current;
      }
      navLinks.forEach((link) => {
        const active = link.dataset.nav === current;
        link.classList.toggle('is-active', active);
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }
  };

  const requestUpdate = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate);
  update();
}

/* -------------------------------------------------------------------------- */
/*  Mobile menu                                                                */
/* -------------------------------------------------------------------------- */

function initMobileMenu(): void {
  const toggle = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const menu = document.querySelector<HTMLElement>('[data-mobile-menu]');
  if (!toggle || !menu) return;

  const labelOpen = toggle.dataset.labelOpen ?? 'Open menu';
  const labelClose = toggle.dataset.labelClose ?? 'Close menu';
  const body = document.body;
  let isOpen = false;

  const focusable = () =>
    Array.from(menu.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );

  const open = () => {
    if (isOpen) return;
    isOpen = true;
    menu.inert = false;
    menu.removeAttribute('aria-hidden');
    menu.classList.add('is-open');
    toggle.classList.add('is-active');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', labelClose);
    body.classList.add('menu-open');
    lenis?.stop();
    window.setTimeout(() => focusable()[0]?.focus({ preventScroll: true }), 200);
  };

  const close = (returnFocus = true) => {
    if (!isOpen) return;
    isOpen = false;
    menu.classList.remove('is-open');
    menu.setAttribute('aria-hidden', 'true');
    menu.inert = true;
    toggle.classList.remove('is-active');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', labelOpen);
    body.classList.remove('menu-open');
    lenis?.start();
    if (returnFocus) toggle.focus({ preventScroll: true });
  };

  toggle.addEventListener('click', () => (isOpen ? close() : open()));

  menu.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((link) => {
    link.addEventListener('click', () => {
      const href = link.getAttribute('href') ?? '';
      if (href.startsWith('#')) {
        // Let the global anchor handler scroll after unlocking the page.
        close(false);
      } else {
        close(false);
      }
    });
  });

  document.addEventListener('keydown', (event) => {
    if (!isOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 960 && isOpen) close(false);
  });
}

/* -------------------------------------------------------------------------- */
/*  Scroll-triggered reveals & line masks                                      */
/* -------------------------------------------------------------------------- */

function initReveals(): void {
  const elements = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal], [data-reveal-lines]'));
  if (!elements.length) return;

  if (!('IntersectionObserver' in window) || prefersReducedMotion.matches) {
    elements.forEach((el) => el.classList.add('is-inview'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-inview');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.08, rootMargin: '0px 0px -6% 0px' },
  );

  elements.forEach((el) => {
    // Elements already inside the first viewport reveal immediately after load
    observer.observe(el);
  });
}

/* -------------------------------------------------------------------------- */
/*  Custom cursor                                                              */
/* -------------------------------------------------------------------------- */

function initCursor(): void {
  const cursor = document.querySelector<HTMLElement>('[data-cursor-root]');
  if (!cursor) return;
  if (!finePointer.matches || prefersReducedMotion.matches) return;

  const dot = cursor.querySelector<HTMLElement>('.cursor__dot');
  const ring = cursor.querySelector<HTMLElement>('.cursor__ring');
  const frame = cursor.querySelector<HTMLElement>('.cursor__frame');
  const label = cursor.querySelector<HTMLElement>('.cursor__label');
  if (!dot || !ring || !frame || !label) return;

  document.documentElement.classList.add('has-cursor');

  let mouseX = window.innerWidth / 2;
  let mouseY = window.innerHeight / 2;
  let ringX = mouseX;
  let ringY = mouseY;
  // The viewfinder frame eases towards the hovered element's box.
  const box = { x: mouseX, y: mouseY, w: 0, h: 0 };
  let linkEl: Element | null = null;
  let visible = false;
  let raf = 0;
  const PAD = 7;

  const render = () => {
    ringX += (mouseX - ringX) * 0.2;
    ringY += (mouseY - ringY) * 0.2;
    dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
    ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;

    let tx = mouseX;
    let ty = mouseY;
    let tw = 0;
    let th = 0;
    if (linkEl) {
      const r = linkEl.getBoundingClientRect();
      tx = r.left - PAD;
      ty = r.top - PAD;
      tw = r.width + PAD * 2;
      th = r.height + PAD * 2;
    }
    const k = linkEl ? 0.24 : 0.32;
    box.x += (tx - box.x) * k;
    box.y += (ty - box.y) * k;
    box.w += (tw - box.w) * k;
    box.h += (th - box.h) * k;
    frame.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`;
    frame.style.width = `${box.w}px`;
    frame.style.height = `${box.h}px`;
    raf = requestAnimationFrame(render);
  };

  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      mouseX = event.clientX;
      mouseY = event.clientY;
      if (!visible) {
        visible = true;
        ringX = mouseX;
        ringY = mouseY;
        box.x = mouseX;
        box.y = mouseY;
        cursor.classList.add('is-active');
        if (!raf) raf = requestAnimationFrame(render);
      }

      const target = event.target as Element | null;
      const viewTarget = target?.closest<HTMLElement>('[data-cursor="view"]');
      const linkTarget = target?.closest('a, button, [role="button"], [data-cursor="link"], summary, label');
      const formTarget = target?.closest('input, textarea, select');

      linkEl = linkTarget && !viewTarget ? linkTarget : null;
      cursor.classList.toggle('is-view', Boolean(viewTarget));
      cursor.classList.toggle('is-link', Boolean(linkEl));
      cursor.classList.toggle('is-hidden', Boolean(formTarget));

      if (viewTarget) {
        label.textContent = viewTarget.dataset.cursorLabel ?? 'View';
      }
    },
    { passive: true },
  );

  document.addEventListener('pointerleave', () => {
    visible = false;
    linkEl = null;
    cursor.classList.remove('is-active');
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  });

  window.addEventListener('blur', () => {
    visible = false;
    cursor.classList.remove('is-active');
  });

  document.addEventListener('pointerdown', () => cursor.classList.add('is-pressed'));
  document.addEventListener('pointerup', () => cursor.classList.remove('is-pressed'));
}

/* -------------------------------------------------------------------------- */
/*  Magnetic buttons                                                           */
/* -------------------------------------------------------------------------- */

function initMagnetic(): void {
  if (!finePointer.matches || prefersReducedMotion.matches) return;
  const items = Array.from(document.querySelectorAll<HTMLElement>('[data-magnetic]'));
  const strength = 0.22;

  items.forEach((item) => {
    let rect: DOMRect | null = null;

    const enter = () => {
      rect = item.getBoundingClientRect();
      item.style.transition = 'transform 0.2s ease-out';
    };

    const move = (event: PointerEvent) => {
      if (!rect) rect = item.getBoundingClientRect();
      const relX = event.clientX - (rect.left + rect.width / 2);
      const relY = event.clientY - (rect.top + rect.height / 2);
      const x = Math.max(-12, Math.min(12, relX * strength));
      const y = Math.max(-8, Math.min(8, relY * strength));
      item.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };

    const leave = () => {
      rect = null;
      item.style.transition = 'transform 0.7s cubic-bezier(0.16, 1, 0.3, 1)';
      item.style.transform = 'translate3d(0, 0, 0)';
    };

    item.addEventListener('pointerenter', enter);
    item.addEventListener('pointermove', move);
    item.addEventListener('pointerleave', leave);
    item.addEventListener('blur', leave);
  });
}

/* -------------------------------------------------------------------------- */
/*  Pointer tilt for cards & visual panels                                     */
/* -------------------------------------------------------------------------- */

function initTilt(): void {
  if (!finePointer.matches || prefersReducedMotion.matches) return;
  const items = Array.from(document.querySelectorAll<HTMLElement>('[data-tilt]'));

  items.forEach((item) => {
    const max = Number(item.dataset.tilt) || 3.2;
    let rect: DOMRect | null = null;

    const enter = () => {
      rect = item.getBoundingClientRect();
    };
    const move = (event: PointerEvent) => {
      if (!rect) rect = item.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width - 0.5;
      const py = (event.clientY - rect.top) / rect.height - 0.5;
      item.style.setProperty('--ry', `${(px * max).toFixed(2)}deg`);
      item.style.setProperty('--rx', `${(-py * max).toFixed(2)}deg`);
      item.style.setProperty('--mx', `${((px + 0.5) * 100).toFixed(1)}%`);
      item.style.setProperty('--my', `${((py + 0.5) * 100).toFixed(1)}%`);
    };
    const leave = () => {
      rect = null;
      item.style.setProperty('--ry', '0deg');
      item.style.setProperty('--rx', '0deg');
      item.style.setProperty('--mx', '50%');
      item.style.setProperty('--my', '50%');
    };

    item.addEventListener('pointerenter', enter);
    item.addEventListener('pointermove', move);
    item.addEventListener('pointerleave', leave);
  });
}

/* -------------------------------------------------------------------------- */
/*  Page transitions (fade veil on same-origin navigation)                     */
/* -------------------------------------------------------------------------- */

function initPageTransitions(): void {
  // Incoming veil cleanup
  requestAnimationFrame(() => {
    document.documentElement.classList.remove('is-entering');
    try {
      sessionStorage.removeItem('kern:transition');
    } catch {
      /* ignore */
    }
  });

  window.addEventListener('pageshow', () => {
    document.body.classList.remove('is-leaving');
    document.documentElement.classList.remove('is-entering');
  });

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    if (anchor.target && anchor.target !== '_self') return;
    if (anchor.hasAttribute('download')) return;

    let url: URL;
    try {
      url = new URL(anchor.href, location.href);
    } catch {
      return;
    }
    if (url.origin !== location.origin) return;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    // Same document / only hash change -> smooth scroll handles it
    if (isThisPage(url)) return;
    // Only intercept http(s) navigations to HTML documents
    if (/\.[a-z0-9]{2,5}$/i.test(url.pathname) && !url.pathname.endsWith('.html')) return;

    if (prefersReducedMotion.matches) return;

    event.preventDefault();
    document.body.classList.add('is-leaving');
    try {
      sessionStorage.setItem('kern:transition', '1');
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      location.href = url.href;
      // The other page did not come (no connection, visitor pressed Stop): give this one back.
      window.setTimeout(() => document.body.classList.remove('is-leaving'), 8000);
    }, 320);
  });
}

/* -------------------------------------------------------------------------- */
/*  Runtime configuration (public/config.js)                                   */
/* -------------------------------------------------------------------------- */

interface KernConfig {
  contactEndpoint?: string;
  contactEmail?: string;
  contactPhone?: string;
  instagramUrl?: string;
  linkedinUrl?: string;
  [key: string]: unknown;
}

function getConfig(): KernConfig {
  return ((window as unknown as { KERN_CONFIG?: KernConfig }).KERN_CONFIG ?? {}) as KernConfig;
}

function initConfigLinks(): void {
  const config = getConfig();
  const email = (config.contactEmail ?? '').trim();

  if (email) {
    document.querySelectorAll<HTMLElement>('[data-config-email]').forEach((el) => {
      el.textContent = email;
    });
    document.querySelectorAll<HTMLAnchorElement>('[data-config-email-link]').forEach((el) => {
      el.href = `mailto:${email}`;
    });
  }

  const phone = (config.contactPhone ?? '').trim();
  if (phone) {
    const phoneHref = `tel:${phone.replace(/[^\d+]/g, '')}`;
    document.querySelectorAll<HTMLElement>('[data-config-phone]').forEach((el) => {
      el.textContent = phone;
    });
    document.querySelectorAll<HTMLAnchorElement>('[data-config-phone-link]').forEach((el) => {
      el.href = phoneHref;
    });
  }

  const socials: Record<string, string | undefined> = {
    instagram: config.instagramUrl,
    linkedin: config.linkedinUrl,
  };
  document.querySelectorAll<HTMLAnchorElement>('[data-config-social]').forEach((el) => {
    const url = socials[el.dataset.configSocial ?? ''];
    if (url) {
      el.href = url;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Init                                                                       */
/* -------------------------------------------------------------------------- */

function init(): void {
  initConfigLinks();
  initSmoothScroll();
  initAnchorLinks();
  initHeader();
  initMobileMenu();
  initReveals();
  initCursor();
  initMagnetic();
  initTilt();
  initPageTransitions();
  // The first WebGL canvas of a browser session can hold a page up for half a second.
  // So the page is shown first, then the glass starts, and only then things begin to move.
  const glass = new Promise<void>((resolve) => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          void initHeroGlass();
          resolve();
        }),
      ),
    );
  });
  initSignature(glass);
  initScrollFx();

  // Hero text entrance — starts once fonts are ready (or after a short fallback)
  const start = () => document.documentElement.classList.add('is-ready');
  if (document.fonts?.ready) {
    Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 550))]).then(() =>
      requestAnimationFrame(start),
    );
  } else {
    window.setTimeout(start, 120);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

prefersReducedMotion.addEventListener?.('change', () => {
  if (prefersReducedMotion.matches) {
    lenis?.destroy();
    lenis = null;
    window.__kernLenis = null;
  }
});
