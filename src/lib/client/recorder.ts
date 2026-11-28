// One-tap MediaRecorder wrapper: start() opens the mic, stop() returns the clip.

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

let recorder: MediaRecorder | null = null;
let stream: MediaStream | null = null;
let chunks: Blob[] = [];
let startedAt = 0;

export function supported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
}

function release() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  recorder = null;
}

let pending: Promise<void> | null = null;
let pendingGen = -1;
// Bumped by cancel(): a getUserMedia that resolves after a cancel is dropped.
let generation = 0;

/**
 * Asks for the mic and starts recording. Rejects if permission is denied, or
 * with "recorder_cancelled" if cancel() ran while the prompt was open.
 * Single-flight: a second call while the prompt is open gets the same promise.
 */
export function start(): Promise<void> {
  if (!supported()) return Promise.reject(new Error("recorder_unsupported"));
  if (recorder) return Promise.resolve();
  // Only join a start that hasn't been cancelled; a cancelled one drops its own tracks.
  if (pending && pendingGen === generation) return pending;
  const gen = generation;
  pendingGen = gen;
  const attempt: Promise<void> = (async () => {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    if (gen !== generation) {
      s.getTracks().forEach((t) => t.stop());
      throw new Error("recorder_cancelled");
    }
    stream = s;
    const mimeType = pickMimeType();
    try {
      recorder = new MediaRecorder(s, mimeType ? { mimeType } : undefined);
    } catch (err) {
      release();
      throw err;
    }
    chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.start();
    startedAt = performance.now();
  })().finally(() => {
    if (pending === attempt) pending = null;
  });
  pending = attempt;
  return attempt;
}

export function isStarting(): boolean {
  return pending !== null;
}

export function isRecording(): boolean {
  return recorder !== null && recorder.state === "recording";
}

/** Stops recording and resolves with the audio and its real mimeType. */
export function stop(): Promise<{ blob: Blob; mimeType: string; durationMs: number }> {
  const rec = recorder;
  if (!rec) return Promise.reject(new Error("not_recording"));
  return new Promise((resolve) => {
    rec.onstop = () => {
      const durationMs = Math.round(performance.now() - startedAt);
      // Report what the browser actually produced, not what we asked for.
      const mimeType = rec.mimeType || chunks[0]?.type || "audio/webm";
      const blob = new Blob(chunks, { type: mimeType });
      chunks = [];
      release();
      resolve({ blob, mimeType, durationMs });
    };
    if (rec.state === "inactive") rec.onstop(new Event("stop"));
    else rec.stop();
  });
}

/** Drops an in-flight recording without returning it. */
export function cancel(): void {
  generation++;
  if (recorder && recorder.state !== "inactive") {
    recorder.onstop = null;
    recorder.stop();
  }
  chunks = [];
  release();
}
