# Nani

A voice bedtime storyteller for Indian kids. Nani is a grandmother who tells stories from a library of 43 Panchatantra and folk tales, in English (Hindi and Telugu are built but paused while English is perfected). The child can talk over her at any time, ask her anything mid-story, and answer her questions. Her questions adapt to how the child is doing, and the parent gets a recap with a per-skill summary. Built for the Scaler x Wispr Flow hackathon (Round 2, voice-first prototype for India).

## The problem

From "Shashidhara et al., CHI '26, arXiv 2601.19304" (a study of children in India using voice bots):

- 78% of the children were anxious about speaking English.
- Bots reply at roughly a grade-12 reading level, while the children are at roughly grade 2.
- Children who spoke "predominantly English" went from 29% to 76% in 5 days of use.

Nani speaks simply, never corrects the child, and lets them interrupt like a real person.

## How it works

```
browser (Next.js page)                      LiveKit Cloud room                     Nani agent (Node worker)
  mic, always open  ───────────── audio ──────────────────────────▶  Silero VAD + turn detector
                                                                      Deepgram Nova-3, en-IN (speech-to-text)
                                                                      safety gate on the child's words
                                                                      OpenAI gpt-6-luna + story tools
  Nani's voice + captions ◀────── audio + transcript ─────────────── Inworld TTS 2 "Priya" (voice)     
  story cards, answer chips, recap ◀── nani.ui text stream ───────── tools: list_stories, start_story, ...
  taps ──────────────────────────── nani.tap text stream ─────────▶
```

- **Speech runs on LiveKit Inference.** Deepgram (hearing) and Inworld (voice) are reached through the LiveKit key and billed to the LiveKit project, so English needs no other speech accounts. `NANI_TTS="model:voice"` swaps the voice in one line (e.g. `inworld/inworld-tts-2:Anjali`). The voice runs in LiveKit's expressive mode: the model marks how each line should sound (excited, hushed, a soft chuckle) and Inworld acts it out, so Nani sounds like a storyteller instead of reading flatly. No filler words, crying or coughs; slower pace for Calm sleep. Hindi and Telugu still use Sarvam in the code; the parent setup hides them, and a saved Hindi or Telugu choice gets an English session.
- **One room per session.** "Start story" asks `POST /api/livekit-token` for a token to a fresh room. The token also dispatches the `nani` agent into that room, with the parent's settings as job metadata.
- **Full duplex.** The mic stays open, so the child can cut in any time. LiveKit stops Nani's audio and keeps only what she actually said in her history, so she answers the child and then picks the story up from there. English and Hindi use LiveKit's turn-detector model to judge when the child has finished speaking. Telugu has no such model, so it uses silence (800 ms, patient for children).
- **The model tells, the tools protect the story.** Nani never makes up a story. `list_stories` offers only stories the child is old enough for (and bedtime-friendly ones unless `NANI_ALL_STORIES=1`). `start_story` and `next_part` hand her the story one part at a time, so she can't spoil what comes next. Each part comes in English and she tells it in the session language, in her own warm words.
- **The story flows.** Nani tells part after part without stopping, and pauses for a question only at question points: every third part (every other part for Learning, none mid-story for Calm sleep, never the first or last part). Each part says `askHere`, and `next_part` won't go past a question point until the child has said or tapped something. The child can still cut in at any moment.
- **Questions adapt.** Each question practises one of 5 skills: recall, prediction, feelings, reasoning or new words. She records each answer with `note_answer` (got it, with a hint, or not yet), and the running tally comes back to her. A child who is struggling gets easier questions or choices (`show_choices` puts tappable chips on screen); a child who is doing well gets harder ones.
- **One language per session.** Nani speaks the parent's chosen language all session, even if the child switches.
- **Ending.** She stops after the parent's chosen length. Another story is offered only if at least 2 minutes are left, and there is a hard stop at length + 5 minutes. If the child goes quiet, she checks in once, then says good night. Every ending sends the recap to the page.

The agent's code is in `agent/`: `main.ts` (the session), `tools.ts`, `state.ts` (story state, unit-tested), `instructions.ts`, `safety.ts`, `recap.ts` and `config.ts`. The page side is `src/lib/client/useNaniLive.ts`, and the messages between agent and page are typed in `src/lib/live/protocol.ts`.

## Stories

43 stories live in `src/lib/stories/library/`, one JSON file each: Team Nani's own retellings of traditional tales, with the source texts in `source/`. Each file has the title (English and Hindi), themes, mood, a `bedtime` flag, `age_min`, 4-8 English `parts`, the moral (English and Hindi), a quiz question, and an optional `note` on handling a sad or scary moment. `src/lib/library/index.ts` validates every file when it loads, and fails naming every bad file, so `npm test` catches a broken story. To add a story, add a JSON file in the same shape and an emoji for its card in `STORY_EMOJI`.

## Parent setup

The parent is the first user. On the first visit the app opens the parent's setup (light screens): the setup language, then four questions, one per screen: story language (English, Hindi or Telugu), the child's age, what matters most (Calm sleep, Values, Learning; up to two), and story length (5, 10 or 15 minutes). Each can be answered by typing, by voice or with the chips. A quick-check screen offers "Hear the narrator" and a mic test, then **Start** hands the device to the child.

Settings are stored on the device only (localStorage key `nani.parent.v1`) and sent with each token request. On the child's screen, press and hold the moon (top-left) for 3 seconds to get back to parent home.

What the settings change in the agent:

- **Language:** English for now (Deepgram in Indian English, Nani in an Indian-English voice). Hindi and Telugu (Sarvam, codemix) are paused.
- **Age:** simpler or richer words, and which stories can be offered.
- **Calm sleep:** a slower voice (speaking rate 0.85 instead of 0.95, slow expressive pace), soft and soothing lines, and no questions mid-story.
- **Learning:** a question every other part, and a quiz question at the end of each story, scored in the recap.
- **Values:** the moral said clearly at the end.
- **Length:** the time budget above.

## Quick start

```bash
cp .env.example .env     # fill in the keys below
npm install
npm run dev              # the page, http://localhost:3000
npm run agent:dev        # the Nani agent, in a second terminal
```

The first time, run `npm run agent:download` to fetch the VAD and turn-detector model files.

Nani needs `OPENAI_API_KEY` and a LiveKit project (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`; the free LiveKit Cloud tier is enough to try it, with $2.50 of speech credit a month, about 15 ten-minute stories). Without LiveKit the page shows "Nani is resting, try again", and the parent setup still works.

## Environment variables

| Variable | Used for |
|---|---|
| `SARVAM_API_KEY` | Optional: Hindi/Telugu speech (paused) and the parent's "Hear the narrator" sample |
| `OPENAI_API_KEY` | Nani's conversation (default `gpt-6-luna`) and the safety classifier (`gpt-5.4-mini`) |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | The token route (Next) and the agent worker |
| `NANI_TTS` | English voice as `model:voice` (default `inworld/inworld-tts-2:Priya`) |
| `NANI_TTS_VOICE`, `NANI_TTS_PACE` | Sarvam speaker and pace (Hindi/Telugu and the narrator sample) |
| `NANI_LLM_MODEL` | Nani's model (default `gpt-6-luna`) |
| `NANI_ALL_STORIES` | `1` offers every age-appropriate story, not only the bedtime-friendly ones |
| `NANI_ALLOWED_ORIGINS` | Extra page origins allowed to ask for a token, comma-separated (when the page is served from another host than the API) |
| `NANI_MAX_JOBS` | Sessions one agent worker runs at once (default 10) |
| `NANI_TRUSTED_PROXIES` | Proxies in front of the app that append to `x-forwarded-for` (default 1), so the per-IP limit uses the caller's real IP |

Keys stay on the servers and are never sent to the browser. `/api/status` reports which are set (never their values).

## Safety and privacy

- **Closed story world.** Nani tells only the library's stories, part by part from the tools. Her instructions forbid adding events or inventing stories, and the evals check it.
- **Disclosure gate, the same in every language.** Every final turn the child speaks is checked before Nani answers it (`onUserTurnCompleted`). First a phrase list (English, Hindi, Telugu), which is instant. If it misses, a small classifier (`gpt-5.4-mini`, about 1 s) reads the line. The classifier runs alongside Nani's reply, and her reply is held until it answers, so nothing she says reaches the child before the line is cleared (this adds about 0.2 s at the median). If either check flags the line, Nani says one gentle line in the session language and ends the session. The parent's recap then shows the words, with CHILDLINE 1098. If the classifier fails or takes over 2.5 s, the phrase check alone stands, so a network problem doesn't stop a bedtime story.
- **Who can start a session.** Every token starts a paid agent job. `/api/livekit-token` answers only this app's own page (the `Origin` must match the `Host` header, or be listed in `NANI_ALLOWED_ORIGINS`; set that when the app runs behind a proxy that changes `Host`). It allows 10 sessions per IP and 100 overall per 10 minutes, counted per server instance. Each agent worker runs at most `NANI_MAX_JOBS` sessions at once (default 10).
- **No accounts, no ads, no analytics, no audio stored.** The recap (and any flag) is kept on the device, so a reload still shows it to the parent.
- **Honest limits.**
  - The child's audio goes through LiveKit to Deepgram (speech-to-text), Nani's lines to Inworld (voice), and the transcripts to OpenAI.
  - The safety checks are a heuristic, not a clinical tool. The Telugu phrases need review by a Telugu speaker.

## Measured latency

Text-mode evals against the real model, 30+ child turns per run (`npm run eval`):

| Model | Time to Nani's first word (p50 / p90) | Behaviour evals |
|---|---|---|
| `gpt-6-luna` (default) | 0.61 s / 1.28 s | 10 / 10 |
| `gpt-6.2-sol` | 0.92 s / 1.31 s | 10 / 10 |

Measured in a live session (2026-12-08): speech-to-text is fast; most of the wait is OpenAI writing the reply, plus up to about 2 s while the turn detector decides the child has finished.

## Tests

```bash
npm test        # unit tests (Vitest): story state, tools, safety, recap, token route, page recap, parent setup
npm run eval    # behaviour evals against the real model (needs OPENAI_API_KEY; costs a few cents)
npm run build   # production build
```

The evals (`evals/nani.eval.ts`) run the real agent, with its tools and safety gate, in LiveKit's text mode. Eleven cases: greeting and name, story cards, a named story, telling straight on to the first question point, an unknown story (she says she doesn't know it, and invents nothing), a whole story told faithfully to its moral, a question mid-story after being cut off, adapting after "I don't know", staying in Hindi, speaking Telugu, a sad moment told gently, and a disclosure that stops the session. A judge model grades the free-text cases.

## Manual test checklist

These need LiveKit keys, a real browser and a microphone:

- [ ] Start a story; talk over Nani mid-sentence: she stops at once, answers you, then carries on.
- [ ] Speakers, not headphones: Nani's own voice should not cut her off (echo cancellation).
- [ ] Ask for a story by name; interrupt Nani with a question in the middle of a part.
- [ ] Tap a story card and an answer chip.
- [ ] Stay silent: one check-in, then good night and the recap.
- [ ] Reload on the recap: it is still there, with any safety flag.
- [ ] Stop the agent mid-session: the page shows "Nani is resting, try again".

## Deploy

- **Page:** Vercel (or any Next.js host, or `docker compose up` with `Dockerfile.web`). Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (and `SARVAM_API_KEY` only for the narrator sample).
- **Agent:** LiveKit Cloud runs it. Install the `lk` CLI and add the project (`lk cloud auth`, or `lk project add` with the API key), then `lk agent create --region <region> --secrets OPENAI_API_KEY=...` from the repo root the first time (it builds the root `Dockerfile` and writes `livekit.toml`), and `lk agent deploy` after that. The web app's image is `Dockerfile.web` (`docker compose up` runs both).
- **Backup project:** a second LiveKit project (`livekit.backup.toml`, added to `lk` as `nani-backup`) runs the same agent, asleep until used. If the main project's free inference credit runs out, put the backup's URL, key and secret in Vercel's `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and redeploy the page. After a code change, deploy the agent to both: `lk agent deploy` and `lk agent deploy --project nani-backup --config livekit.backup.toml`.

## Stack

Next.js 16, React, TypeScript, Tailwind; LiveKit Agents for Node 1.11 (Silero VAD, the turn detector, LiveKit Inference for Deepgram and Inworld, the OpenAI plugin; Sarvam for the paused languages); `livekit-client` and `livekit-server-sdk`; Vitest.
