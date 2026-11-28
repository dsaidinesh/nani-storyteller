// DEV ONLY. With `?mock=1` (or `?mock=disclosure`) on `next dev`, this fakes the
// API, the mic and the browser voice so every screen can be clicked through
// without the server. page.tsx only calls it when NODE_ENV !== "production".
import type { Choice, Phase, Recap, ServiceStatus, TurnResult } from "@/lib/types";

const STORIES = [
  { id: "elephant-river", icon: "🐘", title: "The Little Elephant and the River" },
  { id: "clever-crow", icon: "🐦‍⬛", title: "The Clever Crow" },
  { id: "monkey-crocodile", icon: "🐒", title: "The Monkey and the Crocodile" },
  { id: "lost-kite", icon: "🪁", title: "The Lost Kite" },
  { id: "sweets-thief", icon: "🍬", title: "The Festival Sweets Thief" },
];

const MORE: Choice = { id: "continue", icon: "📖", label: "Tell me more" };

const STEPS: { line: string; segmentId: string; choices: Choice[] }[] = [
  {
    segmentId: "s2",
    line: "Once upon a time, on a very hot day, a little crow was so thirsty. Under a big tree, he saw a pot! What do you think is inside the pot?",
    choices: [
      { id: "water", label: "Water", icon: "💧" },
      { id: "nothing", label: "Nothing", icon: "🫙" },
      MORE,
    ],
  },
  {
    segmentId: "s6",
    line: "Ooh, good guess! The crow dropped stones into the pot, plop, plop, and the water came up. What did the crow drop into the pot?",
    choices: [
      { id: "stones", label: "Stones", icon: "🪨" },
      { id: "leaves", label: "Leaves", icon: "🍃" },
      MORE,
    ],
  },
];

// `&long=1`: story chunks the length the real narrator sends (`&long=hi` for Hindi).
const LONG_LINES: Record<string, string[]> = {
  "1": [
    "Once upon a time, on a very hot summer day, a little crow was flying over the village. The sun was shining so brightly that the ponds had dried up. The crow was so, so thirsty! He flew here and there, looking for water. He looked near the well, but the well was empty. He looked near the river, but the river was only sand. Then, under a big banyan tree, he saw a clay pot. He flew down, plop, and sat on its edge. He peeked inside. There was a little bit of water at the very bottom! But his beak could not reach it. The crow thought and thought. What do you think is inside the pot?",
    "Ooh, good guess! The crow looked around and saw some small stones lying near the tree. He had a clever idea. He picked up one stone in his beak and dropped it into the pot. Plop! Then another one. Plop, plop! Slowly, slowly, the water came up higher and higher. The crow did not give up, even when his wings were tired. At last the water came right up to the top, and he drank and drank until he was happy. What did the crow drop into the pot?",
  ],
  hi: [
    "एक बार की बात है, गर्मी का एक बहुत गरम दिन था। एक छोटा सा कौआ गाँव के ऊपर उड़ रहा था। सूरज इतना तेज़ चमक रहा था कि सारे तालाब सूख गए थे। कौए को बहुत, बहुत प्यास लगी थी! वह इधर-उधर पानी ढूँढने लगा। फिर एक बड़े बरगद के पेड़ के नीचे उसे मिट्टी का एक घड़ा दिखा। उसने अंदर झाँका, तो नीचे थोड़ा सा पानी था! पर उसकी चोंच वहाँ तक नहीं पहुँची। तुम्हें क्या लगता है, घड़े में क्या है?",
    "वाह, बहुत अच्छा! कौए ने पेड़ के पास कुछ छोटे-छोटे कंकड़ देखे। उसने एक कंकड़ उठाया और घड़े में डाल दिया। टप! फिर एक और। टप, टप! धीरे-धीरे पानी ऊपर आने लगा। आखिर में कौए ने जी भर के पानी पिया। कौए ने घड़े में क्या डाला?",
  ],
};

function silentWavUrl(seconds: number): string {
  const rate = 8000;
  const n = rate * seconds;
  const buf = new DataView(new ArrayBuffer(44 + n));
  const text = (o: number, t: string) => [...t].forEach((c, i) => buf.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF");
  buf.setUint32(4, 36 + n, true);
  text(8, "WAVEfmt ");
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true); // PCM
  buf.setUint16(22, 1, true); // mono
  buf.setUint32(24, rate, true);
  buf.setUint32(28, rate, true);
  buf.setUint16(32, 1, true);
  buf.setUint16(34, 8, true);
  text(36, "data");
  buf.setUint32(40, n, true);
  for (let i = 0; i < n; i++) buf.setUint8(44 + i, 128); // 8-bit silence
  return URL.createObjectURL(new Blob([buf.buffer], { type: "audio/wav" }));
}

/**
 * DEV ONLY: lets a browser check stop Nani mid-line and restart
 * (`window.__naniStop()`, `window.__naniRestart()`). The UI itself only offers
 * restart once nothing is playing, so this is how the stop/restart race is driven.
 */
export function exposeDevRestart(start: () => Promise<void>, stop: () => void): void {
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).get("mock")) return;
  const w = window as unknown as { __naniRestart: () => Promise<void>; __naniStop: () => void };
  w.__naniRestart = start;
  w.__naniStop = stop;
}

export function installDevMock(): void {
  if (typeof window === "undefined") return;
  const mode = new URLSearchParams(window.location.search).get("mock");
  if (!mode) return;

  const params = new URLSearchParams(window.location.search);
  const long = LONG_LINES[params.get("long") ?? ""];
  const steps = long ? STEPS.map((s, i) => ({ ...s, line: long[i] ?? s.line })) : STEPS;
  let step = 0;
  let phase: Phase = "name";
  let child = "";
  // `&tts=long`: every line gets a 6s silent WAV, so the real <audio> path runs
  // and a restart can land mid-line.
  const ttsUrl = new URLSearchParams(window.location.search).get("tts") === "long" ? silentWavUrl(6) : null;
  const realFetch = window.fetch.bind(window);

  const turn = (naniLine: string, extra: Partial<TurnResult> = {}): TurnResult => ({
    sessionId: "mock",
    sessionToken: "mock-token",
    transcript: "",
    naniLine,
    ttsUrl,
    phase,
    lang: "en",
    choices: [],
    sources: { stt: "mock", llm: "gemini" },
    ...extra,
  });

  const respond = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, window.location.origin).pathname;
    await new Promise((r) => setTimeout(r, 700));

    if (path === "/api/status") {
      return respond({ stt: "live", llm: "live", tts: "key not set" } satisfies ServiceStatus);
    }
    if (path === "/api/session") {
      phase = "name";
      step = 0;
      return respond(turn("Hello, my little one! I am your Nani. What is your name?"));
    }
    if (path === "/api/turn") {
      const body = init?.body;
      // `&stt=fail`: server STT fails every audio turn; nothing advances (like no Sarvam key).
      if (body instanceof FormData && params.get("stt") === "fail") {
        const again = phase === "name" ? "Tell me your name, my dear." : "Say it again, my dear!";
        return respond(turn(again, { sources: { stt: "unavailable", llm: "fixed" } }));
      }
      const said = body instanceof FormData ? "My name is Aarav" : (JSON.parse(String(body)).text ?? "");
      const choiceId = body instanceof FormData ? undefined : JSON.parse(String(body)).choiceId;
      if (phase === "name") {
        child = said === "Friend" ? "Friend" : "Aarav";
        phase = "pickStory";
        return respond(turn(`What a lovely name, ${child}! Which story shall Nani tell you tonight?`, { transcript: said, stories: STORIES }));
      }
      if (phase === "pickStory") {
        phase = "story";
        step = 0;
        return respond(turn(steps[0].line, { transcript: said, segmentId: steps[0].segmentId, choices: steps[0].choices }));
      }
      if (mode === "disclosure" && step === 0) {
        phase = "disclosure-ended";
        return respond(
          turn("Thank you for telling me, my dear. This is very important. Please tell a grown-up you trust. Nani is with you.", {
            transcript: "someone at school hits me",
          }),
        );
      }
      step += 1;
      if (step >= steps.length) {
        phase = "done";
        return respond(turn("Yes, that's right! The happy crow flew home. Good night, Aarav. Sweet dreams!", { transcript: said }));
      }
      return respond(
        turn(steps[step].line, { transcript: said || choiceId, segmentId: steps[step].segmentId, choices: steps[step].choices }),
      );
    }
    if (path === "/api/recap") {
      const recap: Recap = {
        childName: child || "Aarav",
        storyTitle: "The Clever Crow",
        storyIcon: "🐦‍⬛",
        moral: "When we think calmly and keep trying, we can solve even a big problem.",
        questionsAnswered: 3,
        questionsAsked: 4,
        childQuestions: 1,
        childWords: ["I think there is water in the pot", "the crow was sad", "stones!"],
        englishWords: ["think", "water", "pot", "crow", "sad", "stones"],
        targetWords: ["thirsty", "pot", "stone", "clever", "water"],
        targetHits: ["water", "pot"],
        spokenSeconds: 128,
        flags: mode === "disclosure" ? [{ kind: "disclosure", words: "someone at school hits me" }] : [],
      };
      return respond(recap);
    }
    return realFetch(input, init);
  };

  // `&mic=denied` reproduces Chrome with the mic blocked: getUserMedia rejects
  // and SpeechRecognition exists but fails with "not-allowed".
  if (new URLSearchParams(window.location.search).get("mic") === "denied") {
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      };
    }
    const w = window as unknown as { SpeechRecognition: unknown; webkitSpeechRecognition: unknown };
    w.SpeechRecognition = w.webkitSpeechRecognition = class {
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onerror?.({ error: "not-allowed" });
          this.onend?.();
        }, 50);
      }
      stop() {}
      abort() {}
    };
  } else if (params.get("mic") !== "real" && navigator.mediaDevices) {
    // (`&mic=real` keeps the real mic, e.g. Chromium's --use-file-for-fake-audio-capture.)
    // A silent but real MediaStream, so MediaRecorder works with no microphone.
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(dest);
      osc.start();
      return dest.stream;
    };
  }

  // Headless browsers often have no voices; pretend each line takes 1.5s.
  // With `&long=1` the voice takes as long as a real one (~14 chars/s) and fires
  // word boundaries, so the lyrics captions can be watched following along.
  if ("speechSynthesis" in window) {
    const real = Boolean(long);
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      if (!real || !u.text) {
        setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 1500);
        return;
      }
      const msPerChar = 1000 / 14;
      for (const m of u.text.matchAll(/\S+/g)) {
        const charIndex = m.index ?? 0;
        setTimeout(() => u.onboundary?.({ charIndex, name: "word" } as SpeechSynthesisEvent), charIndex * msPerChar);
      }
      setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), u.text.length * msPerChar + 300);
    };
  }
}
