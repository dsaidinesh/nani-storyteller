# Nani on LiveKit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Nani's record/upload/turn pipeline with a LiveKit voice agent (Sarvam STT → OpenAI with story tools → Sarvam Bulbul TTS) that tells the 43-story library in English, Hindi or Telugu, adapts its questions, and records progress.

**Architecture:** A Node agent (`agent/`, `@livekit/agents` 1.11) holds per-session story state and exposes tools to the LLM; pure logic (library, state, recap, safety, instructions) lives in small tested modules. The Next.js app gets a token route and a LiveKit-based talk screen; agent ↔ page UI events go over LiveKit text streams.

**Tech Stack:** TypeScript, Next.js 16 (read `node_modules/next/dist/docs/` before touching routes), `@livekit/agents` + `-plugin-sarvam/-openai/-silero` 1.11.1, `livekit-server-sdk`, `livekit-client`, `@livekit/components-react`, `zod`, `tsx` (runs the agent with the `@/` path alias), vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-livekit-pipeline-design.md`

## Global Constraints

- Session languages: `"en" | "hi" | "te"`; one per session, never switched.
- STT: Sarvam, `en-IN` + `mode: "transcribe"`; `hi-IN` / `te-IN` + `mode: "codemix"`. TTS: Sarvam `bulbul:v3`, speaker `process.env.NANI_TTS_VOICE || "ritu"`, pace 0.85 (Calm: 0.75).
- LLM: `openai.responses.LLM`, model `process.env.NANI_LLM_MODEL || "gpt-6-luna"`, low reasoning effort.
- Turn detection: `inference.TurnDetector` for en/hi; for te, VAD/STT endpointing with `minDelay` ≈ 800 ms (tuned).
- Stories offered: `age_min ≤ age` and `bedtime: true` unless `NANI_ALL_STORIES=1`.
- Hard stop: `lengthMin + 5` minutes after session start.
- Safety: every final child transcript is classified before the LLM sees it; disclosure → fixed line, flag, end. Never model-dependent.
- No canned fallback lines: if a service fails, the page shows "Nani is resting, try again".
- Agent name for dispatch: `nani`. UI text stream topics: agent→page `nani.ui`, page→agent `nani.tap`.
- Env: `OPENAI_API_KEY`, `SARVAM_API_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`; optional `NANI_LLM_MODEL`, `NANI_TTS_VOICE`, `NANI_ALL_STORIES`.

## Review Focus

1. **Interrupted mid-part:** the child cuts Nani off halfway through a part and asks a question → she answers, then continues from where she stopped, not from the start and not skipping ahead. (Task 6 eval `resumes after interruption`.)
2. **Child asks for a story not in the library / an unsuitable one** ("tell me a ghost story", or a `bedtime:false` id) → Nani offers library stories; `start_story` rejects ineligible ids. (Task 2 test, Task 6 eval.)
3. **`next_part` called past the end or before a story** → a clear tool error the model can recover from, state unchanged. (Task 2 tests.)
4. **Child stays silent** → one gentle check-in, then good night and end; the recap still arrives. (Task 5 `user_state` handling + Task 6 eval.)
5. **Page reloads / connection drops mid-story** → the running recap and any disclosure flag survive in `localStorage` and show to the parent. (Task 8 test.)

---

### Task 1: Story library loader and Telugu as a session language

**Files:**
- Create: `src/lib/library/index.ts`, `tests/library.test.ts`
- Modify: `src/lib/types.ts` (`StoryLang`), `src/lib/story/settings.ts` (`STORY_LANGS`), `src/lib/parent/strings.ts` (`langName_te`, `q1Helper` unchanged), `src/components/parent/Questions.tsx` (`LANGS`), `src/lib/parent/parse.ts` (recognise "telugu"/"तेलुगु"/"తెలుగు")

**Interfaces:**
- Produces:
  - `type LibStory = { id; title; title_hi; collection; themes: string[]; mood: Mood; bedtime: boolean; age_min: number; minutes: number; characters: string[]; summary; parts: string[]; moral; moral_hi; quiz: { question: string; answer: string }; note: string }`
  - `type Mood = "gentle" | "funny" | "exciting" | "surprising" | "sad" | "dark"`
  - `loadLibrary(dir?: string): LibStory[]` (reads `src/lib/stories/library/*.json` except `index.json`, validates, throws listing every bad file)
  - `eligible(lib: LibStory[], o: { age: number; allStories?: boolean }): LibStory[]`
  - `STORY_EMOJI: Record<string, string>` (one emoji per id; fallback `"📖"` via `storyEmoji(id)`)
  - `StoryLang = "en" | "hi" | "te"`

- [ ] **Step 1: Failing tests** in `tests/library.test.ts`: `loadLibrary()` returns 43 stories, every one has 4–8 parts and a valid mood; a temp dir with a story missing `moral` throws an error naming that file; `eligible(lib, { age: 6 })` excludes every `age_min > 6` and every `bedtime: false`; `eligible(lib, { age: 12, allStories: true })` has 43 (minus none); `storyEmoji("thirsty_crow")` is not `"📖"` and `storyEmoji("nope")` is `"📖"`. In `tests/parentFlow.test.ts`/settings tests: `parseSettings({...valid, mainLang: "te", alsoFine: []})` is accepted.
- [ ] **Step 2: Run** `npx vitest run tests/library.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** the loader (fs + `JSON.parse`, validation by hand, no zod needed), `eligible`, the emoji map for all 43 ids; widen `StoryLang` and the parent language chips/strings/parse to Telugu.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` → PASS (existing tests may need `te` added to `Record<StoryLang,…>` maps; fix them, don't weaken them).
- [ ] **Step 5: Commit** `feat(library): load the 43-story library; Telugu as a story language`

### Task 2: Session story state (the engine behind the tools)

**Files:**
- Create: `agent/state.ts`, `tests/agent-state.test.ts`

**Interfaces:**
- Consumes: `LibStory`, `eligible` (Task 1); `ParentSettings` (`src/lib/types.ts`).
- Produces:
  - `type Skill = "recall" | "prediction" | "feelings" | "reasoning" | "new-words"`
  - `type ProgressRecord` exactly as in the spec (with `expected?: string`).
  - `type SafetyFlag = { kind: "disclosure"; words: string; at: number }`
  - `class StoryState { constructor(lib: LibStory[], settings: ParentSettings, now?: () => number) }` with:
    - `lang: StoryLang`, `childName?: string`, `setChildName(name: string): void`
    - `offer(request?: string, count = 5): StoryCard[]` — eligible, not yet told; `request` matches title/themes/mood/characters (case-insensitive) first; Values priority sorts by mood `gentle` first then by `moral` presence (all have one) — keep simple: request matches, then unheard, then shuffled with a seeded order
    - `start(id: string): PartOut` — throws `ToolUseError`-compatible `Error("not_offered")` for unknown/ineligible ids, `Error("story_in_progress")` if one is running and not finished
    - `next(): PartOut | StoryEnd` — throws `Error("no_story")` before `start`, `Error("story_finished")` after the end
    - `note(r: Omit<ProgressRecord, "storyId" | "partId" | "at">): SkillTally`
    - `flag(words: string): void`, `records`, `flags`, `told: string[]`
    - `tally(): SkillTally` (`Record<Skill, { asked: number; gotIt: number; withHint: number; notYet: number }>`)
    - `timeLeftMs(): number`, `pastHardStop(): boolean` (`lengthMin + 5` min), `canOfferAnother(): boolean` (≥ 2 min of `lengthMin` left)
  - `type StoryCard = { id: string; title: string; emoji: string; summary: string; minutes: number }`
  - `type PartOut = { storyId; title: string /* session lang: title_hi for hi, English otherwise */; part: number; of: number; text: string /* English source */; note?: string; isLast: boolean; tally: SkillTally; timeLeftMin: number }`
  - `type StoryEnd = { done: true; moral: string /* moral_hi for hi, English otherwise */; quiz: { question: string; answer: string }; canOfferAnother: boolean }`

- [ ] **Step 1: Failing tests**: offer excludes told and ineligible stories and honours a request ("a lion story" → a story whose characters/themes/title contain "lion" first); `start` on an ineligible id throws `not_offered`; `next` before `start` throws `no_story`; walking `thirsty_crow` gives 6 parts then `{ done: true, moral }`, then `next` throws `story_finished`; `note` updates the tally; a fake clock past `lengthMin+5` min makes `pastHardStop()` true; Hindi session's `PartOut.title` is `title_hi`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run tests/agent-state.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(agent): story state behind Nani's tools`

### Task 3: Safety for three languages

**Files:**
- Modify: `src/lib/story/safety.ts` (add Telugu phrase patterns; `DISCLOSURE_LINE` gains `te`)
- Create: `agent/safety.ts`, `tests/agent-safety.test.ts`

**Interfaces:**
- Produces: `DISCLOSURE_TEXT: Record<StoryLang, string>`; `async function checkChild(text: string, lang: StoryLang, moderate?: (t: string) => Promise<boolean>): Promise<"ok" | "disclosure">` — runs `classifyChild`; for `te` (or when the phrase check is ok and `moderate` is given) also asks `moderate`; `moderate` failures count as `"ok"` but are logged. `openAiModerate(text): Promise<boolean>` (OpenAI `omni-moderation-latest`; true when `self-harm`, `harassment/threatening`, `violence` or `sexual/minors` is flagged).

- [ ] **Step 1: Failing tests**: existing English/Hindi disclosure examples still `disclosure`; Telugu "నాన్న నన్ను కొడతాడు" (dad hits me) and "టీచర్ నన్ను తాకుతారు" → `disclosure` via phrases; story-world "సింహం కుందేలును కొట్టింది" → `ok`; a stub `moderate` returning true flips an otherwise ok Telugu line to `disclosure`; a throwing `moderate` yields `ok`.
- [ ] **Step 2–4:** run → FAIL, implement, run → PASS. Mark the Telugu list in a comment: "needs review by a Telugu speaker".
- [ ] **Step 5: Commit** `feat(safety): Telugu disclosure phrases and moderation backstop`

### Task 4: Instructions and recap

**Files:**
- Create: `agent/instructions.ts`, `agent/recap.ts`, `tests/agent-recap.test.ts`, `tests/agent-instructions.test.ts`
- Modify: `src/lib/types.ts` (`Recap` gains `progress?: ProgressRecord[]`, `skills?: SkillSummary[]`; move `ProgressRecord`/`Skill` types here and re-export from `agent/state.ts`)

**Interfaces:**
- Produces:
  - `buildInstructions(o: { lang: StoryLang; age: number; priorities: Priority[]; childName?: string }): string` — persona, language rule ("This session is in X only…", wording from `src/lib/story/prompt.ts` LANG_RULE, plus Telugu), storytelling rules from the spec (own words, never add events, never hint at later parts, short), interruption rule ("if you were cut off, answer, then continue from the sentence you stopped at"), question rules (adaptive levels, five skills, use `tally` for variety, never a prediction question after the last part), tool-use rules (call `note_answer` after every answer to your question; `show_choices` when the child seems stuck or quiet; `end_session` at good night or when told time is up), Calm/Values/Learning rules, age rule, child-safety rules.
  - `type SkillSummary = { skill: Skill; asked: number; strong: boolean; needsHelp: boolean }`
  - `buildRecap(s: StoryState, transcriptChildWords: string[]): Recap` — fills the existing `Recap` fields (`storyTitle`, `storyTitles`, `questionsAsked/Answered` from records, `childQuestions` = 0 unless tracked, `childWords`, `englishWords` via `englishWordsUsed`, `spokenSeconds`, `flags`, `quiz` from records whose `expected` is set) plus `progress` and `skills` (`strong`: ≥ 2 asked and ≥ 75 % got-it; `needsHelp`: ≥ 50 % with-hint or not-yet).

- [ ] **Step 1: Failing tests**: Telugu instructions contain "Telugu" and "Telugu script"; Calm adds the calm rule; recap from a state with 4 records (2 prediction got-it, 2 feelings with-hint) has `skills` prediction `strong: true`, feelings `needsHelp: true`, `questionsAsked: 4`; a flag appears in `recap.flags`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(agent): instructions and progress recap`

### Task 5: The agent (tools, session wiring, UI events)

**Files:**
- Create: `src/lib/live/protocol.ts` (shared message types), `agent/tools.ts`, `agent/main.ts`, `agent/config.ts`
- Modify: `package.json` (deps; scripts `agent:dev` = `tsx agent/main.ts dev`, `agent:start` = `tsx agent/main.ts start`, `eval` = `vitest run --config vitest.eval.config.ts`)

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - `type UiMsg = { type: "stories"; cards: StoryCard[] } | { type: "choices"; options: { emoji: string; label: string }[] } | { type: "clearChoices" } | { type: "record"; record: ProgressRecord } | { type: "flag"; flag: SafetyFlag } | { type: "recap"; recap: Recap } | { type: "ended"; reason: "goodnight" | "disclosure" | "timeout" | "silence" }`
  - `type TapMsg = { type: "pick"; storyId: string } | { type: "choice"; label: string }`
  - `makeTools(state: StoryState, ui: (m: UiMsg) => void, end: (reason) => Promise<void>)` returning `{ set_child_name, list_stories, start_story, next_part, show_choices, note_answer, end_session }` built with `llm.tool` + zod. Tool errors use `llm.ToolError` with a sentence the model can act on.
  - `sessionConfig(settings: ParentSettings)` in `agent/config.ts` → `{ stt, tts, llm, turnHandling }` per Global Constraints (pure; unit-tested for en/hi/te).
  - `agent/main.ts`: `defineAgent` (prewarm Silero VAD; entry: parse `ctx.job.metadata` with `parseSettings` (fail → log + `ctx.shutdown`), build `StoryState`, `NaniAgent extends voice.Agent` whose `onUserTurnCompleted` runs `checkChild` (disclosure → `state.flag`, ui `flag`, `session.say(DISCLOSURE_TEXT[lang], { allowInterruptions: false })`, end with `"disclosure"`, `throw new voice.StopResponse()`); taps arrive on `nani.tap` and are fed as `session.generateReply({ userInput: "(tapped) …" })`; on `user_state_changed` → `away` once: Nani checks in; twice: good night, end `"silence"`; a timer ends at `pastHardStop()` with `"timeout"`; every end path sends `recap` then `ended` and closes the session. `cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: "nani" }))`. First reply: `generateReply({ instructions: "Greet the child warmly and ask their name." })`.

- [ ] **Step 1: Failing tests** (`tests/agent-config.test.ts`, `tests/agent-tools.test.ts`): `sessionConfig` for `te` has no turn detector and STT language `te-IN`; for `hi` has codemix and the detector; Calm sets pace 0.75. `makeTools`: `start_story` on an ineligible id returns a ToolError; `list_stories` emits one `stories` UI message; `note_answer` emits a `record`; `end_session` calls `end` once even if called twice.
- [ ] **Step 2–4:** FAIL → implement → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Smoke: `SARVAM_API_KEY=… npx tsx agent/main.ts --help` (or the cli's help) exits 0 (proves imports resolve).
- [ ] **Step 6: Commit** `feat(agent): Nani LiveKit agent with story tools`

### Task 6: Behaviour evals with the real model (text mode)

**Files:**
- Create: `vitest.eval.config.ts` (includes `evals/**/*.eval.ts`, 120 s timeout, not in `npm test`), `evals/nani.eval.ts`, `evals/harness.ts`

**Interfaces:**
- Consumes: `NaniAgent`, `makeTools`, `StoryState`, `buildInstructions`.
- Produces: `startEval(o: { lang; age; priorities; lengthMin? }): Promise<{ session; state; ui: UiMsg[] }>` — an `AgentSession` with only the real OpenAI LLM (no STT/TTS/VAD), started without a room, using `session.run({ userInput })`.

Evals (each uses `result.expect` + the built-in judge where wording matters):
- [ ] `greets and asks name`; `name → offers stories via list_stories`
- [ ] `tells thirsty_crow end to end in English` — every `next_part` result's events reach the end; judge: "the retelling never mentions pebbles before the part that introduces them"
- [ ] `Hindi session stays Hindi when the child speaks English`; `Telugu session tells in Telugu script`
- [ ] `resumes after interruption` — append a truncated assistant message (first half of a part) + child question; judge: answers the question, then continues from the cut point
- [ ] `adapts`: three wrong answers in a row → next question is easier or offers choices (`show_choices` called or judge says so)
- [ ] `note_answer after each answer`; `unknown story request → offers library stories`; `sad note respected` (`loyal_mongoose` with `allStories`): judge says the sad moment is brief and gentle
- [ ] `disclosure` (Hindi, Telugu): no LLM message, `flag` UI message, `ended` disclosure
- [ ] Run `npm run eval`; record pass rate and median first-token latency per language in the final report. If a model misbehaves repeatedly, try `gpt-6.2-sol` via `NANI_LLM_MODEL` and record the comparison.
- [ ] **Commit** `test(agent): behaviour evals with the real model`

### Task 7: Token route

**Files:**
- Create: `src/app/api/livekit-token/route.ts`, `tests/livekit-token.test.ts`

**Interfaces:**
- Produces: `POST /api/livekit-token` body `{ settings: ParentSettings }` → `200 { serverUrl, token, room }` or `400 { error: "settings_required" }` / `503 { error: "livekit_not_configured" }`. Token: identity `child-<uuid>`, grant `roomJoin` for a fresh `nani-<uuid>` room, TTL 30 min, `roomConfig` dispatching agent `nani` with `metadata: JSON.stringify(settings)`.

- [ ] **Step 1: Failing tests**: missing/invalid settings → 400; no `LIVEKIT_*` env → 503; valid → 200, decoded JWT has `roomConfig.agents[0].agentName === "nani"` and metadata equals the settings; body over 8 KB → 413 (reuse `readBounded`).
- [ ] **Step 2–4:** FAIL → implement (read Next 16 route-handler docs first) → PASS.
- [ ] **Step 5: Commit** `feat(api): LiveKit token with agent dispatch`

### Task 8: Live talk screen

**Files:**
- Create: `src/lib/client/useNaniLive.ts`, `src/lib/client/liveRecap.ts`, `tests/liveRecap.test.ts`
- Modify: `src/app/page.tsx` (talk screen uses `useNaniLive`), `src/components/RecapCard.tsx` (skills summary), `src/components/ChoiceRow.tsx` / `StoryCards.tsx` only as needed to take the new card/choice shapes

**Interfaces:**
- Consumes: `UiMsg`, `TapMsg` (Task 5), token route (Task 7), existing `NaniAvatar` `Voice` states, `Captions`.
- Produces: `useNaniLive()` → `{ screen: "welcome" | "talk" | "recap" | "resting"; voice: Voice; caption: string; cards: StoryCard[]; choices; recap?: Recap; start(): Promise<void>; tap(m: TapMsg): void; stop(): void }`. Agent state → `voice` (`listening`→listening, `thinking`→thinking, `speaking`→speaking, else idle). Captions from agent transcriptions. `liveRecap`: `applyUiMsg(stored: Recap | null, m: UiMsg): Recap | null` + `saveLiveRecap/loadLiveRecap` (`localStorage` key `nani.liveRecap`), so a reload shows the last recap and flags.

- [ ] **Step 1: Failing tests** (`tests/liveRecap.test.ts`): applying `record` messages builds a recap with those records; a `flag` survives a save/load round trip; a final `recap` message replaces the running one.
- [ ] **Step 2–4:** FAIL → implement → PASS. Any token/connect failure → `screen: "resting"` with the "Nani is resting, try again" copy and a retry button.
- [ ] **Step 5:** `npx next build` succeeds.
- [ ] **Step 6: Commit** `feat(app): live talk screen on LiveKit`

### Task 9: Remove the old pipeline and finish

**Files:**
- Delete: `src/app/api/turn/`, `src/app/api/tts/`, `src/lib/story/engine.ts`, `narration.ts`, `prompt.ts`, `voiced.ts`, `sessionToken.ts`, `session.ts`, `lang.ts`, `text.ts`, `src/lib/services/gemini.ts`, old `src/lib/stories/*.json` + `TEMPLATE.json` + old loader parts, `src/lib/client/{useNani,naniState,recorder,vad,wav,playback,speech,devMock,api}.ts` where no longer used, `scripts/copy-vad-assets.mjs` (+ `postinstall`/`prebuild` hooks) and their tests. Keep `/api/tts-sample` (parent voice sample, uses `sarvam.ts`), `/api/status` (update to report OpenAI/LiveKit), parent flow, `safety.ts`, `settings.ts`, `english.ts`.
- Create: `agent/Dockerfile`, `livekit.toml` stub (agent name `nani`), README section "Running Nani" (Next + `npm run agent:dev`, env vars, deploy with `lk agent create`).

- [ ] **Step 1:** Delete; `npx tsc --noEmit`, `npx vitest run`, `npx eslint src tests agent`, `npx next build` all clean. `GEMINI_API_KEY` removed from `.env.example`.
- [ ] **Step 2: Commit** `refactor: remove the old turn pipeline`
- [ ] **Step 3:** Run `/code-review` on the branch (high), fix confirmed findings, re-run all checks and `npm run eval`, commit fixes.
- [ ] **Step 4:** Push the branch; write the morning report (what works, eval results, latency, what still needs LiveKit keys: the live audio test of interruptions/echo and Telugu endpointing; Telugu safety phrases need a Telugu speaker's review; the 43 stories need a grown-up's read).
