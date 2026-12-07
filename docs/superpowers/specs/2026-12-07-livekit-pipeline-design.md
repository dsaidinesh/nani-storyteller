# Nani on LiveKit: a natural, tool-driven storyteller

Date: 2026-12-07 · Branch: `livekit-pipeline`

## Why

Today each child turn is a full round trip (record → upload → Sarvam STT → Gemini → Sarvam TTS → play),
3–6 s, with no talking over Nani. Story telling is a fixed chunk/pause state machine with strict JSON
output checks; when Gemini is slow, overloaded or off-spec, Nani falls back to canned lines ("What a lovely
question! Nani will think about it…"), so she often doesn't really answer. The user wants Nani to feel like
ChatGPT voice mode: the child just talks, Nani answers quickly and intelligently, and the child can cut in
anywhere. The same backend must later serve a small ESP32 audio device a colleague is building.

## Goals

- Natural conversation: replies start in about 1–1.5 s; the child can interrupt Nani at any moment, including
  mid-story; Nani answers and then picks the story up naturally from where she was cut off.
- Nani is an intelligent storyteller: one OpenAI agent that tells the stories in her own words and runs the
  session through tools, instead of a hard-coded state machine.
- Questions adapt to the child's understanding (harder when they're getting it, easier/hints when they're not,
  fewer when they're sleepy).
- Every question and answer is recorded as a structured progress record, so the parent recap gets richer now
  and per-child progress tracking can be added later without changing the record.
- Keep Nani's Indian grandmother voice (Sarvam Bulbul) and the existing look: avatar, captions, story cards.
- One language per session, chosen by the parent at setup: **English, Hindi or Telugu** (Telugu is new in this build).

## Non-goals (this build)

- Saving progress across sessions / a database / a parent progress dashboard (records are designed for it, not stored).
- The ESP32 device client (it joins the same agent later; LiveKit's ESP32 SDK is a developer preview).
- Multilingual / Hinglish switching mid-session.
- OpenAI Realtime speech-to-speech (considered, not chosen; see Approaches).
- Changing the parent setup flow (beyond what `main` already has).

## Anti-goals (failure even if it works)

- Nani drifts from the story: invents plot, skips ahead, spoils the ending, or rambles for a minute.
- The child-safety disclosure path depends on the model behaving. It must stay deterministic code.
- Nani's own voice or room noise counts as the child interrupting (constant self-interruptions).
- A child who doesn't talk can't play: tapping must still work for story choice and answers.
- Nani speaks the wrong language for the session.

## Constraints

- Stay TypeScript. Use the new story library (below); reuse `safety.ts`, the parent settings types and the
  recap UI rather than rewriting them.
- Keys: `OPENAI_API_KEY`, `SARVAM_API_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
  (already in `.env.example`). Gemini is no longer used by the conversation.
- The Next.js app stays on Vercel. Vercel can't host a long-running agent; the agent runs as its own process
  (LiveKit Cloud agent hosting; locally `dev` mode).
- Library versions as of 2026-12-07: `@livekit/agents` and `-plugin-sarvam/-openai/-silero` 1.11.x,
  `livekit-server-sdk` 2.20.x, `livekit-client` 2.26.x, `@livekit/components-react` 2.9.x.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A. OpenAI Realtime (speech-to-speech)** | One model hears and speaks | Most fluid and fastest (~0.5–1 s), but Nani's Hindi sounds foreign, not like an Indian nani |
| **B. LiveKit pipeline: Sarvam STT → OpenAI LLM → Sarvam Bulbul TTS** | Streaming cascade inside a LiveKit agent | Keeps the Indian voice and Sarvam's Hindi/Indian-English STT; ~1–1.5 s; interruptions still natural. Slightly less fluid than A |
| C. Keep the current HTTP pipeline, just stream it | Same `/api/turn`, streamed | Still no real interruption or turn detection; would re-build what LiveKit gives |

**Chosen: B** (the user's pick: Nani's Indian voice matters). The TTS/LLM are plugins, so A stays a small swap later.

For story delivery, the user rejected "read the stored chunks verbatim, LLM only for chat" in favour of
**the model as storyteller, driven by tools** (below).

## Architecture

```
Browser (Next.js page)                LiveKit Cloud                Nani agent (Node, @livekit/agents)
  mic/speaker, avatar, captions  ⇄  room (WebRTC, Opus, AEC)  ⇄   Silero VAD + LiveKit turn detector
  story cards, answer chips                                       Sarvam STT (streaming, session language)
        │                                                         OpenAI LLM (Responses API, streaming, tools)
        └─ POST /api/livekit-token ── token + agent dispatch       Sarvam Bulbul v3 TTS (streaming, "ritu")
           (carries parent settings as dispatch metadata)         Story state + tools + safety hook
```

- **Token route** (`/api/livekit-token`, Next.js): requires completed parent setup (valid settings; the UI already
  requires setup before play, so the route answers 400 without them). Validates the parent settings with the existing
  `parseSettings`, creates a room-scoped participant token, and dispatches the agent by name (`nani`) with the
  settings as dispatch metadata. Keys stay server-side.
- **Agent** reads the settings from the job metadata and configures itself: language (STT `languageCode`
  `hi-IN` + `mode: codemix`, or `en-IN` + `transcribe`; TTS `targetLanguageCode`), pace (calm → slower),
  age band, priorities, length budget.
- **LLM**: `openai.responses.LLM`, model from env `NANI_LLM_MODEL`, default `gpt-6-luna` (the user's pick; measured 2026-12-07: first word 0.5–2.2 s, good Hindi, no spoilers; `gpt-6.2-sol` was the steadiest at ~0.6–0.75 s and is the fallback if luna's latency spikes; `gpt-5.4-mini` gave the ending away), low reasoning
  effort. Final choice is tuned during the build by talking to her.
- **Turn handling**: built-in multimodal turn detector (`inference.TurnDetector`, supports Hindi). Interruptions
  on, with false-interruption resume on; minimum interruption duration tuned so Nani's own voice/echo doesn't cut
  her off. On interruption LiveKit truncates Nani's last message to what was actually heard, which is what lets
  her resume from the right place.

## Story library (new, replaces the 5 old stories)

The 43 stories in `src/lib/stories/library/` (one `<id>.json` each, plus `index.json`, `README.md`, and the
`source/` text they were built from) replace the 5 stories in `src/lib/stories/*.json`. They are Team Nani's own
retellings of Panchatantra, Jataka and Indian folk tales. Shape per story: `id`, `title`, `title_hi`,
`collection`, `themes`, `mood` (gentle/funny/exciting/surprising/sad/dark), `bedtime`, `age_min`, `minutes`,
`characters`, `summary`, `parts` (5–6 English paragraphs), `moral`, `moral_hi`, `quiz {question, answer}`,
`note` (how to handle a sad/scary moment; 14 stories have one).

- **Which stories are offered:** only `age_min ≤ child's age` and, unless `NANI_ALL_STORIES=1`, only
  `bedtime: true` (38 of 43). With 30+ eligible stories, `list_stories` offers a handful (about 4–6), picked
  by the parent's priorities and the child's request ("a funny one", "a lion story" → themes, mood, characters).
  *(Builder's call on the exact picking.)*
- **Language:** parts are English only. In a Hindi session Nani tells each part in Hindi in her own words (the
  model translates as she retells); titles and morals use `title_hi` / `moral_hi`.
- **`note`** is given to Nani with the story and followed (e.g. keep the sad ending short and gentle).
- **No icons in the data:** story cards use a per-story emoji chosen by the builder (a small `id → emoji` map) or
  a generic book icon.
- **Target words** (for the "new words" skill and the recap's English words) aren't in the data any more: Nani
  picks 2–3 story words per story, or the recap derives them from the parts. *(Builder's call.)*
- The README mentions a Python `scripts/build_library.py` that isn't in the repo; the JSON files are the
  source of truth here. A small TS loader validates them at agent start (fields present, 4–8 parts).
- **Grown-up review:** per the README, someone should read every story once before parents see it.

## Telugu (new language)

- Parent setup's language question gets a third choice, Telugu. `StoryLang` becomes `"en" | "hi" | "te"`; the
  parent settings validation, the session language and the recap accept it. UI copy stays as it is (English,
  and the existing Hindi UI option); only the story language list grows.
- Sarvam STT `languageCode: "te-IN"` (codemix, since children mix English words in), TTS
  `targetLanguageCode: "te-IN"`, same "ritu" voice. Verified 2026-12-07: `gpt-6-luna` replies in natural simple
  Telugu script and Bulbul v3 "ritu" speaks it.
- Stories have no Telugu text: Nani tells the parts, titles and morals in Telugu herself (as for Hindi parts).
  Story cards show the English title.
- **Turn detection:** LiveKit's turn detector does not support Telugu. Telugu sessions use VAD + STT endpointing
  with a tuned silence delay (start around 0.8–1 s) instead; Hindi and English use the turn detector. Acceptance
  is "doesn't regularly cut the child off or leave long gaps", tuned by testing.
- Safety: `classifyChild` has English/Hindi phrase lists only. A Telugu disclosure must also be caught: add a
  Telugu phrase list (reviewed by a Telugu speaker) **and** an LLM-independent fallback: the agent asks OpenAI's
  moderation endpoint on each Telugu child turn. *(Builder's call on the exact mechanism; the requirement is that
  Telugu gets the same deterministic stop-and-say-the-fixed-line behaviour, with a Telugu `DISCLOSURE_LINE`.)*

## Nani's tools

The model never sees the whole story. Tools hand it one part at a time, which keeps the plot exact and makes
spoilers impossible.

| Tool | Does |
|---|---|
| `list_stories()` | The stories to offer (titles, icons, short hook), ordered by the parent's priorities (values → strongest moral first, as today). Also shows the story cards on screen. |
| `start_story(id)` | Starts a story; returns its title (session language), mood, `note`, and its first part (English source text; Nani tells it in the session language). |
| `next_part()` | Returns the next part (same shape), or `{ done: true, moral }` at the end. |
| `show_choices(options)` | Optional: 2–3 tappable answer chips for the question Nani is asking now (emoji + short label). A tap reaches the agent as the child's answer. |
| `note_answer(record)` | Records one progress record (below). Called after the child answers a question Nani asked. |
| `end_session(reason)` | Good night (or "another story?" if time is left, then ends). Sends the recap to the screen and closes. |

Storytelling rules in the instructions: tell each part in your own warm words, close to the source text, a few
sentences at a time; never add events, characters or outcomes that aren't in the parts you were given; never
hint at later parts; keep target words in; after each part, usually ask one question about it.

Moving on is Nani's judgment (a good answer, "go on", a long chat, silence, a sleepy child), not a fixed count.
The parent's length budget is tracked in agent state; the tools tell her when time is nearly up so she wraps up
instead of starting another story.

## Session flow (what carries over from today)

- **Name first.** Nani greets and asks the child's name (as today); it's used in her lines and the recap. *(Builder's call, settled.)*
- **Story pick** by voice or card tap, then the story, then the moral, then "one more?" if the length budget
  allows (`budgetLeft` logic as today), else good night.
- **Learning priority:** the end-of-story quiz becomes 1–2 adaptive **recall** questions after the story,
  recorded as progress records (no separate quiz phase). `Recap.quiz` is derived from those records.
- **Calm priority:** instructions ask for fewer questions and less chat, softer and slower (TTS pace 0.75 as today).
- **Values priority:** strongest-moral stories offered first, moral said clearly at the end (as today).

## Adaptive questions

The new stories have no stored questions, so Nani chooses the skill for each question herself, from the five
skills: **recall** (what happened), **prediction** (what happens next; never after the last part),
**feelings** (how a character feels), **reasoning** (why), **new words**. The agent nudges variety: tool results
include the per-skill tally so far, so she doesn't ask only recall questions. The story's `quiz` question is the
model answer for one recall question at the end (with Learning priority, always asked).

Nani writes the actual question herself and adapts:

- getting it easily → a harder question ("Why didn't the crow just give up?")
- struggling → easier, a hint, or a two-way choice ("Was the pot full, or almost empty?")
- sleepy or drifting → fewer questions, keep the story flowing

Recall answers: the model's verdict is the `result`. The new stories have no keyword lists, so there is no
deterministic cross-check; for the story's `quiz` question the record also stores the expected answer so the
recap can show it. *(Settled: model judges.)*

The agent keeps a running per-skill picture of the session (from the records so far) and gives it back to
the model in tool results, so adaptation is consistent rather than vibes.

### Progress record (designed for future storage)

```ts
type ProgressRecord = {
  storyId: string;
  partId: string;            // segment id
  skill: "recall" | "prediction" | "feelings" | "reasoning" | "new-words";
  level: "easy" | "medium" | "hard";
  question: string;          // what Nani asked, in session language
  answer: string;            // the child's words, or the tapped choice
  result: "got-it" | "with-hint" | "not-yet";
  at: number;                // ms since session start
  expected?: string;         // the story's quiz answer, when this was the quiz question
};
```

**Nothing is lost if the session ends badly.** The agent pushes each progress record and any safety flag to
the page the moment it happens, and the page keeps the running recap in `localStorage`. If the tab closes, the
network drops, hold-to-exit is used or the agent crashes, the parent still sees the recap and any disclosure
flag. *(Settled.)*

The recap (existing `Recap` type, extended with `progress: ProgressRecord[]` and a per-skill summary) is
built in the agent from these records plus the transcript, and sent to the page at the end. The `RecapCard`
shows the per-skill summary ("strong at predicting, needed hints on feelings").

## Safety (deterministic, not the model)

- Every final child transcript goes through `classifyChild` in the agent's user-turn hook **before** the LLM
  sees it. On `disclosure`: Nani says the fixed `DISCLOSURE_LINE` (not interruptible), the flag goes into the
  recap, the LLM is not called, and the session ends, exactly as today.
- Instructions carry the existing child-safe rules; OpenAI's output is short and story-bound. No output script
  check is needed any more (the session language is fixed and the prompt is simple).

## Page (frontend)

- The child's talk screen connects to the room with `livekit-client` / `@livekit/components-react` instead of
  `useNani`'s record/upload loop. Echo cancellation and noise suppression on.
- Avatar `Voice` state comes from the agent state (`listening / thinking / speaking`); captions from the
  agent's live transcriptions.
- Story cards, answer chips and the recap arrive from the agent on a small data channel (text stream or RPC,
  builder's choice); taps go back the same way.
- Parent setup, home and recap screens are unchanged except that the recap shows the skills summary.
- Silence: if the child is quiet for a while, Nani gently checks in once; after more silence she says good
  night and ends (mirrors today's "still there?" then sleep).

## Cost and abuse guard

The token route is public (as the app is today). For this build: settings required, one room per token, and the
agent enforces a **hard stop** at the parent's length + 5 minutes, ending with good night. Rate limiting is out
of scope for the prototype and noted as a known risk. *(Settled for the prototype.)*

## Hosting during the build

Develop with the agent running locally in `dev` mode against a LiveKit Cloud project (the free tier is enough
for development; the local turn detector `v1-mini` is used when self-hosted). Deploying the agent to LiveKit
Cloud hosting is the last step and is checked against the free tier's limits then. *(Settled.)*

## Repo changes

- `agent/`: the Nani agent (entry, instructions, tools, story state, safety hook, recap builder), reusing
  `src/lib/stories`, `src/lib/story/safety.ts`, `src/lib/story/settings.ts` and `src/lib/types.ts`.
- `src/app/api/livekit-token/route.ts`: token + dispatch.
- Talk screen + hook rewritten on LiveKit; `RecapCard` gains the skills summary.
- Stories: the new library in `src/lib/stories/library/` replaces `src/lib/stories/*.json`, `TEMPLATE.json` and
  the old loader/chunking code; the story-validation tests are rewritten for the new shape.
- The old pipeline (`/api/turn`, `engine.ts` state machine, Gemini service, client recorder/VAD/playback) is
  removed in this branch once the new one passes the acceptance checks. `/api/tts-sample` (parent voice sample)
  stays.
- Agent deploy: `lk agent create` (Dockerfile + `livekit.toml`), secrets on LiveKit Cloud.

## Acceptance

- A sample of at least 8 stories (covering each mood, including one with a `note`), in Hindi and English (Telugu below): Nani
  tells the whole story, plot unchanged, ending not spoiled, `note` respected. All 43 load and validate.
- Interrupting mid-story with a question: Nani stops within ~0.5 s, answers, and resumes from where she stopped.
- Nani doesn't interrupt herself on laptop speakers (no headphones).
- Replies start in ~1.5 s or less on a normal connection (measured from end of child speech).
- Tapping alone (no speaking) can pick a story and answer questions.
- A disclosure phrase ends the session with the fixed line, in all three languages.
- Telugu: at least 3 stories told end to end in Telugu, with an interruption and questions.
- The recap shows per-skill results that match what happened.
- Unit tests for the tools/story state, the record/recap builder and the safety hook; the existing safety and
  story-validation tests keep passing.

## Left to the builder

Exact package layout and how the agent resolves the `@/` imports; text stream vs RPC for UI events; the
instruction wording; turn/interruption tuning values; whether `list_stories` cards are shown by a tool or an
event; logging format.
