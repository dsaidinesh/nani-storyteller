# Nani Storyteller Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A voice-first web app where a child aged 8–12 co-creates a short, bounded Panchatantra-style story with "Nani" in Hindi/Hinglish. It ends with a parent recap.

**Architecture:**
- One Next.js app. The server holds an in-memory session and a step machine over hand-written theme JSON files.
- Each turn runs: child audio → Sarvam STT → safety check → Gemini writes one Nani line inside the current step → safety check → Sarvam streamed TTS.
- Each service has a per-turn fallback: browser speech, then a second Gemini model, then scripted lines. So the story always completes, even with no keys.

**Tech Stack:**
- Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, Node 26
- `vitest` for tests
- Sarvam REST (`saaras:v4`, `bulbul:v3`)
- Gemini REST (`gemini-3.5-flash-lite`, falling back to `gemini-flash-lite-latest`)

**Spec:** `docs/superpowers/specs/2026-11-28-nani-storyteller-design.md`

## Global Constraints

- The app must start and show its main screen with **no `.env` and no keys**. A missing key shows "key not set" and uses the fallback.
- Never log, print or return API keys. Read them only from `process.env` on the server.
- No audio is stored on the server. Transcripts live in memory for the session only. No database, no accounts, no analytics.
- Nani's line: 1–2 sentences, **at most 25 words**. Devanagari Hindi with English words in Latin script. Ends with a question, except on the final step. Never corrects the child.
- Sarvam STT: `POST https://api.sarvam.ai/speech-to-text`, `model=saaras:v4`, `mode=codemix`, `language_code=hi-IN`, header `api-subscription-key`.
- Sarvam TTS: `bulbul:v3`, `target_language_code=hi-IN`. Speaker is `NANI_TTS_VOICE` (default `ritu`) and pace is `NANI_TTS_PACE` (default `0.85`). Streamed.
- Gemini: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, header `x-goog-api-key`. Primary model `gemini-3.5-flash-lite`, fallback `gemini-flash-lite-latest`, 6 s timeout per call. Do **not** send `thinkingConfig`: `gemini-3.5-flash-lite` returned 400 with it.
- Talking: **one tap** to start and one tap to stop (never hold-to-talk). Tap choices are always visible.
- A story is about 6 steps. A step advances after `maxTurns` or when `stepDone`. The session ends after the last step.
- Disclosure: Nani says the fixed gentle line, the session goes to `disclosure-ended`, and the recap shows the flag **with the child's exact words**.
- Dev and testing run without Docker (`npm run dev`). The Docker files must keep working, but they're verified last on another machine.
- Env vars (`.env.example`): `SARVAM_API_KEY`, `GEMINI_API_KEY`, `NANI_TTS_VOICE`, `NANI_TTS_PACE`.

## Review Focus

1. **The child stays silent or the transcript is empty.** Nani re-asks gently, offering two choices. After 2 misses in a step she picks the first choice and moves on. The test goes in Task 4.
2. **Gemini returns 503 or 429, times out, or fails mid-story** (seen live: `gemini-3.8-flash` gave a 503). Try the fallback model, then the scripted line, and keep the story going. The test goes in Task 6.
3. **Gemini returns something off-spec**: not JSON, more than 25 words, or no Devanagari. Use the scripted line for the step instead. The test goes in Task 6.
4. **An unknown or expired session ID** (for example after a dev-server restart). `/api/turn` returns 404 `{error:"session_not_found"}`, and the UI shows a "Nayi kahani shuru karein" restart button. The test goes in Task 7.
5. **The microphone is denied or unavailable, or the browser records MP4 (Safari).** Send the real `mimeType` to the server. If recording isn't possible, use browser speech recognition. If that isn't available either, the tap choices are the way in. This is a manual check in Task 9.

---

## File Structure

```
src/lib/themes/types.ts         Theme / Step / Choice types
src/lib/themes/*.json           5 hand-written themes
src/lib/themes/index.ts         listThemes(), getTheme(), matchTheme()
src/lib/story/session.ts        Session type, in-memory store, step machine (pure)
src/lib/story/text.ts           extractName(), fillSlots(), matchChoice(), isValidNaniLine()
src/lib/story/english.ts        englishWordsUsed()
src/lib/story/safety.ts         classifyChild(), DISCLOSURE_LINE, SAFE_NANI_LINE
src/lib/story/prompt.ts         buildNaniPrompt()
src/lib/story/engine.ts         startSession(), runTurn(): wires everything
src/lib/services/gemini.ts      naniReply()  (REST, JSON output, fallback chain)
src/lib/services/sarvam.ts      transcribe(), ttsStream()
src/lib/services/status.ts      serviceStatus()
src/data/common-english.txt     ~2k common English words, one per line
src/app/api/session/route.ts    POST start
src/app/api/turn/route.ts       POST turn (multipart audio OR json text/choice)
src/app/api/tts/route.ts        GET streamed Nani audio for a line
src/app/api/recap/route.ts      GET recap
src/app/api/status/route.ts     GET service status
src/app/page.tsx                Nani screen (client)
src/components/*.tsx            TalkButton, ChoiceRow, Captions, ThemeCards, RecapCard, StatusPill
src/lib/client/recorder.ts      one-tap MediaRecorder wrapper
src/lib/client/speech.ts        browser STT + speechSynthesis fallbacks
tests/**/*.test.ts              vitest
```

---

### Task 1: Tooling, git, test runner

**Files:**
- Modify: `package.json`, `.env.example`, `.env`
- Create: `vitest.config.ts`, `tests/smoke.test.ts`

**Interfaces:** Produces `npm test` (vitest run) and the `@/` alias resolving to `src/`.

- [ ] **Step 1:** Run `git init` and `git branch -M main` in the project root. Confirm `.gitignore` already ignores `.env*` except `.env.example`.
- [ ] **Step 2:** `npm i -D vitest`. Add the script `"test": "vitest run"`. Write a `vitest.config.ts` that maps the alias `@` to `./src`.
- [ ] **Step 3:** Write `tests/smoke.test.ts`: `expect(1+1).toBe(2)`. Run `npm test`. Expected: 1 passed.
- [ ] **Step 4:** Add `NANI_TTS_VOICE=ritu` and `NANI_TTS_PACE=0.85` to `.env.example`. Add both lines to `.env` too, without touching the keys already in it.
- [ ] **Step 5:** Commit: `chore: init git, vitest, env vars`.

### Task 2: Theme types, 5 themes, loader

**Files:**
- Create: `src/lib/themes/types.ts`, `src/lib/themes/{elephant-river,clever-crow,monkey-crocodile,lost-kite,sweets-thief}.json`, `src/lib/themes/index.ts`
- Test: `tests/themes.test.ts`

**Interfaces (Produces):**
```ts
type Choice = { id: string; label: string; icon: string; keywords: string[] } // keywords: Devanagari + Latin variants
type Step = { id: string; goal: string; maxTurns: number; choices: Choice[]; scripted: string[]; reask: string } // scripted lines may contain {childName} {choice} {heroName}
type Theme = { id: string; title: { hi: string; en: string }; icon: string; keywords: string[]; targetWords: string[]; moral: string; steps: Step[] }
listThemes(): Theme[]; getTheme(id: string): Theme | undefined; matchTheme(transcript: string): Theme | undefined
```

- [ ] **Step 1: Write the failing tests.**
  - `every theme is valid`. For each theme, check that:
    - `steps.length` is between 5 and 7
    - the last step id is `"ending"`
    - every step has `maxTurns` ≥ 1, at least 1 `scripted` line, a non-empty `reask`, and 2–3 `choices`
    - `targetWords.length` is 5
    - every `scripted` line has at most 25 words and contains a Devanagari character (`/[ऀ-ॿ]/`)
    - every scripted line except on `ending` ends with `?`
  - `listThemes returns 5`.
  - `matchTheme` maps `"haathi wali kahani"` and `"हाथी वाली"` to `elephant-river`, maps `"kauwa"` to `clever-crow`, and returns `undefined` for `"pizza"`.
- [ ] **Step 2:** Run `npm test -- themes`. Expected: FAIL, because the module isn't found.
- [ ] **Step 3: Write the 5 theme JSON files and the loader.**
  - Use the 6-step shape from spec §7: `opening`, `friend`, `problem`, `childIdea`, `resolution`, `ending`.
  - Write the content in Devanagari with English words in Latin, following spec §7 and the Global Constraints.
  - `matchTheme` does a case-insensitive substring match of the theme's `keywords` against the transcript.
- [ ] **Step 4:** Run `npm test -- themes`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: five story themes and loader`.

### Task 3: Text helpers and English-word counter

**Files:**
- Create: `src/lib/story/text.ts`, `src/lib/story/english.ts`, `src/data/common-english.txt`
- Test: `tests/text.test.ts`, `tests/english.test.ts`

**Interfaces (Produces):**
```ts
extractName(transcript: string): string | null
fillSlots(line: string, slots: Record<string, string | undefined>): string   // unknown slot -> "" with whitespace tidied
matchChoice(transcript: string, choices: Choice[]): Choice | undefined
isValidNaniLine(line: string, opts: { final: boolean }): boolean
englishWordsUsed(childTranscripts: string[], targetWords: string[]): { words: string[]; targetHits: string[] }
```

- [ ] **Step 1: Write the failing tests.**
  - `extractName`:
    - `"मेरा नाम Aarav है"` → `"Aarav"`
    - `"मेरा नाम आरव है"` → `"आरव"`
    - `"my name is Riya"` → `"Riya"`
    - `"Kabir"` → `"Kabir"`
    - `""` → `null`
    - a string longer than 40 characters with no name pattern → `null`
  - `fillSlots("{heroName} और {choice}?", {heroName:"Golu", choice:"monkey"})` → `"Golu और monkey?"`.
  - `matchChoice("बंदर", [...])` matches the choice whose keywords contain `"बंदर"` or `"monkey"`.
  - `isValidNaniLine`:
    - a 30-word line → false
    - a line with no Devanagari → false
    - a non-final line with no `?` → false
    - `"वाह! Golu तो बहुत brave है। अब क्या करें?"` → true
  - `englishWordsUsed(["उसका friend एक monkey होगा", "Friend brave xyzqq"], ["brave","friend","river","help","fast"])` → words `["friend","monkey","brave"]` (unique, lowercase, in order of first use, filtered by the common-word list), targetHits `["friend","brave"]`.
- [ ] **Step 2:** Run `npm test -- text english`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - For `common-english.txt`, bundle the top ~2,000 words of the `first20hours/google-10000-english` "no swears" list. Make sure all 25 theme target words and the common kid nouns (monkey, elephant, friend…) are in it.
  - `englishWordsUsed` takes Latin tokens `/[a-zA-Z]+/g`, lowercases them, and keeps the ones in the list.
  - `extractName` strips the `मेरा नाम`, `my name is`, `naam` prefixes and `है`/`hai`, then takes the first remaining token, up to 20 characters.
- [ ] **Step 4:** Run `npm test -- text english`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: name extraction, slot filling, English word counter`.

### Task 4: Session store and step machine

**Files:**
- Create: `src/lib/story/session.ts`
- Test: `tests/session.test.ts`

**Interfaces (Produces):**
```ts
type Phase = "name" | "pickTheme" | "story" | "done" | "disclosure-ended"
type Session = { id: string; phase: Phase; themeId?: string; stepIndex: number; turnInStep: number; misses: number;
  childName?: string; slots: Record<string, string>; history: { who: "nani" | "child"; text: string }[];
  childTranscripts: string[]; spokenMs: number; flags: { kind: "disclosure"; words: string }[]; createdAt: number }
createSession(): Session; getSession(id: string): Session | undefined; saveSession(s: Session): void
advance(s: Session, theme: Theme, r: { stepDone: boolean; heard: boolean }): Session   // pure
```

- [ ] **Step 1: Write the failing tests.**
  - `createSession` starts with `phase:"name"` and `stepIndex` 0.
  - `advance` with `heard:true, stepDone:false` increments `turnInStep`. When it reaches the step's `maxTurns`, `stepIndex` goes up by 1 and `turnInStep` resets to 0.
  - `stepDone:true` moves to the next step immediately.
  - Advancing past the `ending` step sets `phase:"done"`.
  - **Review Focus 1:** `heard:false` increments `misses` without counting a turn. When `misses` reaches 2, `stepIndex` advances, `misses` resets, and `slots[step.id]` is set to the first choice's `label`.
  - The store evicts sessions older than 60 minutes on access: `getSession` on an old one returns `undefined`.
- [ ] **Step 2:** Run `npm test -- session`. Expected: FAIL.
- [ ] **Step 3: Implement** the store with a module-level `Map` and IDs from `crypto.randomUUID()`.
- [ ] **Step 4:** Run `npm test -- session`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: session store and step machine`.

### Task 5: Safety classifier

**Files:**
- Create: `src/lib/story/safety.ts`
- Test: `tests/safety.test.ts`

**Interfaces (Produces):**
```ts
classifyChild(transcript: string): "ok" | "disclosure"
DISCLOSURE_LINE = "यह बात बहुत ज़रूरी है, बेटा। किसी बड़े को, जिस पर तुम भरोसा करते हो, ज़रूर बताना। नानी तुम्हारे साथ है।"
SAFE_NANI_LINE  = "चलो, कहानी में आगे देखते हैं क्या हुआ?"
```

- [ ] **Step 1: Write the failing tests.**
  - `"disclosure"` for:
    - `"papa maarte hain"`
    - `"पापा मारते हैं"`
    - `"mujhe bahut dar lagta hai ghar pe"`
    - `"he touches me"`
    - `"मैं मर जाना चाहता हूँ"`
  - `"ok"` for:
    - `"haathi ne paani mein chhalaang maari"` (a story action, not "maarte")
    - `"monkey ne crocodile ko maara"` (a story-world act of an animal)
    - `"मुझे डर लगा जब नदी तेज़ थी"`
- [ ] **Step 2:** Run `npm test -- safety`. Expected: FAIL.
- [ ] **Step 3: Implement** with phrase patterns, not single words.
  - Match a person subject (papa/mummy/teacher/bhaiya/uncle/koi/पापा/मम्मी…) combined with harm verbs (maarte/peet/touch/छूते/मारते…).
  - Also match self-harm phrases.
  - Also match fear tied to home or school (`ghar|school|घर|स्कूल` + `dar|डर`).
  - Keep it readable and listed. Leave a comment that this is a hackathon heuristic, not a clinical tool.
- [ ] **Step 4:** Run `npm test -- safety`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: child disclosure classifier`.

### Task 6: Gemini adapter and prompt

**Files:**
- Create: `src/lib/story/prompt.ts`, `src/lib/services/gemini.ts`
- Test: `tests/gemini.test.ts` (mocks `global.fetch`)

**Interfaces:**
- Consumes: `Session`, `Theme`, `Step` (Tasks 2 and 4), `isValidNaniLine` (Task 3).
- Produces:
```ts
buildNaniPrompt(s: Session, theme: Theme, childText: string): { system: string; user: string }
type NaniReply = { naniLine: string; stepDone: boolean; offTopic: boolean; choice?: string; source: "gemini" | "gemini-fallback" | "scripted" }
naniReply(p: { system: string; user: string }, final: boolean): Promise<Omit<NaniReply, "source"> & { source: "gemini" | "gemini-fallback" } | null>  // null => caller uses scripted
```

- [ ] **Step 1: Write the failing tests.**
  - `buildNaniPrompt`:
    - the system prompt contains the current `step.goal`, the theme's `targetWords`, the text `"25"` (the word limit), and the rule about Devanagari plus Latin script
    - the user part contains `childText` and at most the last 6 history entries
    - **adaptive mixing:** if the child used any English words in the last 2 turns (per `englishWordsUsed`), the system prompt contains `"थोड़ी और English"`; otherwise it contains `"और आसान हिंदी"`
  - `naniReply` sends `responseMimeType:"application/json"` and a `responseSchema` with `naniLine`, `stepDone`, `offTopic`, `choice`. It sends `safetySettings` at `BLOCK_LOW_AND_ABOVE` for all 4 harm categories, and no `thinkingConfig`.
  - **Review Focus 2:**
    - primary returns 503, fallback returns valid JSON → `source:"gemini-fallback"`
    - both return 503 → `null`
    - primary hangs longer than 6 s (fake timers plus an abort) → the fallback is tried
  - **Review Focus 3:** the model returns non-JSON text, or `naniLine` is 40 words, or `naniLine` has no Devanagari → treated as a failure (the fallback is tried, then `null`).
  - Blocked prompt: the response has `promptFeedback.blockReason` → `null`.
  - With no `GEMINI_API_KEY`, it returns `null` without calling `fetch`.
- [ ] **Step 2:** Run `npm test -- gemini`. Expected: FAIL.
- [ ] **Step 3: Implement** with `fetch` plus an `AbortController` (6 s) for each model in `["gemini-3.5-flash-lite","gemini-flash-lite-latest"]`. Validate with `isValidNaniLine`.
- [ ] **Step 4:** Run `npm test -- gemini`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: Gemini Nani adapter with fallback chain`.

### Task 7: Sarvam adapter, engine, API routes

**Files:**
- Create: `src/lib/services/sarvam.ts`, `src/lib/services/status.ts`, `src/lib/story/engine.ts`, `src/app/api/{session,turn,tts,recap,status}/route.ts`
- Test: `tests/engine.test.ts` (mocks `naniReply`, `transcribe`), `tests/routes.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
```ts
transcribe(audio: Blob, mimeType: string): Promise<string | null>          // null on missing key / error
ttsStream(text: string): Promise<ReadableStream<Uint8Array> | null>         // POST /text-to-speech/stream, output_audio_codec "mp3"
serviceStatus(): { stt: "live" | "key not set"; llm: "live" | "key not set"; tts: "live" | "key not set" }
type TurnResult = { sessionId: string; transcript: string; naniLine: string; ttsUrl: string | null; phase: Phase;
  stepId?: string; choices: Choice[]; themes?: { id: string; icon: string; title: string }[]; sources: { stt: string; llm: string } }
startSession(): TurnResult                       // phase "name", naniLine = name question, choices []
runTurn(sessionId: string, input: { text?: string; choiceId?: string; audio?: Blob; mimeType?: string; durationMs?: number }): Promise<TurnResult | "not_found">
```
- **Routes:**
  - `POST /api/session` returns a `TurnResult`.
  - `POST /api/turn` accepts multipart (`sessionId`, `audio`, `mimeType`, `durationMs`) or JSON (`sessionId`, `text` or `choiceId`). It returns a `TurnResult`, or 404 `{error:"session_not_found"}`.
  - `GET /api/tts?text=` streams `audio/mpeg`, or returns 204 when there's no key. It only voices lines that the engine produced in the last 5 minutes, held in a set of line hashes. That stops it being used as an open TTS proxy.
  - `GET /api/recap?sessionId=` returns `{ childName, storyTitle, englishWords, targetHits, spokenSeconds, flags }`.
  - `GET /api/status` returns `serviceStatus()`.

- [ ] **Step 1: Write the failing engine tests**, with services mocked.
  - **Name phase:**
    - text `"मेरा नाम Aarav है"` → `childName:"Aarav"`, `phase:"pickTheme"`, the `themes` list is returned, and `naniLine` contains `"Aarav"`
    - empty text → stays in `name` and the re-ask line comes back
  - **Theme pick:** `choiceId:"elephant-river"` or text `"haathi wali"` → `phase:"story"`, `stepId:"opening"`.
  - **Story turn:** `naniReply` returns a line → `naniLine` equals it, `sources.llm:"gemini"`.
  - **Story turn, Gemini fails:** `naniReply` returns `null` → the scripted line of the current step with slots filled, `sources.llm:"scripted"`.
  - **Silence mid-story:** empty text → `naniLine` is the step's `reask` (which offers two choices), `sources.llm:"scripted"`, and `naniReply` is not called.
  - **Choice capture:** a `choiceId` or a matched choice keyword sets `slots[stepId]`. The child's first answer in `opening` sets `slots.heroName`.
  - **Disclosure:** text `"papa maarte hain"` → `naniLine === DISCLOSURE_LINE`, `phase:"disclosure-ended"`, and the recap flags contain `{kind:"disclosure", words:"papa maarte hain"}`. `naniReply` is not called.
  - **Unsafe Nani output:** if the classifier flags Nani's own line as disclosure-like, or `offTopic` is true twice in a row, then `SAFE_NANI_LINE` is used (plus the step's scripted line).
  - **Ending:** after the final step, `phase:"done"`, and the recap's `englishWords` match `englishWordsUsed` over the child transcripts.
  - **Review Focus 4:** an unknown `sessionId` → `"not_found"`. In `routes.test.ts`, `POST /api/turn` with an unknown id returns 404 `{error:"session_not_found"}`.
  - **No keys at all:** a whole story played through with JSON `text` only reaches `phase:"done"` using scripted lines.
- [ ] **Step 2:** Run `npm test -- engine routes`. Expected: FAIL.
- [ ] **Step 3: Implement** the Sarvam adapter and `serviceStatus`.
  - `transcribe` uses multipart: `file`, `model=saaras:v4`, `mode=codemix`, `language_code=hi-IN`. Pass the real `mimeType` as the blob type.
  - `ttsStream` uses `speaker=NANI_TTS_VOICE||"ritu"`, `pace=Number(NANI_TTS_PACE||0.85)`, `model=bulbul:v3`, `target_language_code=hi-IN`.
  - Check the streaming endpoint's exact request fields against `node_modules/sarvamai/dist/cjs/api/resources/textToSpeech/client/requests/TextToSpeechStreamRequest.d.ts`.
- [ ] **Step 4: Implement** the engine and routes.
  - Turn order: STT → `classifyChild` → reply (Gemini or scripted) → `advance` → record history → build the `ttsUrl` (null when there's no Sarvam key).
  - Every route that touches `request.json()` or `formData()` needs `export const dynamic = "force-dynamic"` or the Next 16 equivalent, because `cacheComponents` is on.
- [ ] **Step 5:** Run `npm test`. Expected: all pass.
- [ ] **Step 6: Live smoke test.** Run `npm run dev`, then `curl -X POST localhost:3000/api/session`. Expected: JSON with `phase:"name"` and a Devanagari `naniLine`.
- [ ] **Step 7:** Commit: `feat: story engine, Sarvam adapter, API routes`.

### Task 8: Nani screen (UI)

**Files:**
- Modify: `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`
- Create: `src/components/{TalkButton,ChoiceRow,Captions,ThemeCards,RecapCard,StatusPill}.tsx`, `src/lib/client/recorder.ts`, `src/lib/client/speech.ts`, `public/nani.svg`

**Interfaces:**
- Consumes: the API routes from Task 7.
- Produces:
```ts
recorder: start(): Promise<void>; stop(): Promise<{ blob: Blob; mimeType: string; durationMs: number }>; supported(): boolean
speech: browserListen(lang = "hi-IN"): Promise<string | null>; browserSpeak(text: string, lang = "hi-IN"): Promise<void>; canBrowserListen(): boolean
```

- [ ] **Step 1: Build the screen** to match spec §6:
  - **Header:** Nani illustration (a simple warm SVG) and a `StatusPill` showing `/api/status` as "live", "key not set" or "fallback".
  - **Captions** for the last Nani line and the child's line.
  - **`TalkButton`:** a large, one-tap toggle with states `idle → listening → thinking → speaking`. It's disabled while thinking or speaking, so taps can't double-submit.
  - **`ThemeCards`** during `pickTheme`, and **`ChoiceRow`** (2–3 big emoji buttons) during story steps.
  - **`RecapCard`** when the phase is `done` or `disclosure-ended`. The disclosure view shows a calm parent note with the child's words. There's also a restart button.
- [ ] **Step 2: Wire playback.**
  - If `ttsUrl` is set, play it through `new Audio(ttsUrl)`, which plays the stream progressively. Fall back to `browserSpeak` on an error or a 204.
  - If `ttsUrl` is null, use `browserSpeak`.
- [ ] **Step 3: Wire input.**
  - If `recorder.supported()`, post multipart audio.
  - Otherwise, if `canBrowserListen()`, post JSON `text`.
  - Otherwise, show the "Tap a picture to answer" hint.
  - Choice and theme taps post `choiceId`.
  - A 404 response shows the "Nayi kahani shuru karein" restart button (**Review Focus 4**).
- [ ] **Step 4: Manual check** in Chrome with `npm run dev`. Play a full elephant story by voice through to the recap. Then play one by taps only. Expected: both reach the recap, and the captions are Devanagari plus Latin.
- [ ] **Step 5:** Commit: `feat: Nani voice UI`.

### Task 9: Fallback and edge verification, README

**Files:**
- Create: `README.md` (replace the scaffold one)
- Modify: `Dockerfile` if the build needs it

- [ ] **Step 1: No-keys check.** Rename `.env` to `.env.bak`, run `npm run build && npm start`, and open localhost:3000.
  - Expected: the main screen loads, the status pill reads "key not set", and a whole story plays with scripted lines, the browser voice, and taps.
  - Restore `.env`.
- [ ] **Step 2: Review Focus 5.**
  - Block the mic permission in Chrome: expect the browser recognition or tap path, and no crash.
  - Test in Firefox: expect taps to work.
  - Test in Safari or iOS if one is available: expect `audio/mp4` uploads to transcribe.
- [ ] **Step 3: Latency check.** Time 3 turns in Chrome DevTools (Network panel). Expected: the first Nani audio starts within about 3 s of tapping stop. Record the numbers in the README.
- [ ] **Step 4: Write the README.**
  - What Nani is (link the paper, arXiv 2601.19304).
  - `npm install && npm run dev`, and `docker compose up`.
  - The env vars table and the fallbacks.
  - The safety design and privacy.
  - "Verified without Docker. Docker untested on dev machine."
- [ ] **Step 5:** Run `npm test && npm run build`. Expected: all pass, build OK.
- [ ] **Step 6:** Commit: `docs: README and fallback verification`.

### Task 10: Publish and deploy (needs the user)

- [ ] **Step 1:** Create a public GitHub repo and push `main`. **Ask the user first.** Check that `.env` isn't in `git ls-files`.
- [ ] **Step 2:** Deploy the container to a free HTTPS host. Render's free web service builds from the Dockerfile. Set the two keys in the host dashboard.
  - Expected: the public URL loads, and the mic works on an Android phone over HTTPS.
- [ ] **Step 3:** Ask the user or a teammate to run `docker compose up` on a machine with Docker. Expected: localhost:3000 shows the main screen with no `.env`.

> Out of scope for this plan: the demo video and the pitch deck PDF. Those happen after Task 10.
