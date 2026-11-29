# Nani

An interactive bedtime narrator for Indian kids aged 8 to 12. Nani is a grandmother who tells a pre-written story and pauses for small questions (guess what happens next, how a character feels, what they remember, or any question of the child's own). She reacts to each answer, adapts the next part for the child, and speaks in the child's language: English, Hindi or Hinglish, switching whenever the child does. The child answers by voice (or by tapping), and a recap shows how engaged they were and the English they spoke. Built for the Scaler x Wispr Flow hackathon (Round 2, voice-first prototype for India).

## The problem

From "Shashidhara et al., CHI '26, arXiv 2601.19304" (a study of children in India using voice bots):

- 78% of the children were anxious about speaking English.
- Bots reply at roughly a grade-12 reading level, while the children are at roughly grade 2.
- Children who spoke "predominantly English" went from 29% to 76% in 5 days of use.

Nani starts in simple English, mirrors whatever language the child answers in, and never corrects the child. Speaking comes first.

## How it works

```
child's voice
  -> Sarvam Saaras v4 (codemix speech-to-text)
  -> language detection (en / hi / mix) and a safety check on what the child said
  -> Gemini 3.5 Flash Lite: a reaction + the next stored chunk retold for this child
  -> validation and a safety check on what Nani is about to say (else the stored text)
  -> Sarvam Bulbul v3 (streamed voice, speaker "ritu"; en-IN for English, hi-IN for Hindi/Hinglish)
```

- **Flow:** name (asked in English) -> pick a story (5 stories, by voice or a card) -> the story, chunk by chunk -> recap. A chunk is the run of segments up to the next pause; each of Nani's replies is a short reaction to the child plus the next chunk ending in its pause question. The last chunk ends with the moral and a soft good night.
- **Gemini's part:** it returns `{ reaction, childAskedQuestion, understood, offTopic, telling }`. The telling must keep every event of the stored chunk (it may add up to 2 sentences of a grandmother's aside, or simplify if the child is confused). It is checked before Nani speaks it: the safety classifier, the script for the language (English: Latin letters only; Hindi/Hinglish: mostly Devanagari), and the length (at most 1.6x the stored text + 200 characters, at most 1000, and not under half the stored text). A telling that forgot the pause question gets the stored question appended. Any other failure, a missing key or a timeout means Nani tells the stored text with a scripted reaction, and the story goes on.
- **Language mirroring:** `nextLang` in `src/lib/story/lang.ts` counts Hindi words (Devanagari, or romanized like "mera naam ... hai") and English words in each reply. Names, fillers ("uh", "हम्म") and English that the speech-to-text wrote in Devanagari ("आई एम") are not counted as Hindi. Nani switches only when a reply has at least 3 words in the new language. Mostly Hindi means Hindi, mostly English means English, and a real mix means Hinglish. So a short reply, a name, or a stray word from noisy audio never flips the story. Taps and silence keep the language. Each turn logs only word counts and the language change (`[nani] turn ... lang en->en`), never the child's words. Hinglish is spoken from the Hindi text. The UI itself is English only.
- **Pauses:** a wrong recall answer gets a kind "Good try" and the story goes on; nothing blocks on an answer. Silence at a pause: the first time Nani asks "Are you still with me?", the second time she goes on. Off-topic replies are gently steered back and the story moves forward. A "Tell me more" card always moves on without the mic.
- **Recap:** questions answered (n of the pauses asked, counting on-topic spoken answers and picture taps), a few of the child's own words, the English words they used, the story's 5 words they hit, the moral, how long they spoke, and a safety note with CHILDLINE 1098 if a disclosure was flagged.

## Stories

Stories are JSON files in `src/lib/stories/`, in English and Hindi (Devanagari). Five ship: `elephant-river`, `clever-crow`, `monkey-crocodile`, `lost-kite`, `sweets-thief` (Panchatantra tales retold in our own words, and originals).

To add one:

1. Copy `src/lib/stories/TEMPLATE.json` to `src/lib/stories/<id>.json` (kebab-case id).
2. Fill in `title`, `icon`, `keywords` (words a child might say to pick it, in English, romanized Hindi and Devanagari), exactly 5 `targetWords`, and a one-sentence `moral`.
3. Write `segments`: 2-4 short sentences each, grade-2 English and natural spoken Hindi. Put a `pause` on the segments where Nani should stop and ask: `kind` is `predict`, `recall`, `feeling` or `open` ("Any question for Nani, or shall I go on?"). A `recall` pause needs `expect` (keywords of a right answer, in any script). `choices` are optional tap answers. The last segment has no pause.
4. Optional: `moralRank` (1 = the strongest, clearest moral; used for the Values setting) and `quiz` (extra recall questions `{ question, expect }` for the end-of-story quiz, asked after the story's own recall pauses; 2 questions in all).
5. Import it in `src/lib/stories/index.ts` and add it to the list.

The loader validates every story when it loads (shape, scripts, pause rules, and every spoken chunk at most 900 characters in each language), so `npm test` and `npm run build` fail on a broken file. The shipped stories also follow 6-9 segments, 3-4 pauses and one `open` pause (checked in `tests/stories.test.ts`).

## Parent setup

### The screens

The parent is the first user. On the first visit the app opens the parent's setup (light cream screens), not the story:

1. **Welcome:** choose the setup language, **हिन्दी** or **English** (tap or say it). "Use recommended settings" skips to the age question only (story language = the chosen one, also fine English, Calm sleep, 10 minutes).
2. **Four questions, one per screen** ("1 of 4", with Back): story language and "also fine" languages, the child's age (8-12), what matters most (Calm sleep, Values from our stories, Learning and curiosity; up to two), and story time (5, 10 or 15 minutes; the age suggests one). Each answers by typing, any dictation app, the built-in mic button, or the chips. One sentence can answer several: "Hindi mostly, English also fine, she is nine, ten minutes" pre-fills the age and length screens too, but every screen still shows "We understood: ..." and waits for its own "Yes, that's right" (or "Change"). Nothing is saved before a Yes.
3. **Quick check:** a summary with an Edit link per answer, "Hear the narrator" (a short sample in the main language), "Test the microphone", the privacy note, and **Start**. Start shows "Hand the device to your child" and opens the child's dark night screen.

**Stored on the device only** (localStorage key `nani.parent.v1`): main and also-fine languages, the exact age and its band, the priorities, the story length, whether setup is complete and the last screen reached (so a parent who leaves midway resumes there). No names, accounts, audio or photos. The server never stores settings: they travel with each new session and live in its sealed token.

**Getting back:** on the child's night screen, press and hold the moon in the top-left corner for 3 seconds. That stops Nani and opens **parent home**: the four saved settings with Edit buttons, a "हिन्दी में देखें / View in English" toggle, **Start bedtime**, and **Delete all saved settings** (with a confirmation), which wipes the device storage and returns to the Welcome screen. Later visits open parent home directly.

**On the night screen:** the story starts in the main language (captions, Sarvam voice, and the browser voice fallback in hi-IN for Hindi). With Learning on, the end-of-story quiz shows a "Tell me the answer" card for children without a mic (it skips the question, and Nani says the answer). When there is time left, "Shall I tell you one more story?" shows "One more story" and "Good night" cards; "One more story" opens the story list without the stories already told. The recap after the last good night adds the quiz score ("Quiz: 3 of 4 right") and, when several stories were told, lists them in order. "Start a new story" begins a new session with the same settings.

### What the settings change

The client sends the parent's settings once, as `POST /api/session` with body `{ "settings": ParentSettings }` (`src/lib/types.ts`). The server validates them strictly (`parseSettings` in `src/lib/story/settings.ts`; invalid or missing settings are ignored) and seals them into the session token. Without settings, everything behaves exactly as described above. With them:

- **Main language:** Nani starts in it (English or Hindi), name question included.
- **Also fine:** mirroring only switches into allowed languages (main plus also fine). Hinglish only when both English and Hindi are allowed; otherwise a Hinglish reply goes to the language it leans to, if allowed, or Nani stays.
- **Age band:** one line in every Gemini prompt: 8-9 very simple words and short sentences; 10-12 a little richer vocabulary, still short. For ages 8-12 the band follows the age; the given band is kept only outside that range.
- **Calm sleep:** Sarvam pace 0.75 (signed into the TTS URL like the language, so it can't be changed), at most 1 conversation turn per pause, a softer good night.
- **Learning and curiosity:** 2 conversation turns per pause and an end-of-story quiz: 2 short recall questions (the story's recall pause, then its `quiz` question), each answer matched by `expect`, a warm one-sentence reaction (Gemini, validated; scripted otherwise), then good night. The recap gets `quiz: { asked, correct }`.
- **Values:** stories are listed by `moralRank`, and the end states the moral clearly (when a Gemini retelling does not contain the moral's words, ignoring case and punctuation, Nani adds the stored moral sentence; the last good night repeats it when Nani talked on).
- **Story length (5/10/15 min):** a bedtime budget. Elapsed time is estimated from Nani's lines (about 14 characters a second in English, 11 in Hindi, slower at the calm pace) plus 12 seconds per child turn. When a story ends with more than 2 minutes of the budget left, Nani asks "Shall I tell you one more story?": yes goes back to the story list without the stories already told, a story's name starts it, no or silence twice ends with good night ("I'm not sleepy" / "abhi neend nahi aayi" count as yes). The recap then lists every story (`storyTitles`; `storyTitle` joins them with "and", `moral` is the last story's).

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
| `GEMINI_API_KEY` | Reacts to the child and retells each chunk for them, in their language | Nani tells the stored text with a scripted reaction. The story still completes. |
| `NANI_TTS_VOICE` | Bulbul speaker (default `ritu`) | Default is used. |
| `NANI_TTS_PACE` | Speaking pace (default `0.85`, slower for kids) | Default is used. |
| `NANI_SESSION_SECRET` | Key (any string, hashed to 256 bits) that encrypts the session token and signs Nani's voice URLs. Set a long random value on every real deployment, the same on all instances. | A key is derived from the API keys. That is stable across instances, but only good enough for a demo: with no keys at all it is a public constant. |

Keys stay on the server and are never logged or sent to the browser.

## Safety and privacy

- **Closed story world.** Five pre-written stories. Gemini only retells the next stored chunk and reacts to the child; a telling that is off-script, too long, too short or in the wrong language is dropped for the stored text. Off-topic answers are steered back and the story always moves forward.
- **Two-sided checks.** The child's words are checked before the story moves on, and every Gemini line is checked before it is spoken. An unsafe Gemini line is never spoken: Nani tells the stored text instead.
- **Disclosure handling.** If the child says something that suggests they are being hurt or are in danger, the story stops with a gentle line (in the child's language) and the parent view shows a flag. The parent screen shows CHILDLINE 1098.
- **No accounts, no ads, no analytics.** No audio is stored. Nothing about the session is kept on the server: the story state, including transcripts, is held in an encrypted token (AES-256-GCM) on the child's device, which the browser can't read or change, and it expires 1 hour after the story started.
- **Honest limits.**
  - The child's transcripts are sent to Google Gemini to write Nani's lines, and the child's audio is sent to Sarvam for speech-to-text and voice (when keys are set).
  - Chrome's browser speech recognition (the fallback without a Sarvam key) sends audio to Google. With a Sarvam key, audio goes to Sarvam instead.
  - The disclosure classifier is a heuristic, not a clinical tool. It will miss things and over-trigger on others. It is a safety net for a prototype, not a replacement for a trained adult.

## Measured latency (live keys, dev machine)

| Step | Time |
|---|---|
| Speech-to-text (Sarvam Saaras) | about 0.3 s |
| Nani's reply (Gemini reaction + retold chunk), including validation, per `/api/turn` | median about 1.0 s, p90 about 1.4 s |
| Streamed voice (Sarvam Bulbul), first byte | about 0.3 to 0.5 s |

In two runs of all 5 stories through the API (English, then Hindi, then Hinglish answers; 50 story turns), Gemini's telling was used on 38 turns (76%). All 12 fallbacks were HTTP 429 rate limits on the free tier; no reply that came back failed validation. Bulbul v3 accepts up to 2,500 characters per request; Nani's longest reply is about 1,300, and longer text is cut at a sentence end. Voice URLs carry the line deflated (a 400-character Hindi chunk is a URL of under 600 characters).

## Hands-free mode

After the one "Start story" tap and the mic permission prompt, the child never taps to talk. Nani speaks, the mic opens by itself, the child talks, the turn ends on silence and is sent, Nani replies, and the loop runs until the recap.

- **Voice activity detection in the browser:** Silero VAD v5 via `@ricky0123/vad-web` (onnxruntime-web, wasm, one thread). A turn ends after about 700 ms of silence. Speech shorter than 250 ms (coughs, taps) is ignored, and 300 ms before speech start is kept. The clip is encoded as 16 kHz 16-bit WAV in the browser and posted to `/api/turn` like any recorded turn.
- **Local assets, no CDN:** `scripts/copy-vad-assets.mjs` copies the worklet, the model and the ort wasm (about 16 MB) into `public/vad/`. It runs on `postinstall` and `prebuild`; in Docker, `prebuild` in the build stage is the copy that ships. The files are gitignored.
- **Turn-taking:** the mic hears nothing while Nani speaks or thinks. It opens 250 ms after her audio ends, so her tail isn't captured (echo cancellation, noise suppression and auto gain are on). The big button becomes **Pause / Go on**. Picture cards stay tappable while the mic listens, and a tap answers the turn.
- **Silence:** after 12 s with no speech, a silence turn is sent. At a story pause Nani checks in the first time and goes on with the story the second time, so a child who falls asleep hears the story to the end. On the name step nothing is sent: the "😊 Friend" card and the tap hint appear instead.
- **Fallbacks:** if `/api/status` says STT has no key, or a turn comes back with `sources.stt: "unavailable"`, the app moves to browser speech recognition (still hands-free, in Chrome) or to picture taps. If the VAD fails to load, the app uses the one-tap recorder. If the mic is denied, it uses taps. The mic is turned off at the recap, the lost screen, on restart and on unmount.
- **Barge-in (off by default):** with `NEXT_PUBLIC_NANI_BARGE_IN=1`, the mic also listens while Nani speaks, and the child's speech cuts her off. It is off because her own voice from a speaker can trigger it.
- **Measured:** about 675 ms from the last speech frame to the `/api/turn` request (Chromium with a fake mic file, dev mock). The dev console logs `[nani] end of speech -> request: N ms` on every turn.

Manual check: Chrome with a mic, a Sarvam key, and the volume up. Start a story, say a name without touching anything, and check that Nani answers. Then stay silent on a story question: after about 12 s she asks if you are still there, and after another 12 s she goes on. Press Pause, check that the mic stops listening, then press Go on. At the recap, the browser's mic indicator should go off. Without a mic, `/?mock=1&mic=real` in `next dev`, with Chromium started with `--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<speech.wav>`, runs the loop on a recorded voice; `&stt=fail` simulates a failing STT.

## Tests

```bash
npm test      # 503 tests (Vitest)
npm run build # production build
```

Covered by tests: a whole story end to end on the scripted path with no keys (every story), the Gemini path with a mocked fetch (valid, invalid, too long, too short, wrong script, unsafe, safety block), language switching en -> hi -> mix mid-story, silence twice, recall matching, disclosure, story validation, and token tampering. All 5 stories were also played through `/api/session`, `/api/turn` and `/api/recap` on `next dev` with no `.env` (status "key not set") and with live keys.

## Manual test checklist

These need a real browser with a microphone, so they are not automated:

- [ ] Chrome, mic allowed: speak a name, pick a story, answer in English, then Hindi, finish the story, open the recap.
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
