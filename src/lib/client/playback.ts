// Plays Nani's line: server TTS stream when available, browser voice otherwise.
import { browserSpeak, stopBrowserSpeak } from "./speech";

// 44-byte silent WAV, played once inside the start tap to unlock audio on iOS.
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

// ---- Progress: how far into the current line Nani is ----
// There are no word timestamps, so the lyrics view follows either the audio
// clock (server TTS) or the browser voice's word boundaries (fallback).

/** `fraction` (0..1) of the line, or the browser voice's `charIndex` into it. */
export type NaniProgress = { fraction: number } | { charIndex: number };

const progressListeners = new Set<(p: NaniProgress) => void>();

/** Subscribe to Nani's speech progress; returns an unsubscribe function. */
export function onNaniProgress(cb: (p: NaniProgress) => void): () => void {
  progressListeners.add(cb);
  return () => {
    progressListeners.delete(cb);
  };
}

function emitProgress(p: NaniProgress): void {
  for (const cb of progressListeners) {
    try {
      cb(p);
    } catch {
      // A listener's bug must never stop Nani speaking.
    }
  }
}

/** Rough length of a spoken line: ~11 chars/s for Devanagari, ~14 for Latin script. */
export function estimateSeconds(text: string): number {
  const charsPerSec = /[ऀ-ॿ]/.test(text) ? 11 : 14;
  return Math.max(1, text.length / charsPerSec);
}

/**
 * Fraction of the line played, from the audio clock. A stream reports an
 * Infinity/NaN duration until it is fully loaded; until then use the estimate.
 */
export function audioFraction(currentTime: number, duration: number, text: string): number {
  if (!(currentTime > 0)) return 0;
  const known = Number.isFinite(duration) && duration > 0;
  const total = known ? duration : estimateSeconds(text);
  // An estimate can run short: hold just before the end until the stream really ends.
  return Math.min(known ? 1 : 0.99, currentTime / total);
}

const PROGRESS_MS = 125; // ~8 Hz

// One element reused for every line: iOS only lets an element that was
// started inside a user gesture play later without one.
let audio: HTMLAudioElement | null = null;
// Bumped by stopNani(); a line started under an older token must not go on to
// the browser voice after being stopped (restart, unmount).
let token = 0;

function element(): HTMLAudioElement {
  if (!audio) audio = new Audio();
  return audio;
}

/** Call synchronously inside a tap handler (before any await). */
export function primeAudio(): void {
  if (typeof window === "undefined") return;
  const el = element();
  el.src = SILENT_WAV;
  el.play()
    // Don't pause a real line that took over the element in the meantime.
    .then(() => {
      if (el.src === SILENT_WAV) el.pause();
    })
    .catch(() => {});
  if ("speechSynthesis" in window) {
    try {
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(""));
    } catch {
      // Not fatal: the browser voice just may need its own gesture later.
    }
  }
}

function reset(el: HTMLAudioElement) {
  el.onerror = el.onended = el.onplaying = null;
  el.pause();
  el.removeAttribute("src");
  el.load();
}

// The in-flight playUrl, so stopNani() can settle it (clear its timers and
// resolve its promise) instead of leaving it to a stale timer.
let active: { settle: (ok: boolean) => void } | null = null;

export function stopNani(): void {
  token++;
  if (active) active.settle(false);
  else if (audio) reset(audio);
  stopBrowserSpeak();
}

type PlayCaps = { startMs?: number; maxMs?: number };

function playUrl(url: string, text: string, caps: PlayCaps = {}): Promise<boolean> {
  const startMs = caps.startMs ?? 8000;
  const maxMs = caps.maxMs ?? 60000;
  return new Promise((resolve) => {
    const el = element();
    reset(el);
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    const me = {
      settle(ok: boolean) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(ticker);
        // Only the play that still owns the shared element may reset it; a
        // stale settle must never cut off a newer line.
        if (active === me) {
          active = null;
          // Always stop and drop the stream so nothing keeps playing or downloading.
          reset(el);
        }
        resolve(ok);
      },
    };
    active = me;
    const done = me.settle;
    // A 204 or a broken stream lands here as a media error. If part of the
    // line already played, don't repeat it in the browser voice.
    el.onerror = () => done(el.currentTime > 0);
    el.onended = () => done(true);
    // If nothing starts within 8s, give up on the stream and use the browser voice.
    timer = setTimeout(() => done(el.currentTime > 0), startMs);
    el.onplaying = () => {
      clearTimeout(timer);
      // Hard cap so a stalled stream can never lock the talk button.
      timer = setTimeout(() => done(true), maxMs);
      // Tick the audio clock out to the lyrics view, only while someone listens.
      if (progressListeners.size > 0 && ticker === undefined) {
        ticker = setInterval(() => {
          if (!settled) emitProgress({ fraction: audioFraction(el.currentTime, el.duration, text) });
        }, PROGRESS_MS);
      }
    };
    el.src = url;
    el.play().catch(() => done(false));
  });
}

/**
 * Plays a fetched clip (the parent's narrator sample) on the shared element.
 * Call primeAudio() synchronously in the tap first: on iOS only an element
 * started inside the gesture may play after the awaits that fetch the clip.
 * Resolves true when it played, false when it never started or failed. A
 * clip whose end event never fires is settled by the caps, so the caller's
 * button can't stay busy forever.
 */
export async function playClip(blob: Blob, caps: PlayCaps = { startMs: 8000, maxMs: 20000 }): Promise<boolean> {
  token++;
  if (active) active.settle(false);
  const url = URL.createObjectURL(blob);
  try {
    return await playUrl(url, "", caps);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Resolves true when the line finished, false when stopNani() cut it short. */
export async function speakNani(naniLine: string, ttsUrl: string | null, lang = "hi-IN"): Promise<boolean> {
  stopNani();
  const mine = token;
  emitProgress({ fraction: 0 });
  if (ttsUrl) {
    const ok = await playUrl(ttsUrl, naniLine);
    if (mine !== token) return false;
    if (ok) {
      emitProgress({ fraction: 1 });
      return true;
    }
  }
  await browserSpeak(naniLine, lang, {
    onBoundary: (charIndex) => {
      if (mine === token) emitProgress({ charIndex });
    },
  });
  if (mine !== token) return false;
  emitProgress({ fraction: 1 });
  return true;
}
