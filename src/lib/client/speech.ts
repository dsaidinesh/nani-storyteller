// Browser-only speech helpers: Web Speech API recognition (fallback input) and
// speechSynthesis (fallback voice when the server has no TTS audio).

type RecognitionResultEvent = {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

type Recognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function canBrowserListen(): boolean {
  return recognitionCtor() !== null;
}

let active: Recognition | null = null;

export type ListenResult = {
  text: string | null;
  /** SpeechRecognition error code, e.g. "not-allowed", "no-speech", "network". */
  error: string | null;
  /** How long the child spoke (speech start to end when the browser reports it). */
  durationMs: number;
};

export type ListenOptions = {
  /** Fires when the browser first hears speech (hands-free silence timer). */
  onSpeechStart?: () => void;
};

/** Errors that mean listening can't work at all here (vs. a one-off miss). */
export function isMicBlocked(error: string | null): boolean {
  return error === "not-allowed" || error === "service-not-allowed" || error === "audio-capture";
}

/** Listens once; resolves with the transcript, or null on silence/error. */
export async function browserListen(lang = "hi-IN"): Promise<string | null> {
  return (await browserListenDetailed(lang)).text;
}

/** Like browserListen, but also reports why nothing was heard. */
export function browserListenDetailed(lang = "hi-IN", opts: ListenOptions = {}): Promise<ListenResult> {
  const Ctor = recognitionCtor();
  if (!Ctor) return Promise.resolve({ text: null, error: "unsupported", durationMs: 0 });
  active?.abort();

  return new Promise((resolve) => {
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    active = rec;

    let transcript: string | null = null;
    let error: string | null = null;
    let settled = false;
    const startedAt = performance.now();
    let speechAt: number | null = null;
    let speechEndAt: number | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (active === rec) active = null;
      const text = transcript && transcript.trim() ? transcript.trim() : null;
      const end = speechEndAt ?? performance.now();
      const durationMs = text ? Math.max(0, Math.round(end - (speechAt ?? startedAt))) : 0;
      resolve({ text, error: text ? null : error, durationMs });
    };

    rec.onspeechstart = () => {
      speechAt ??= performance.now();
      opts.onSpeechStart?.();
    };
    rec.onspeechend = () => {
      speechEndAt = performance.now();
    };

    rec.onresult = (e) => {
      const parts: string[] = [];
      for (let i = 0; i < e.results.length; i++) parts.push(e.results[i][0]?.transcript ?? "");
      transcript = parts.join(" ");
    };
    rec.onerror = (e) => {
      error = e?.error ?? "unknown";
      finish();
    };
    rec.onend = () => finish();
    try {
      rec.start();
    } catch {
      error = "start-failed";
      finish();
    }
  });
}

/** Ends an in-flight browserListen early; its promise resolves with what was heard. */
export function stopBrowserListen(): void {
  active?.stop();
}

/** Drops an in-flight browserListen: its promise resolves with no text. */
export function abortBrowserListen(): void {
  const rec = active;
  if (!rec) return;
  rec.onresult = null;
  rec.abort();
}

function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const base = lang.split("-")[0];
  return (
    voices.find((v) => v.lang === lang) ??
    voices.find((v) => v.lang.replace("_", "-").toLowerCase() === lang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(base))
  );
}

export type SpeakOptions = {
  /** Character index into `text` of the word the voice is starting (utterance onboundary). */
  onBoundary?: (charIndex: number) => void;
  /** Don't fall back to the browser's default voice: with no voice for `lang`, speak nothing and resolve false. */
  requireVoice?: boolean;
};

/**
 * Speaks text; resolves when done (or after a length-based safety timeout).
 * Resolves true when the line was spoken (or there was nothing to say), false when
 * there is no speech synthesis, no voice (with `requireVoice`), or the utterance failed.
 */
export function browserSpeak(text: string, lang = "hi-IN", opts: SpeakOptions = {}): Promise<boolean> {
  if (!text.trim()) return Promise.resolve(true);
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve(false);
  const voice = pickVoice(lang);
  if (opts.requireVoice && !voice) return Promise.resolve(false);
  const synth = window.speechSynthesis;
  synth.cancel();

  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.9;
    if (voice) u.voice = voice;

    let done = false;
    let started = false;
    // Chrome sometimes never fires onend; don't leave the talk button locked.
    // A timeout counts as spoken only if the voice actually started.
    const timer = window.setTimeout(() => finish(started), 4000 + text.length * 120);
    function finish(ok: boolean) {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(ok);
    }
    u.onstart = () => {
      started = true;
    };
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    const onBoundary = opts.onBoundary;
    if (onBoundary) {
      u.onboundary = (e) => {
        if (!done && typeof e.charIndex === "number") onBoundary(e.charIndex);
      };
    }
    synth.speak(u);
  });
}

export function stopBrowserSpeak(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
