import { listen, utter, type Utterance } from './speech';

export type CallState = 'idle' | 'ringing' | 'answered' | 'listening' | 'speaking' | 'paused' | 'ended';
export type Who = 'ai' | 'caller';

export interface Step {
  state: CallState;
  /** Seconds. Sentences may leave it out: then they take as long as saying them. */
  length?: number;
  text?: string;
}

/** What a line of the simulated call on the page looks like (see src/scripts/ai-demo.ts). */
export interface DemoLine {
  state: 'idle' | 'playing' | 'paused' | 'ended';
  who: Who | null;
  text: string;
  seconds: number;
}

interface Voice {
  who: Who;
  start: number;
  utterance: Utterance;
}

/** "brr-brr": two short bursts, then silence. */
const BURSTS = [0, 0.36];
const BURST = 0.25;
export const RING = 1.7; // seconds from one double ring to the next

/** Keeps track of the call: who speaks, how loud, whether the handset is up, how long it lasts. */
export class Director {
  state: CallState = 'idle';
  time = 0;
  /** Where the handset should be. */
  lifted = false;
  /** Seconds since the call was answered; stops when it ends. */
  seconds = 0;
  onChange?: (state: CallState) => void;

  private since = 0;
  private counting = false;
  private rang = -1;
  private voices: Voice[] = [];
  private queue: Step[] = [];
  private end = Infinity;
  private after?: () => void;
  private bumps: { at: number; size: number }[] = [];
  private readonly heard = { level: 0, tone: 0, index: 0 };

  /** Runs a prepared call; `after` is called when its last step is over. */
  play(steps: Step[], after?: () => void): void {
    this.queue = [...steps];
    this.after = after;
    this.next();
  }

  /** Forget the prepared call. */
  clear(): void {
    this.queue = [];
    this.after = undefined;
    this.end = Infinity;
  }

  private next(): void {
    const step = this.queue.shift();
    if (!step) {
      const { after } = this;
      this.clear();
      after?.();
      return;
    }
    const utterance = step.text ? utter(step.text, step.length) : undefined;
    this.set(step.state, utterance);
    this.end = this.time + (step.length ?? (utterance ? utterance.length + 0.45 : 1));
  }

  set(state: CallState, utterance?: Utterance): void {
    const { time } = this;
    // Whoever spoke before falls silent.
    this.voices = this.voices.filter((v) => time - v.start < v.utterance.length + 2.2);
    if (utterance) this.voices.push({ who: state === 'listening' ? 'caller' : 'ai', start: time + 0.06, utterance });
    if (state === 'ringing') {
      this.rang = time;
      this.lifted = false;
      this.counting = false;
      this.seconds = 0;
    } else if (state === 'answered' || state === 'listening' || state === 'speaking') {
      this.lifted = true;
      this.counting = true;
    } else if (state === 'paused') {
      this.counting = false;
    } else {
      this.lifted = false;
      this.counting = false;
      if (state === 'idle') this.seconds = 0;
    }
    if (state !== 'listening' && state !== 'speaking') this.hush();
    const changed = state !== this.state;
    this.state = state;
    this.since = time;
    if (changed) this.onChange?.(state);
  }

  /** Cuts off a sentence in the middle. */
  private hush(): void {
    const last = this.voices[this.voices.length - 1];
    if (!last) return;
    const said = this.time - last.start;
    last.utterance = { ...last.utterance, syllables: last.utterance.syllables.filter((s) => s.at < said) };
  }

  /** Keeps ringing until somebody picks up (or gives up); hangs up first if there is a call. */
  alarm(): void {
    const ring: Step[] = [{ state: 'ringing', length: 7 }, { state: 'ended', length: 1 }, { state: 'idle', length: 1e9 }];
    this.play(this.lifted ? [{ state: 'ended', length: 0.8 }, ...ring] : ring);
  }

  /** Hangs up if needed and stays quiet. */
  rest(): void {
    if (this.lifted || this.state === 'ringing') this.play([{ state: 'ended', length: 2.6 }, { state: 'idle', length: 1e9 }]);
    else if (this.state !== 'ended') {
      this.clear();
      this.set('idle');
    }
  }

  /** The simulated call in the page leads. With `still` every state is one picture without the way there. */
  follow(line: DemoLine, still = false): void {
    const { state, who } = line;
    if (state === 'playing' && who) {
      this.clear();
      this.set(who === 'ai' ? 'speaking' : 'listening', utter(line.text, line.seconds));
    } else if (state === 'playing') {
      if (this.lifted || still) {
        this.clear();
        this.set('answered');
      } else if (this.state === 'ringing') {
        this.queue = [{ state: 'answered', length: 1e9 }];
        this.end = this.time + 0.2;
      } else {
        // The first line of the demo comes after 0.8 s: one double ring, then somebody picks up.
        this.play([{ state: 'ringing', length: 0.68 }, { state: 'answered', length: 1e9 }]);
      }
    } else if (state === 'paused') {
      this.clear();
      if (who) this.lifted = true; // somebody was talking, so the call goes on later
      this.set(this.lifted ? 'paused' : 'idle');
    } else if (still) {
      this.clear();
      this.set('idle');
    } else if (state === 'ended') {
      this.play([{ state: 'ended', length: 3.4 }, { state: 'idle', length: 1e9 }]);
    } else {
      this.rest();
    }
  }

  /** The handset touches the table: one ripple. */
  bump(size: number): void {
    this.bumps.push({ at: this.time, size });
    if (this.bumps.length > 6) this.bumps.shift();
  }

  update(dt: number): void {
    this.time += dt;
    if (this.counting) this.seconds += dt;
    // A new double ring while it keeps ringing
    if (this.state === 'ringing' && this.time - this.rang > RING) this.rang += RING;
    if (this.time >= this.end) this.next();
  }

  get age(): number {
    return this.time - this.since;
  }

  /** Loudness of the bell at a moment, 0..1. */
  bell(at = this.time): number {
    if (this.rang < 0) return 0;
    for (const burst of BURSTS) {
      const x = at - this.rang - burst;
      if (x >= 0 && x < BURST) return Math.min(1, x / 0.03) * Math.min(1, (BURST - x) / 0.09);
    }
    return 0;
  }

  /** Loudness of one speaker at a moment, with the tone and the number of the syllable. */
  voice(who: Who, at = this.time): { level: number; tone: number; index: number } {
    const { heard } = this;
    heard.level = 0;
    for (const v of this.voices) {
      if (v.who !== who || at < v.start || at > v.start + v.utterance.length + 0.8) continue;
      listen(v.utterance, at - v.start, heard);
    }
    return heard;
  }

  /** Everything else that sends a ripple across the table. */
  thud(at = this.time): number {
    let sum = 0;
    for (const b of this.bumps) {
      const x = at - b.at;
      if (x >= 0 && x < 0.5) sum += b.size * Math.exp(-x * 16) * Math.min(1, x / 0.02);
    }
    return sum;
  }
}
