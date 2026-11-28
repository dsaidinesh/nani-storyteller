# Nani

A voice-first storyteller for Indian kids aged 8 to 12. Nani is a grandmother who tells a short story in Hindi-English, and the child steers it by talking. The child answers by voice (or by tapping), uses English words they already know, and finishes with a recap of the English they spoke. Built for the Scaler x Wispr Flow hackathon (Round 2, voice-first prototype for India).

## The problem

From "Shashidhara et al., CHI '26, arXiv 2601.19304" (a study of children in India using voice bots):

- 78% of the children were anxious about speaking English.
- Bots reply at roughly a grade-12 reading level, while the children are at roughly grade 2.
- Children who spoke "predominantly English" went from 29% to 76% in 5 days of use.

Nani answers in short, simple Hinglish and never corrects the child. Speaking comes first.

## How it works

```
child's voice
  -> Sarvam Saaras v4 (codemix speech-to-text)
  -> safety check on what the child said
  -> Gemini 3.5 Flash Lite, inside a hand-written 6-step story frame
  -> safety check on what Nani is about to say
  -> Sarvam Bulbul v3 (streamed voice, speaker "ritu")
```

- The story is a fixed frame of 6 steps per theme (5 themes). Gemini only writes Nani's line for the current step and says whether the step is done. It cannot leave the frame.
- Every step has scripted lines. If a key is missing or Gemini fails, validation fails, or the answer is unsafe, Nani uses the scripted line and the story continues.
- At the end, a recap shows the child's English words and the target words they used.

## Quick start

```bash
docker compose up        # then open http://localhost:3000
```

or

```bash
npm install
npm run dev              # http://localhost:3000
```

No keys are needed. Without them the app runs on scripted lines, the browser's own voice, and taps. To turn on the live services, copy `.env.example` to `.env` and fill it in (for Docker, `docker compose` reads `.env` if it exists).

## Environment variables

| Variable | Used for | When missing |
|---|---|---|
| `SARVAM_API_KEY` | Speech-to-text (Saaras v4) and Nani's voice (Bulbul v3) | STT: Chrome's browser speech recognition, or tap choices. Voice: the browser's speech synthesis. The status pill shows "key not set". |
| `GEMINI_API_KEY` | Writes Nani's line for each story step | Nani speaks the scripted line for the step. The story still completes. |
| `NANI_TTS_VOICE` | Bulbul speaker (default `ritu`) | Default is used. |
| `NANI_TTS_PACE` | Speaking pace (default `0.85`, slower for kids) | Default is used. |

Keys stay on the server and are never logged or sent to the browser.

## Safety and privacy

- **Closed story world.** Five fixed themes and a fixed step frame. Gemini cannot take the story elsewhere. Off-topic answers are steered back, and after repeated off-topic replies Nani's line is replaced by a safe line plus the step's scripted line. The step itself moves on only when the child answers it or its turn limit is reached.
- **Two-sided checks.** The child's words are checked before the story moves on, and Nani's line is checked before it is spoken. An unsafe Gemini line is replaced by a safe line plus the scripted one.
- **Disclosure handling.** If the child says something that suggests they are being hurt or are in danger, the story stops with a gentle line and the parent view shows a flag. The parent screen shows CHILDLINE 1098.
- **No accounts, no ads, no analytics.** No audio is stored. Transcripts live in server memory only, expired after 1 hour of age and swept every 10 minutes.
- **Honest limits.**
  - The child's transcripts are sent to Google Gemini to write Nani's lines, and the child's audio is sent to Sarvam for speech-to-text and voice (when keys are set).
  - Chrome's browser speech recognition (the fallback without a Sarvam key) sends audio to Google. With a Sarvam key, audio goes to Sarvam instead.
  - The disclosure classifier is a heuristic, not a clinical tool. It will miss things and over-trigger on others. It is a safety net for a prototype, not a replacement for a trained adult.

## Measured latency (live keys, dev machine)

| Step | Time |
|---|---|
| Speech-to-text (Sarvam Saaras) | about 0.3 s |
| Nani's line (Gemini), including validation and repair | median about 2.0 s, max 2.7 s |
| Streamed voice (Sarvam Bulbul), first byte | about 0.3 to 0.5 s |

Gemini wrote the line on about 9 to 10 of 10 turns. The rest used the scripted fallback.

## Tests

```bash
npm test      # 228 tests (Vitest)
npm run build # production build
```

Fallback paths (no keys, Gemini failure, unsafe replies, disclosure) are covered by tests. The no-keys build was also run and a whole story was played through the API with no `.env`; the status reads "key not set".

## Manual test checklist

These need a real browser with a microphone, so they are not automated:

- [ ] Chrome, mic allowed: speak a name, pick a theme, finish a story, open the recap.
- [ ] Chrome, mic blocked: the app should fall back to taps and not crash.
- [ ] Firefox: taps work (no browser speech recognition there).
- [ ] Safari / iOS: the recording uploads as `audio/mp4` and transcribes (needs a Sarvam key).
- [ ] No `.env`: status pill reads "key not set" and a story plays on scripted lines.
- [ ] With keys: pill reads "live" on the first screens (engine-owned lines are reported as "fixed", not as a fallback).

## Docker

Verified without Docker on the dev machine. `docker compose up` was not run locally (8 GB RAM machine without Docker). Instead, the standalone build (`npm run build`, then `node server.js` with `.next/static`, `public` and `src/data` copied in, the same layout the Dockerfile produces) was started with no keys and a full story plus recap was played through `/api/session`, `/api/turn` and `/api/recap`. `docker-compose.yml` uses `env_file` with `required: false`, which needs Docker Compose 2.24 or newer. The image build needs network access, because `next/font` downloads Noto Sans Devanagari at build time. The container runs as the non-root `node` user. The Dockerfile copies `src/data` because the English word list is read from disk at runtime.

## Stack

Next.js 16, React, TypeScript, Tailwind. Server routes: `/api/session`, `/api/turn`, `/api/recap`, `/api/tts`, `/api/status`.
