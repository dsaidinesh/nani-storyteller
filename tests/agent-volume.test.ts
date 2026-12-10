import { describe, it, expect } from "vitest";
import { DEFAULT_GAIN, louder, outputGain } from "../agent/volume";

describe("Nani's voice volume (testers: too quiet on phones even at full volume)", () => {
  it("makes ordinary speech louder by the gain", () => {
    const out = louder(Int16Array.from([1000, -1000, 0, 5000]), 2);
    expect(Array.from(out)).toEqual([2000, -2000, 0, 10000]);
  });

  it("never clips: loud peaks are softened and stay in range, still in order", () => {
    const peaks = Int16Array.from([16000, 20000, 30000, 32767, -32768]);
    const out = Array.from(louder(peaks, 2));
    for (const v of out) expect(Math.abs(v)).toBeLessThanOrEqual(32767);
    expect(out[0]).toBeLessThan(out[1]);
    expect(out[1]).toBeLessThan(out[2]);
    expect(out[4]).toBeLessThan(0);
  });

  it("gain comes from NANI_VOLUME, kept within 1-3", () => {
    expect(outputGain({})).toBe(DEFAULT_GAIN);
    expect(outputGain({ NANI_VOLUME: "2.5" })).toBe(2.5);
    expect(outputGain({ NANI_VOLUME: "9" })).toBe(3);
    expect(outputGain({ NANI_VOLUME: "0.2" })).toBe(1);
    expect(outputGain({ NANI_VOLUME: "loud" })).toBe(DEFAULT_GAIN);
  });
});
