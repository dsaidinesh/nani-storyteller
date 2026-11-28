// Hands-free listening: Silero VAD (@ricky0123/vad-web) in the browser.
// One MicVAD per story. open() asks for the mic and loads the model, then the
// VAD stays paused until resume(); destroy() stops the mic tracks.
// The library is only ever loaded with a dynamic import(), never during SSR.
import type { MicVAD } from "@ricky0123/vad-web";

export type VadHandlers = {
  onSpeechStart: () => void;
  /** 16 kHz mono samples, -1..1, including the pre-speech pad. */
  onSpeechEnd: (audio: Float32Array) => void;
  /** Speech started but was too short (cough, tap): nothing is sent. */
  onMisfire: () => void;
  /** 0..1 speech level for the listening ring, per ~32 ms frame. */
  onLevel: (level: number) => void;
};

/** Turn-taking tuning (vad-web 0.0.31 takes ms, not frames). */
export const VAD_TUNING = {
  positiveSpeechThreshold: 0.6,
  negativeSpeechThreshold: 0.4,
  /** Trailing silence that ends the child's turn. */
  redemptionMs: 700,
  /** Shorter bursts (coughs, taps) are a misfire, not a turn. */
  minSpeechMs: 250,
  preSpeechPadMs: 300,
} as const;

const ASSETS = "/vad/";

/** The mic itself failed (denied, missing): retrying VAD won't help. */
export class VadMicError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.name || cause.message : String(cause));
  }
}

let ctx: AudioContext | null = null;
let mic: MicVAD | null = null;
let stream: MediaStream | null = null;
let handlers: VadHandlers | null = null;
let listening = false;
let lastSpeech = 0;
let pending: Promise<void> | null = null;
let pendingGen = -1;
// Bumped by destroy(): an open() that settles after it tears itself down.
let generation = 0;

export function supported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.AudioContext !== "undefined" &&
    typeof WebAssembly === "object" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

/** Warms the JS chunk (not the 15 MB wasm) so the start tap isn't waiting on it. */
export function preload(): void {
  if (supported()) void import("@ricky0123/vad-web").catch(() => {});
}

/**
 * Call synchronously inside the start tap: an AudioContext made outside a
 * gesture starts suspended on iOS Safari.
 */
export function prime(): void {
  if (!supported()) return;
  try {
    if (!ctx || ctx.state === "closed") ctx = new AudioContext();
    void ctx.resume().catch(() => {});
  } catch {
    ctx = null;
  }
}

function stopTracks(s: MediaStream | null) {
  s?.getTracks().forEach((t) => t.stop());
}

function rms(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / (frame.length || 1));
}

/**
 * Opens the mic and loads the model; resolves with the VAD paused.
 * Rejects with VadMicError if the mic is denied/missing, any other error if
 * the library, model or wasm failed. Single-flight: a second call joins the first.
 */
export function open(h: VadHandlers): Promise<void> {
  handlers = h;
  if (mic) return Promise.resolve();
  // Only join an open that hasn't been destroyed; a cancelled one cleans up itself.
  if (pending && pendingGen === generation) return pending;
  if (!supported()) return Promise.reject(new Error("vad_unsupported"));
  const gen = generation;
  pendingGen = gen;
  const attempt = (async () => {
    const mod = await import("@ricky0123/vad-web");
    if (gen !== generation) throw new Error("vad_cancelled");
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      throw new VadMicError(err);
    }
    if (gen !== generation) {
      stopTracks(s);
      throw new Error("vad_cancelled");
    }
    stream = s;
    if (!ctx || ctx.state === "closed") ctx = new AudioContext();
    let made: MicVAD;
    try {
      made = await mod.MicVAD.new({
        ...VAD_TUNING,
        model: "v5",
        baseAssetPath: ASSETS,
        onnxWASMBasePath: ASSETS,
        submitUserSpeechOnPause: false,
        startOnLoad: false,
        audioContext: ctx,
        // Our own stream, kept open across pause/resume: re-asking for the mic
        // every turn adds latency and flickers the browser's mic indicator.
        getStream: async () => s,
        pauseStream: async () => {},
        resumeStream: async (cur) => cur,
        ortConfig: (ort) => {
          ort.env.logLevel = "error";
          // Threads need cross-origin isolation; one thread is plenty for Silero.
          ort.env.wasm.numThreads = 1;
        },
        onSpeechStart: () => {
          if (listening) handlers?.onSpeechStart();
        },
        onSpeechEnd: (audio) => {
          if (listening) handlers?.onSpeechEnd(audio);
        },
        onVADMisfire: () => {
          if (listening) handlers?.onMisfire();
        },
        onFrameProcessed: (probs, frame) => {
          if (!listening) return;
          if (probs.isSpeech >= VAD_TUNING.negativeSpeechThreshold) lastSpeech = performance.now();
          handlers?.onLevel(Math.min(1, Math.max(probs.isSpeech, rms(frame) * 6)));
        },
      });
    } catch (err) {
      stopTracks(s);
      if (stream === s) stream = null;
      throw err;
    }
    if (gen !== generation) {
      void made.destroy().catch(() => {});
      stopTracks(s);
      throw new Error("vad_cancelled");
    }
    // start() builds the worklet graph; pause right away until it's the child's turn.
    await made.start();
    await made.pause();
    if (gen !== generation) {
      void made.destroy().catch(() => {});
      stopTracks(s);
      throw new Error("vad_cancelled");
    }
    mic = made;
  })().finally(() => {
    if (pending === attempt) pending = null;
  });
  pending = attempt;
  return attempt;
}

/** performance.now() of the last frame that still sounded like speech (latency checks). */
export function lastSpeechAt(): number {
  return lastSpeech;
}

export function isOpen(): boolean {
  return mic !== null;
}

/** Starts hearing the child. No-op if not open. */
export async function resume(): Promise<void> {
  if (!mic) return;
  listening = true;
  await ctx?.resume().catch(() => {});
  await mic.start();
}

/** Stops hearing (Nani's turn, a tap, a pause). Any half-heard speech is dropped. */
export async function pause(): Promise<void> {
  listening = false;
  if (mic) await mic.pause().catch(() => {});
}

/** Tears everything down and turns the mic off. Safe to call any time. */
export function destroy(): void {
  generation++;
  listening = false;
  handlers = null;
  const m = mic;
  mic = null;
  if (m) void m.destroy().catch(() => {});
  stopTracks(stream);
  stream = null;
  const c = ctx;
  ctx = null;
  if (c && c.state !== "closed") void c.close().catch(() => {});
}
