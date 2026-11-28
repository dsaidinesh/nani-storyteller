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
| `NANI_SESSION_SECRET` | Key (any string, hashed to 256 bits) that encrypts the session token and signs Nani's voice URLs. Set a long random value on every real deployment, the same on all instances. | A key is derived from the API keys. That is stable across instances, but only good enough for a demo: with no keys at all it is a public constant. |

Keys stay on the server and are never logged or sent to the browser.

## Safety and privacy

- **Closed story world.** Five fixed themes and a fixed step frame. Gemini cannot take the story elsewhere. Off-topic answers are steered back, and after repeated off-topic replies Nani's line is replaced by a safe line plus the step's scripted line. The step itself moves on only when the child answers it or its turn limit is reached.
- **Two-sided checks.** The child's words are checked before the story moves on, and Nani's line is checked before it is spoken. An unsafe Gemini line is replaced by a safe line plus the scripted one.
- **Disclosure handling.** If the child says something that suggests they are being hurt or are in danger, the story stops with a gentle line and the parent view shows a flag. The parent screen shows CHILDLINE 1098.
- **No accounts, no ads, no analytics.** No audio is stored. Nothing about the session is kept on the server: the story state, including transcripts, is held in an encrypted token (AES-256-GCM) on the child's device, which the browser can't read or change, and it expires 1 hour after the story started.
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

## Hands-free mode

After the one "कहानी शुरू करो" tap and the mic permission prompt, the child never taps to talk. Nani speaks, the mic opens by itself, the child talks, the turn ends on silence and is sent, Nani replies, and the loop runs until the recap.

- **Voice activity detection in the browser:** Silero VAD v5 via `@ricky0123/vad-web` (onnxruntime-web, wasm, one thread). A turn ends after about 700 ms of silence. Speech shorter than 250 ms (coughs, taps) is ignored, and 300 ms before speech start is kept. The clip is encoded as 16 kHz 16-bit WAV in the browser and posted to `/api/turn` like any recorded turn.
- **Local assets, no CDN:** `scripts/copy-vad-assets.mjs` copies the worklet, the model and the ort wasm (about 16 MB) into `public/vad/`. It runs on `postinstall` and `prebuild`; in Docker, `prebuild` in the build stage is the copy that ships. The files are gitignored.
- **Turn-taking:** the mic hears nothing while Nani speaks or thinks. It opens 250 ms after her audio ends, so her tail isn't captured (echo cancellation, noise suppression and auto gain are on). The big button becomes **रुको / चलो** (pause and resume). Picture cards stay tappable while the mic listens, and a tap answers the turn.
- **Silence:** after 12 s with no speech, one silence turn is sent so Nani re-asks with two choices; after that the mic just keeps listening. On the name step nothing is sent: the "😊 दोस्त" card and the tap hint appear instead.
- **Fallbacks:** if `/api/status` says STT has no key, or a turn comes back with `sources.stt: "unavailable"`, the app moves to browser speech recognition (still hands-free, in Chrome) or to picture taps. If the VAD fails to load, the app uses the one-tap recorder. If the mic is denied, it uses taps. The mic is turned off at the recap, the lost screen, on restart and on unmount.
- **Barge-in (off by default):** with `NEXT_PUBLIC_NANI_BARGE_IN=1`, the mic also listens while Nani speaks, and the child's speech cuts her off. It is off because her own voice from a speaker can trigger it.
- **Measured:** about 675 ms from the last speech frame to the `/api/turn` request (Chromium with a fake mic file, dev mock). The dev console logs `[nani] end of speech -> request: N ms` on every turn.

Manual check: Chrome with a mic, a Sarvam key, and the volume up. Start a story, say a name without touching anything, and check that Nani answers. Then stay silent on a story question: after about 12 s she re-asks, once. Press रुको, check that the mic stops listening, then press चलो. At the recap, the browser's mic indicator should go off. Without a mic, `/?mock=1&mic=real` in `next dev`, with Chromium started with `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<speech.wav>`, runs the loop on a recorded voice; `&stt=fail` simulates a failing STT.

## Tests

```bash
npm test      # 253 tests (Vitest)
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

Verified with `docker compose up --build` (Docker Compose v5.8 on Podman 6.2, Windows/WSL2) from a clean clone with **no `.env`**: the image builds, the app serves on port 3000, `/api/status` reports "key not set" for every service, the hands-free assets under `/vad/` are served, and a full story plus recap plays through `/api/session`, `/api/turn` and `/api/recap` on the fallbacks. `docker-compose.yml` uses `env_file` with `required: false`, which needs Docker Compose 2.24 or newer. The image build needs network access, because `next/font` downloads Noto Sans Devanagari at build time. The container runs as the non-root `node` user.

## Deploy on Vercel

The server is stateless, so it runs on Vercel's serverless functions as is: each reply carries the whole session as an encrypted token, which the browser sends back with the next turn, and voice URLs carry their own signature. Any instance can serve any request.

1. Import the repo in Vercel (framework preset: Next.js; the defaults `npm install` and `next build` work, and `prebuild` copies the hands-free VAD files into `public/vad/`).
2. Set the environment variables: `NANI_SESSION_SECRET` (a long random string, required for a real deployment), plus `SARVAM_API_KEY` and `GEMINI_API_KEY` if you want the live services.
3. Deploy. `/api/turn` and `/api/tts` set `maxDuration` (30 s and 60 s) for slow STT, Gemini and voice streaming. Uploads are capped at 4 MB, under Vercel's 4.5 MB request limit; a child's turn is about 1 MB at most.

`output: "standalone"` in `next.config.ts` is for the Docker image; Vercel ignores it.

## Stack

Next.js 16, React, TypeScript, Tailwind. Server routes: `/api/session`, `/api/turn`, `/api/recap`, `/api/tts`, `/api/status`.
