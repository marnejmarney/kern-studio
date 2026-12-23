import { clamp, rng, smooth } from '../core/util';

/**
 * Turns a sentence into the loudness curve of somebody saying it: one beat per
 * syllable, stress on the first one of a word, longer vowels, breaths at commas
 * and full stops, and a voice that sinks towards the end of a sentence.
 */
export interface Syllable {
  at: number;
  length: number;
  level: number;
  /** 0 dark (u, o) .. 1 bright (i, e); shapes the pattern of the wave. */
  tone: number;
}

export interface Utterance {
  syllables: Syllable[];
  /** Seconds from the first to the last sound. */
  length: number;
}

// One vowel or a diphthong; r and l carry a syllable between consonants (čtvrtek, vlk).
const BEATS = /ou|au|eu|ai|ea|ee|oo|[aáeéěiíoóuúůyý]|(?<=[^aáeéěiíoóuúůyý\s])[rl](?=[^aáeéěiíoóuúůyý\s]|$)/giu;
const TONES: Record<string, number> = { u: 0, ú: 0.05, ů: 0.05, o: 0.2, ó: 0.2, a: 0.45, á: 0.5, r: 0.55, l: 0.4, e: 0.7, é: 0.75, ě: 0.8, y: 0.95, ý: 1, i: 0.95, í: 1 };
const LONG = /ou|au|eu|ai|ea|ee|oo|[áéíóúůý]/iu;
const PAUSES: Record<string, number> = { ',': 1.5, ';': 2, ':': 2, '–': 1.4, '—': 1.4, '.': 3, '!': 3, '?': 3, '…': 3.4 };

export function utter(text: string, seconds?: number): Utterance {
  let seed = 7;
  for (let i = 0; i < text.length; i++) seed = (seed * 31 + text.charCodeAt(i)) | 0;
  const random = rng(seed);
  const beats: { at: number; units: number; level: number; tone: number }[] = [];
  let at = 0;
  let sentence = 0;

  for (const word of text.trim().split(/\s+/)) {
    const digits = word.match(/\d/g)?.length ?? 0;
    const found = [...(word.match(BEATS) ?? []), ...Array.from({ length: digits * 2 }, (_, i) => 'eia'[i % 3])];
    if (!found.length && /[\p{L}]/u.test(word)) found.push('e');
    found.forEach((sound, i) => {
      const units = (LONG.test(sound) ? 1.35 : 1) * (0.88 + random() * 0.24);
      const stress = i === 0 ? 1 : i % 2 ? 0.62 : 0.78;
      const sink = 1 - 0.3 * clamp(sentence / 16);
      beats.push({ at, units, level: stress * sink * (0.84 + random() * 0.3), tone: TONES[sound[0].toLowerCase()] ?? 0.5 });
      at += units;
      sentence += 1;
    });
    at += found.length ? 0.14 : 0;
    const pause = PAUSES[word.slice(-1)];
    if (pause) {
      at += pause;
      if (pause >= 3) sentence = 0;
    }
  }
  const tail = PAUSES[text.trim().slice(-1)] ?? 0;
  const total = Math.max(1, at - tail);
  const natural = total * 0.165;
  const length = seconds ? Math.max(0.5, Math.min(seconds - 0.3, natural * 1.35)) : natural;
  const unit = length / total;
  return { length, syllables: beats.map((b) => ({ at: b.at * unit, length: b.units * unit, level: Math.min(1, b.level), tone: b.tone })) };
}

const ATTACK = 0.045;

/** Loudness (0..1) and tone at time t of an utterance. */
export function listen(u: Utterance, t: number, out: { level: number; tone: number; index: number }): void {
  out.level = 0;
  out.index = 0;
  const { syllables } = u;
  for (let i = 0; i < syllables.length; i++) {
    const s = syllables[i];
    const x = t - s.at;
    if (x < 0) break;
    if (x > 0.9) continue;
    const hold = s.length * 0.35;
    const level = s.level * (x < ATTACK ? smooth(x / ATTACK) : Math.exp(-Math.max(0, x - ATTACK - hold) / (0.035 + s.length * 0.3)));
    if (level > out.level * 0.6 || i === 0) {
      out.tone = s.tone;
      out.index = i;
    }
    out.level = Math.max(out.level, level);
  }
}
