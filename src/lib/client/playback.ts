// Plays Nani's line: server TTS stream when available, browser voice otherwise.
import { browserSpeak, stopBrowserSpeak } from "./speech";

let current: HTMLAudioElement | null = null;

export function stopNani(): void {
  if (current) {
    current.pause();
    current.src = "";
    current = null;
  }
  stopBrowserSpeak();
}

function playUrl(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    current = audio;
    let settled = false;
    let timer: number | undefined;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!ok) audio.pause();
      if (current === audio) current = null;
      resolve(ok);
    };
    // A 204 or a broken stream lands here as a media error. If part of the
    // line already played, don't repeat it in the browser voice.
    audio.onerror = () => done(audio.currentTime > 0);
    audio.onended = () => done(true);
    // If nothing starts within 8s, give up on the stream and use the browser voice.
    timer = window.setTimeout(() => done(audio.currentTime > 0), 8000);
    audio.onplaying = () => {
      window.clearTimeout(timer);
      // Hard cap so a stalled stream can never lock the talk button.
      timer = window.setTimeout(() => done(true), 60000);
    };
    audio.play().catch(() => done(false));
  });
}

export async function speakNani(naniLine: string, ttsUrl: string | null): Promise<void> {
  stopNani();
  if (ttsUrl) {
    const ok = await playUrl(ttsUrl);
    if (ok) return;
  }
  await browserSpeak(naniLine, "hi-IN");
}
