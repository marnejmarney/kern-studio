import type { StageInput } from './types';
import { clamp, damp } from './util';

const SKIP = 'a, button, input, select, textarea, label, summary, [data-no-drag]';

/** Pointer, drag (with inertia) and tap handling for one stage. */
export class PointerInput {
  readonly state: StageInput = { px: 0, py: 0, dragX: 0, dragY: 0, dragging: false, scroll: 0, track: 0 };
  private tx = 0;
  private ty = 0;
  private vx = 0;
  private vy = 0;
  private lastX = 0;
  private lastY = 0;
  private moved = 0;
  private sideways = 0;
  private id: number | null = null;
  private readonly off: (() => void)[] = [];

  constructor(
    private readonly el: HTMLElement,
    surface: HTMLElement,
    interactive: boolean,
    private readonly wake: () => void,
    private readonly tap?: (x: number, y: number) => void,
  ) {
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, handler as EventListener, options);
      this.off.push(() => target.removeEventListener(type, handler as EventListener, options));
    };

    if (window.matchMedia('(pointer: fine)').matches) {
      on(window, 'pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) return;
        this.tx = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
        this.ty = clamp(1 - ((e.clientY - r.top) / Math.max(1, r.height)) * 2, -1, 1);
        this.wake();
      }, { passive: true });
    }
    if (!interactive) return;

    // Vertical swipes keep scrolling the page and two fingers zoom it; horizontal swipes turn the scene.
    surface.style.touchAction = 'pan-y pinch-zoom';
    surface.classList.add('is-draggable');
    on(surface, 'pointerdown', (e) => {
      if (e.button !== 0 || (e.target as Element).closest(SKIP)) return;
      this.id = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.moved = this.sideways = 0;
      this.vx = this.vy = 0;
    });
    // Followed on the window: the pointer may slide onto a headline over the picture before the drag has begun.
    on(window, 'pointermove', (e) => {
      if (e.pointerId !== this.id) return;
      if (e.pointerType === 'mouse' && !e.buttons) return end(e); // let go where the page could not see it
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);
      this.sideways += Math.abs(dx);
      // A finger that moves mostly up or down is scrolling.
      if (!this.state.dragging && this.moved > 5 && (e.pointerType !== 'touch' || this.sideways > this.moved / 2)) {
        this.state.dragging = true;
        surface.classList.add('is-dragging');
        surface.setPointerCapture(e.pointerId);
      }
      if (!this.state.dragging) return;
      const scale = Math.PI / Math.max(320, this.el.clientWidth);
      this.vx = dx * scale * 1.15;
      this.vy = dy * scale * 0.8;
      this.state.dragX += this.vx;
      this.state.dragY += this.vy;
      this.wake();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.id) return;
      this.id = null;
      if (!this.state.dragging && e.type === 'pointerup' && this.moved <= 5 && this.tap) {
        const r = el.getBoundingClientRect();
        this.tap(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
      }
      if (e.type === 'pointercancel') this.vx = this.vy = 0; // the browser took the gesture over
      this.state.dragging = false;
      surface.classList.remove('is-dragging');
      this.wake();
    };
    on(window, 'pointerup', end);
    on(window, 'pointercancel', end);
    on(el, 'keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.target !== el) return;
      e.preventDefault();
      this.vx = clamp(this.vx + (e.key === 'ArrowLeft' ? -0.05 : 0.05), -0.08, 0.08); // a held key does not spin it wildly
      this.wake();
    });
  }

  /** Still settling after the visitor let go. */
  get active(): boolean {
    return this.state.dragging || Math.abs(this.vx) > 1e-4 || Math.abs(this.tx - this.state.px) > 1e-3 || Math.abs(this.ty - this.state.py) > 1e-3;
  }

  update(dt: number, track?: HTMLElement): StageInput {
    const s = this.state;
    s.px = damp(s.px, this.tx, 5, dt);
    s.py = damp(s.py, this.ty, 5, dt);
    if (!s.dragging) {
      s.dragX += this.vx * dt * 60;
      s.dragY += this.vy * dt * 60;
      const k = Math.exp(-4.2 * dt);
      this.vx = Math.abs(this.vx) < 1e-5 ? 0 : this.vx * k;
      this.vy = Math.abs(this.vy) < 1e-5 ? 0 : this.vy * k;
    }
    const r = this.el.getBoundingClientRect();
    s.scroll = clamp(-r.top / Math.max(1, r.height));
    if (track) {
      const t = track.getBoundingClientRect();
      s.track = clamp(-t.top / Math.max(1, t.height - window.innerHeight));
    }
    return s;
  }

  dispose(): void {
    this.off.forEach((fn) => fn());
  }
}
