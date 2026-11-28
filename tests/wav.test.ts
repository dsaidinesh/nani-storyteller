import { describe, expect, it } from "vitest";
import { encodeWav, samplesToMs } from "@/lib/client/wav";

const ascii = (view: DataView, offset: number, length: number) =>
  String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)));

describe("encodeWav", () => {
  it("writes a 16-bit mono PCM header for 16 kHz", () => {
    const view = new DataView(encodeWav(new Float32Array(160)));
    expect(ascii(view, 0, 4)).toBe("RIFF");
    expect(ascii(view, 8, 4)).toBe("WAVE");
    expect(ascii(view, 12, 4)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(view, 36, 4)).toBe("data");
  });

  it("sizes the file from the sample count", () => {
    const buf = encodeWav(new Float32Array(1000));
    const view = new DataView(buf);
    expect(buf.byteLength).toBe(44 + 2000);
    expect(view.getUint32(4, true)).toBe(36 + 2000);
    expect(view.getUint32(40, true)).toBe(2000);
    expect(encodeWav(new Float32Array(0)).byteLength).toBe(44);
  });

  it("scales and clips samples", () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 2, -3, 0.5, NaN])));
    const at = (i: number) => view.getInt16(44 + i * 2, true);
    expect(at(0)).toBe(0);
    expect(at(1)).toBe(32767);
    expect(at(2)).toBe(-32768);
    expect(at(3)).toBe(32767);
    expect(at(4)).toBe(-32768);
    expect(at(5)).toBe(16383);
    expect(at(6)).toBe(0);
  });

  it("reports clip length in ms", () => {
    expect(samplesToMs(16000)).toBe(1000);
    expect(samplesToMs(8000)).toBe(500);
    expect(samplesToMs(0)).toBe(0);
  });
});
