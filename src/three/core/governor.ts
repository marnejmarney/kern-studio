/**
 * Adaptive resolution: watches the time between frames and lowers or raises the
 * canvas resolution so that the motion stays smooth on weaker graphics.
 */
export class Governor {
  dpr: number;
  private warm = 30; // the first frames after (re)starting say nothing about the scene
  private total = 0;
  private count = 0;
  private steady = 0;
  private raises = 0;
  private stalls = 0;
  private pace = 1; // 2 when the browser itself draws only 30 times a second (iPhone in low power mode)

  constructor(
    private max: number,
    private readonly min: number,
    /** Called when `dpr` has changed. */
    private readonly changed: () => void,
    /** Called once when even the lowest resolution is far too slow. */
    private readonly tooSlow: () => void,
  ) {
    this.dpr = max;
    const gaps: number[] = [];
    let last = 0;
    const tick = (now: number) => {
      if (last) gaps.push(now - last);
      last = now;
      if (gaps.length < 30) requestAnimationFrame(tick);
      else if (gaps.sort((a, b) => a - b)[3] > 28) this.pace = 2; // not even the shortest gaps are short
    };
    requestAnimationFrame(tick);
  }

  /** The window or the zoom of the page has changed: a new highest resolution, at the same share of it. */
  limit(max: number): void {
    if (Math.abs(max - this.max) < 0.01) return;
    this.dpr = Math.max(Math.min(this.min, max), (this.dpr / this.max) * max);
    this.max = max;
  }

  restart(): void {
    this.warm = 30;
    this.total = this.count = 0;
  }

  frame(ms: number): void {
    if (ms > 250) {
      // A tab switch or a one-off stall; several in a row mean that this device cannot do it.
      this.stalls += 1;
      if (this.stalls === 6) this.tooSlow();
      return;
    }
    this.stalls = 0;
    if (this.warm > 0) {
      this.warm -= 1;
      return;
    }
    this.total += ms;
    this.count += 1;
    if (this.count < 40) return;
    const average = this.total / this.count / this.pace;
    this.total = this.count = 0;
    const min = Math.min(this.min, this.max);
    this.steady = average < 20.5 ? this.steady + 1 : 0;
    if (average > 21 && this.dpr > min) {
      this.dpr = Math.max(min, this.dpr * (average > 34 ? 0.72 : 0.86));
      this.changed();
    } else if (average > 60) {
      this.tooSlow();
    } else if (this.steady >= 6 && this.dpr < this.max && this.raises < 2) {
      // Smooth for a while (the slow-down may have been the page loading): try one step up, twice at most.
      this.raises += 1;
      this.steady = 0;
      this.dpr = Math.min(this.max, this.dpr * 1.16);
      this.changed();
    }
  }
}
