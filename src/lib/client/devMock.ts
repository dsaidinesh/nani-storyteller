// DEV ONLY. With `?mock=1` (or `?mock=disclosure`) on `next dev`, this fakes the
// API, the mic and the browser voice so every screen can be clicked through
// without the server. page.tsx only calls it when NODE_ENV !== "production".
import type { Choice, Phase, Recap, ServiceStatus, TurnResult } from "@/lib/types";

const THEMES = [
  { id: "elephant", icon: "🐘", title: "बहादुर हाथी" },
  { id: "crow", icon: "🐦", title: "प्यासा कौआ" },
  { id: "monkey", icon: "🐒", title: "बंदर और मगर" },
  { id: "kite", icon: "🪁", title: "ऊँची पतंग" },
  { id: "sweets", icon: "🍬", title: "मिठाई की दुकान" },
];

const STEPS: { line: string; choices: Choice[] }[] = [
  {
    line: "एक जंगल में एक हाथी रहता था। उसका best friend कौन था — बंदर या खरगोश?",
    choices: [
      { id: "monkey", label: "बंदर", icon: "🐒", keywords: [] },
      { id: "rabbit", label: "खरगोश", icon: "🐇", keywords: [] },
    ],
  },
  {
    line: "एक दिन river में पानी बहुत बढ़ गया! हाथी ने क्या किया?",
    choices: [
      { id: "swim", label: "तैर गया", icon: "🌊", keywords: [] },
      { id: "bridge", label: "पुल बनाया", icon: "🌉", keywords: [] },
      { id: "help", label: "मदद माँगी", icon: "🙋", keywords: [] },
    ],
  },
];

export function installDevMock(): void {
  if (typeof window === "undefined") return;
  const mode = new URLSearchParams(window.location.search).get("mock");
  if (!mode) return;

  let step = 0;
  let phase: Phase = "name";
  let child = "";
  const realFetch = window.fetch.bind(window);

  const turn = (naniLine: string, extra: Partial<TurnResult> = {}): TurnResult => ({
    sessionId: "mock",
    transcript: "",
    naniLine,
    ttsUrl: null,
    phase,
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
      return respond(turn("नमस्ते बेटा! मैं तुम्हारी नानी हूँ। तुम्हारा नाम क्या है?"));
    }
    if (path === "/api/turn") {
      const body = init?.body;
      const said = body instanceof FormData ? "मेरा नाम आरव है" : (JSON.parse(String(body)).text ?? "");
      const choiceId = body instanceof FormData ? undefined : JSON.parse(String(body)).choiceId;
      if (phase === "name") {
        child = "Aarav";
        phase = "pickTheme";
        return respond(turn(`अरे वाह, ${child}! आज कौनसी कहानी सुनोगे?`, { transcript: said, themes: THEMES }));
      }
      if (phase === "pickTheme") {
        phase = "story";
        step = 0;
        return respond(turn(STEPS[0].line, { transcript: said, choices: STEPS[0].choices }));
      }
      if (mode === "disclosure" && step === 0) {
        phase = "disclosure-ended";
        return respond(
          turn("यह बात बहुत ज़रूरी है। किसी बड़े को ज़रूर बताना। मैं तुम्हारे साथ हूँ।", { transcript: "मुझे स्कूल में कोई मारता है" }),
        );
      }
      step += 1;
      if (step >= STEPS.length) {
        phase = "done";
        return respond(turn("और सब ख़ुशी-ख़ुशी रहने लगे। बहुत अच्छी कहानी बनाई तुमने!", { transcript: said }));
      }
      return respond(turn(STEPS[step].line, { transcript: said || choiceId, choices: STEPS[step].choices }));
    }
    if (path === "/api/recap") {
      const recap: Recap = {
        childName: child || "Aarav",
        storyTitle: "The Brave Elephant",
        englishWords: ["brave", "river", "friend", "help", "jungle", "happy", "water"],
        targetHits: ["brave", "river", "friend"],
        spokenSeconds: 128,
        flags: mode === "disclosure" ? [{ kind: "disclosure", words: "मुझे स्कूल में कोई मारता है" }] : [],
      };
      return respond(recap);
    }
    return realFetch(input, init);
  };

  // A silent but real MediaStream, so MediaRecorder works with no microphone.
  if (navigator.mediaDevices) {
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
  if ("speechSynthesis" in window) {
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 1500);
    };
  }
}
