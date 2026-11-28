# Nani — a voice storyteller that gives Indian kids the confidence to speak

Design doc · 2026-11-28 · for Scaler × Wispr Flow hackathon, Round 2 (submit by 30 Nov 2026, 11:59 pm)

## 1. Intent and why

Kids in India used to hear stories from their Nani/Dadi — slow, warm, in their own language, with room to interrupt and add ideas. Nani recreates that, by voice, and uses it to solve a real problem.

The problem comes from *Voice-Based Chatbots for English Speaking Practice in Multilingual Low-Resource Indian Schools* (Shashidhara et al., CHI '26, arXiv 2601.19304). Findings we build on:

- 78% of Grade 7–8 students in low-fee Delhi schools were anxious about speaking English; 95% thought it essential. Over 5 days with a patient bot, "predominantly English" speakers rose 29% → 76%. **The barrier is fear, not ability.**
- Their bot failed in fixable ways: replies at ~grade-12 reading level vs kids at ~grade 2; ~29 tokens per bot turn vs ~5 per child; TTS too fast with an unfamiliar accent; ASR broke on Hinglish and Indian names; 35% of kids struggled with hold-to-talk; network errors ended ~half the sessions.
- Kids preferred home use (65%), but parents/teachers worried about unsupervised use.

**Nani** is the patient listener, disguised as play. A child co-creates a story with Nani out loud, in Hindi/Hinglish/broken English. Nani never corrects, stays simple and slow, and gently weaves in English. Parents get a recap.

- **Hackathon theme:** Inclusive education.
- **Voice-first fit:** a child can't type a story. Speaking *is* the whole interaction.
- **Pitch line:** "Every child deserves a Nani who has time for one more story."

## 2. Users

- **Primary:** children aged 8–12 (school-going), Hindi/Hinglish speakers, little English confidence. Likely on a parent's Android phone or a school tablet.
- **Secondary:** a parent who reads the end-of-session recap.

## 3. Goals, non-goals, anti-goals

**Goals (the one core flow, end to end):**
1. The child picks a story theme by voice or by tapping a picture.
2. They co-create a story with Nani over about 6 steps and 5–7 minutes, by voice.
3. The story always reaches its ending.
4. A parent recap card appears at the end.

**Non-goals (not building now):** accounts or login, saved history across sessions, multiple Indian languages beyond Hindi/Hinglish/English, a teacher dashboard, a mobile app, open-ended chat.

**Anti-goals (a failure even if it technically works):**
- Nani lectures, corrects grammar, or quizzes the child, which brings back the anxiety.
- Nani speaks long, complex, or fast English.
- The conversation leaves the story world or becomes an open chatbot.
- Unsafe content reaches the child.
- The app won't start without keys.

## 4. Constraints (from the hackathon rules)

- Runs with `docker compose up`. Public GitHub repo with no secrets committed.
- Must start and show its main screen **with no `.env` and no keys**. A feature that needs a missing key shows "key not set" and falls back.
- `.env.example` lists every environment variable with placeholder values.
- Demo video of 3 minutes or less showing live voice. Pitch deck PDF (problem, users, dependencies, launch plan). A live link is optional.
- About 2.5 days to build, so the scope is the single flow above.
- Use free tiers only.

## 5. Approaches considered

| Approach | Listening | Thinking | Voice | Trade-off |
|---|---|---|---|---|
| **A. Indian voice stack (chosen)** | Sarvam Saaras v3 | Gemini Flash (free tier) | Sarvam Bulbul | Handles Hinglish best and gives a warm Indian voice with adjustable speed. Two accounts, both free (Sarvam includes ₹1,000 starter credit). |
| B. All OpenAI | Whisper / gpt-4o-transcribe | gpt-4o-mini | OpenAI TTS | Simplest, but it's the paper's own stack: foreign accent, weak Hinglish. Paid. |
| C. Browser-only | Web Speech API | any LLM | speechSynthesis | Free with no keys, but Chrome only, robotic Hindi voice and weak Hinglish. **Kept as the automatic fallback.** |

| D. Gemini Live (speech in, speech out) | `gemini-3.8-live` | same | Gemini voice | About 1 second faster to the first sound and much less code. But we can't check Nani's words before the child hears them, it heard Hindi worse, the voice isn't Indian, and steering through the story steps is harder. Free-tier session limits are unclear. **Rejected after testing.** |

The user chose **A, with C as the fallback**, for these services: Sarvam Saaras v4 in `codemix` mode (listening), **Gemini `gemini-3.5-flash-lite`** (thinking), and Sarvam Bulbul v3 in a Hindi female voice at about 0.85 pace, **streamed** (voice). Wispr's product isn't required by the hackathon, so we don't use it.

**Measured on 2026-11-28 (free keys, one Hinglish child line):**

| Approach | Listening | Thinking | Voice | First sound |
|---|---|---|---|---|
| A, measured | Sarvam STT, 0.3 s (accurate codemix) | Flash Lite, about 1.0 s | Bulbul, about 1.8 s | about 3.1 s |
| A, target with streamed voice | — | — | — | about 2 s (untested) |
| D (`gemini-3.8-live`) | — | — | — | about 2.2 s |

- `gemini-3.8-flash` returned a 503 ("high demand") during the test. The thinking adapter needs a retry and a fallback model (`gemini-flash-lite-latest`), and then scripted lines.
- **Development runs without Docker** (`npm run dev`). The user's machine has 8 GB of RAM and no Docker. The Docker files exist, but `docker compose up` still needs testing on a machine that has Docker.

## 6. The experience

```
┌──────────────────────────────┐
│     [ 🧓 Nani illustration ]  │
│  "Aaj kaunsi kahani sunoge?"  │
│  [🐘] [🐦] [🐒] [🪁] [🍬]     │  ← theme cards (tap or say it)
│                              │
│        ( ● TAP TO TALK )      │  ← one tap start/stop, not hold
│   live caption of Nani/child │
└──────────────────────────────┘
          … 6 story steps …
┌──────────────────────────────┐
│  📖 "The Brave Elephant"      │
│     — made by Aarav           │
│  Parent recap:                │
│  • English words used: 7      │
│    brave, river, friend …     │
│  • Spoke for ~2 min           │
│  • Safety flags: none         │
└──────────────────────────────┘
```

- **Talking:** one tap to start and one to stop. Voice-activity auto-stop is a stretch goal. Big icons and visual cues show Nani's state: *listening*, *thinking*, *speaking*.
- **Name:** the child's name comes in by voice at the start ("Tumhara naam kya hai?"). Only the first name is kept, and only for the session.

## 7. Story engine (themes live in the codebase)

There is no good free story API: StoryWeaver has no documented API, and the others have unclear licenses. So themes are **hand-written JSON files in the repo**. The AI only ever works inside a frame a human wrote.

**Theme file (illustrative):**
```json
{
  "id": "elephant-river",
  "title": { "hi": "Chhota Haathi aur Nadi", "en": "The Little Elephant and the River" },
  "icon": "🐘",
  "targetWords": ["brave", "river", "friend", "help", "fast"],
  "moral": "Friends help each other be brave.",
  "steps": [
    { "id": "opening",    "goal": "Set the scene; ask the child to name the elephant.", "maxTurns": 2 },
    { "id": "friend",     "goal": "Child picks a friend animal (accept anything).",        "maxTurns": 2 },
    { "id": "problem",    "goal": "River is too fast to cross; ask what they should do.",  "maxTurns": 2 },
    { "id": "childIdea",  "goal": "Build the story on the child's idea, whatever it is.",  "maxTurns": 3 },
    { "id": "resolution", "goal": "It works out; echo English words the child used.",      "maxTurns": 2 },
    { "id": "ending",     "goal": "'Aur is tarah…' + moral; ask child to name the story.", "maxTurns": 1 }
  ]
}
```

- **Starter themes (5):**
  1. Little elephant and the river
  2. The clever crow
  3. The monkey and the crocodile
  4. The lost kite
  5. The festival-sweets thief

  All are Panchatantra-style and written by us.
- **The step machine lives in code, not in the AI.** The server tracks the current step and its turn count. After `maxTurns`, or when the AI signals the step goal is met, it moves to the next step. After the ending step, the session closes. So a story can't loop forever.
- **What the AI gets each turn:** the Nani persona rules, the current step goal, the story so far (short), the child's last utterance, and the target words. It returns structured JSON: `{ naniLine, stepDone, englishWordsChildUsed[], safetyFlag }`.
- **Nani's language rules (in the prompt and checked in code):**
  - Reply in 1–2 short sentences, about 25 words maximum.
  - Speak mostly simple Hindi with simple English words woven in, at a grade 2–3 level.
  - End every turn with a question, except the final one.
  - Never correct the child. When the child uses an English word, praise or echo it ("Haan, *brave* haathi!").
  - **Adaptive:** if the child used English recently, mix in a bit more. If the child goes quiet or gives very short replies, use more Hindi and simpler questions.
- **If the child is silent or the input can't be heard:** Nani re-asks gently, offering two choices ("Bandar ya tota?"). After 2 misses she makes the choice herself and moves on.

## 8. Safety

- **Closed world:** Nani only tells the chosen story. Anything off-topic gets a gentle steer back ("Achha! Par pehle dekhein haathi ka kya hua…").
- **Two-sided check:** the child's transcript and Nani's reply both pass Gemini's safety settings (strict) plus a small keyword list for Hindi/Hinglish. An unsafe Nani reply is replaced by a fixed safe line.
- **Disclosure handling (user decision: pause and end gently):** if the child says something worrying (harm, abuse, distress), Nani steps out of the story warmly ("Yeh baat bahut zaroori hai. Kisi bade ko zaroor batana."). **The story stops there** and the session moves to a `disclosure-ended` state, then goes straight to the recap. The recap shows a clear flag **with the child's exact words**, which are kept in memory only for that recap. Nani never asks probing follow-ups.
- **Gemini safety blocks (my call):** a blocked *child* input is checked against the disclosure keyword list. If it matches, it's treated as a disclosure. If not, it gets the off-topic steer. A blocked *Nani* output is replaced with the fixed safe line.
- **Privacy:** no accounts, no audio stored, transcripts kept in memory for the session only, no ads, no third-party analytics. Shown on the parent card.
- **Pitch talking point:** safety comes from the design itself: human-written frames, a step machine in code, and checks on both sides.

## 9. Architecture

- **One Next.js app (TypeScript), one Docker container,** started with `docker compose up` on port 3000.
- **Client:**
  - Captures the mic (MediaRecorder) and sends audio to the server.
  - Plays Nani's audio and shows captions.
  - Shows the theme picker and the recap card.
- **Server routes:**
  - `POST /api/session` starts a session with a chosen theme and returns Nani's opening line and audio.
  - `POST /api/turn` takes the child's audio and returns `{ transcript, naniLine, audio, step, done }`.
  - `GET /api/recap` returns the parent recap.
- **Session state:** in memory on the server, keyed by session ID. No database.
- **Services, each behind a small adapter:**
  - Listening: Sarvam Saaras (`SARVAM_API_KEY`), falling back to browser Web Speech on the client.
  - Thinking: Gemini `gemini-3.5-flash-lite` (`GEMINI_API_KEY`), falling back first to `gemini-flash-lite-latest`, then to **scripted lines** from the theme JSON, so the whole story is still playable with no keys.
  - Voice: Sarvam Bulbul v3 in a Hindi female voice at slowed speed, **streamed** so audio starts playing early (`SARVAM_API_KEY`), falling back to browser `speechSynthesis` (hi-IN).
  - **Current state of the repo:** a Next.js 16 + TypeScript + Tailwind scaffold with the `sarvamai` npm SDK installed and `scripts/sarvam-hello.mts` as the key check. Sarvam can also be called directly over REST with `fetch`; the test used `https://api.sarvam.ai/speech-to-text` and `/text-to-speech` with the `api-subscription-key` header.
- **Key status:** a small indicator shows each service as live, "key not set", or using the fallback.
- **`.env.example`:** `SARVAM_API_KEY=`, `GEMINI_API_KEY=`, and an optional `NANI_TTS_VOICE=` and `NANI_TTS_PACE=`.

### Decisions settled after the builder review

- **Where it runs (user decision: both):** judges use laptop Chrome at `localhost:3000` after `docker compose up`. A hosted **HTTPS** live link is also needed for real Android phones (microphones require HTTPS) and earns the live-link bonus. The same container is deployed to a free host. The host itself is the builder's call.
- **Script (my call):** Nani's lines are Devanagari Hindi with English words in Latin script, for example "एक बहुत *brave* हाथी था". Bulbul pronounces this correctly, kids in Hindi-medium schools can read the captions, and it makes "English words the child used" easy to detect. Saaras returns transcripts in the same mixed-script form (its codemix/transcribe mode).
- **Fallback timing (my call):** fallbacks apply **per turn**, not only at startup. If Gemini fails on a turn, that turn uses the scripted line for the current step. If Sarvam listening or voice fails, the client uses the browser fallback for that turn. The story state lives on the server, so it survives either failure. The status indicator shows what is in use right now.
- **Answering without voice (my call):** each step can offer 2–3 picture choices as tap buttons. They're always visible as a small row and become the main way to answer when browser speech recognition isn't available (Firefox, no key). This ensures the story can always be finished.
- **Counting English words (my call):** the count is the unique Latin-script words in the child's transcripts that appear in a small bundled list of common English words (about 2k). Target words the child used are highlighted. The count doesn't depend on Gemini, so it also works with no keys.
- **Scripted fallback lines (my call):** fixed lines for each step, with one or two slots (`{childName}`, `{choice}`). The slots are filled from the tap choice or by simple matching against that step's choice words. Anything more complex is out of scope.

## 10. Deliverables

1. Public GitHub repo with a README covering run steps, keys and fallbacks, and the paper citation.
2. A demo video of 3 minutes or less: a kid-style Hinglish session through one theme, ending on the recap.
3. A pitch deck PDF covering:
   - the problem, using the paper's numbers
   - users
   - what it depends on (Sarvam, Gemini, and fallbacks)
   - safety
   - a launch plan: home use through parents, then school "speaking lab" slots (paper: about 30 minutes, 3 times a week), and a possible DIKSHA route
4. Optional live link.

## 11. Left to the builder

- UI styling and the Nani illustration (warm, kid-friendly, large tap targets).
- The exact prompt wording, the safety keyword list, and the Sarvam voice and speed values.
- The scripted fallback lines for each step of each theme.
- Whether the recap also gets read aloud.
- Hosting for the optional live link.
