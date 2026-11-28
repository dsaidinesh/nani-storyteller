// Float32 samples (-1..1) -> 16-bit PCM mono WAV. Pure, so it is unit-tested.

export const VAD_SAMPLE_RATE = 16000;

/** Encodes mono samples as a 44-byte-header PCM WAV. Out-of-range samples are clipped. */
export function encodeWav(samples: Float32Array, sampleRate = VAD_SAMPLE_RATE): ArrayBuffer {
  const bytes = samples.length * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  text(36, "data");
  view.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return view.buffer;
}

/** Length of a clip in ms, from its sample count. */
export function samplesToMs(count: number, sampleRate = VAD_SAMPLE_RATE): number {
  return Math.round((count / sampleRate) * 1000);
}
