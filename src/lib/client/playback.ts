// Plays Nani's line: server TTS stream when available, browser voice otherwise.
import { browserSpeak, stopBrowserSpeak } from "./speech";

// 44-byte silent WAV, played once inside the start tap to unlock audio on iOS.
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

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

function playUrl(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const el = element();
    reset(el);
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const me = {
      settle(ok: boolean) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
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
    timer = setTimeout(() => done(el.currentTime > 0), 8000);
    el.onplaying = () => {
      clearTimeout(timer);
      // Hard cap so a stalled stream can never lock the talk button.
      timer = setTimeout(() => done(true), 60000);
    };
    el.src = url;
    el.play().catch(() => done(false));
  });
}

/** Resolves true when the line finished, false when stopNani() cut it short. */
export async function speakNani(naniLine: string, ttsUrl: string | null, lang = "hi-IN"): Promise<boolean> {
  stopNani();
  const mine = token;
  if (ttsUrl) {
    const ok = await playUrl(ttsUrl);
    if (mine !== token) return false;
    if (ok) return true;
  }
  await browserSpeak(naniLine, lang);
  return mine === token;
}
