import { Euler, Quaternion, Vector3, type Object3D } from 'three';
import { clamp, damp, lerp, smooth } from '../core/util';
import { REST } from './phone';

/**
 * Moves the handset like something with weight: springs carry it from the
 * saddles into the air and back, it breathes while it hovers, nods along with
 * the voice, trembles with the bell and bounces a little when it lands.
 */
export class Handset {
  /** 0 on the saddles, 1 in the air. */
  lift = 0;
  /** Distance to the saddles in metres. */
  gap = 0;
  /** Called with the speed when it touches down. */
  onLand?: (speed: number) => void;
  /** Hover position and attitude; differs between layouts. */
  readonly hover = new Vector3(-0.004, 0.176, 0.004);
  readonly attitude = new Quaternion();

  private speed = 0;
  private nod = 0;
  private lean = 0;
  private alive = 0;
  private rest = 0;
  private readonly q = new Quaternion();
  private readonly sway = new Quaternion();
  private readonly euler = new Euler();
  private readonly level = new Quaternion();

  constructor(private readonly object: Object3D) {
    this.pose(-0.95, 0.3, 0.62);
  }

  /** Turn in radians: towards the viewer, around the vertical, one end up. */
  pose(x: number, y: number, z: number): void {
    this.attitude.setFromEuler(new Euler(x, y, z, 'YZX'));
  }

  jump(lift: number): void {
    this.lift = lift;
    this.speed = 0;
  }

  update(dt: number, time: number, up: boolean, voice: { level: number; tone: number }, bell: number, still: boolean): void {
    this.rest = Math.min(this.rest + dt, 0.1);
    for (; this.rest > 0; this.rest -= 1 / 240) {
      const h = 1 / 240;
      const target = up ? 1 : -0.12;
      const k = up ? 18 : 17;
      const c = up ? 6.6 : 6.6;
      this.speed += ((target - this.lift) * k - this.speed * c) * h;
      this.lift += this.speed * h;
      if (this.lift < 0) {
        this.lift = 0;
        if (this.speed < -0.12) this.onLand?.(-this.speed);
        this.speed = this.speed < -0.12 ? -this.speed * 0.34 : 0;
      }
    }

    this.alive = damp(this.alive, still ? 0 : 1, 2, dt);
    this.nod = damp(this.nod, voice.level, 9, dt);
    this.lean = damp(this.lean, voice.level * (voice.tone - 0.4), 5, dt);

    const { lift, object, euler } = this;
    // Straight up until it is clear of the saddles, only then does it turn.
    const turn = smooth(clamp((lift - 0.1) / 0.9)) + Math.max(0, lift - 1);
    const air = smooth(clamp(lift * 1.4 - 0.4));
    const breath = air * lerp(0.35, 1, this.alive);
    object.position.set(
      lerp(REST.x, this.hover.x, turn) + Math.sin(time * 0.71) * 0.0016 * breath,
      REST.y + lift * (this.hover.y - REST.y) + (Math.sin(time * 1.13) * 0.0026 + Math.sin(time * 0.53 + 1) * 0.0018) * breath + this.nod * 0.0035 * air,
      lerp(REST.z, this.hover.z, turn) + Math.sin(time * 0.87 + 2) * 0.0014 * breath,
    );
    this.gap = object.position.y - REST.y;

    this.q.copy(this.level).slerp(this.attitude, clamp(turn, 0, 1.2));
    // One end comes up first, the way a hand picks it up.
    const first = Math.sin(Math.PI * clamp(lift / 0.42)) * (up ? 0.1 : 0.045);
    euler.set(
      (Math.sin(time * 0.93 + 0.7) * 0.012 + Math.sin(time * 0.41) * 0.009) * breath - this.nod * 0.035 * air,
      Math.sin(time * 0.59 + 1.9) * 0.016 * breath + this.lean * 0.05 * air,
      first + (Math.sin(time * 0.77) * 0.012 + this.lean * 0.045) * breath,
    );
    this.sway.setFromEuler(euler);
    object.quaternion.copy(this.sway).multiply(this.q);

    if (bell > 0) {
      // Two frequencies that never quite meet read as trembling, not as sliding.
      const near = bell * (1 - air);
      object.position.y += Math.abs(Math.sin(time * 118)) * 0.0011 * near;
      object.position.x += Math.sin(time * 97) * 0.0005 * near;
      euler.set(Math.sin(time * 109) * 0.004 * near, 0, Math.sin(time * 91 + 1) * 0.0075 * near);
      object.quaternion.premultiply(this.sway.setFromEuler(euler));
    }
  }
}
