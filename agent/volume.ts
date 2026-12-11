/**
 * Nani's voice volume. Testers said she was too quiet on phones even at full volume (2026-12-10): phones play
 * a call's audio at call level, and a soft storyteller voice sits well below full scale. The agent boosts her
 * speech before it is sent; loud peaks are rounded off rather than clipped.
 */

/** About +6 dB. NANI_VOLUME overrides (1 = as the voice comes, up to 3). */
export const DEFAULT_GAIN = 2;

export function outputGain(env: Record<string, string | undefined> = process.env): number {
  const v = Number(env.NANI_VOLUME);
  if (!env.NANI_VOLUME || !Number.isFinite(v)) return DEFAULT_GAIN;
  return Math.min(3, Math.max(1, v));
}

/** Above this (of full scale) peaks are softened instead of growing straight. */
const KNEE = 0.7;

/** 16-bit samples made `gain` times louder, with a soft limit so nothing clips. Pass `out = samples` to work in place. */
export function louder(samples: Int16Array, gain: number, out: Int16Array = new Int16Array(samples.length)): Int16Array {
  for (let i = 0; i < samples.length; i++) {
    const x = (samples[i]! / 32768) * gain;
    const a = Math.abs(x);
    const y = a <= KNEE ? a : KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE));
    out[i] = Math.max(-32767, Math.min(32767, Math.round(Math.sign(x) * y * 32768)));
  }
  return out;
}
