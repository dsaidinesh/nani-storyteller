# Nani v2: bedtime narrator (pivot spec, 2026-11-28)

User direction (verbatim intent): the child no longer co-creates the story. Stories are pre-written in JSON
(with a template). Nani is an interactive bedtime **narrator**: she tells the story, pauses for small
questions (check-ins, predictions, feelings) so we know the child is engaged, lets the child ask their own
questions, and, like a real grandmother, adapts and extends the telling based on how the child understands
and reacts. Conversation starts in English; Nani mirrors the child's language per turn (English / Hindi /
Hinglish mix). UI text is English only. Nani's avatar becomes a living animated character.

## Decisions (user-confirmed)
- Pauses: check-in questions + child's free questions; Gemini may adapt/extend the next part of the story
  (simplify if the child is confused, weave in the child's answer, add a small grandma aside), but the plot
  events of each segment must still happen. Never correct the child harshly; never block on a wrong answer.
- Language: mirror per turn. Start `en`. Each non-silent child turn sets `session.lang` from detection.
- UI text: English only (no toggle). Only Nani's spoken/captioned lines change language.
- Recap: engagement + English: questions answered (n of total), a few of the child's own words, English
  words used, target words hit, moral (en), spoken seconds, disclosure flag + CHILDLINE 1098 if triggered.

## Story JSON (`src/lib/stories/<id>.json`, plus `src/lib/stories/TEMPLATE.json` documented in README)
```jsonc
{
  "id": "thirsty-crow",
  "title": { "en": "The Clever Crow", "hi": "चतुर कौआ" },
  "icon": "🐦‍⬛",
  "keywords": ["crow", "kauwa", "कौआ"],          // for voice-picking the story
  "targetWords": ["thirsty", "pot", "stone", "clever", "water"], // exactly 5
  "moral": { "en": "...", "hi": "..." },
  "segments": [
    {
      "id": "s1",
      "text": { "en": "Once upon a time...", "hi": "बहुत समय पहले..." }, // 2-4 short sentences
      "pause": {                                   // optional; a pause ends a spoken chunk
        "kind": "predict" | "recall" | "feeling" | "open",
        "question": { "en": "What do you think the crow did?", "hi": "..." },
        "expect": ["stone", "pathar", "पत्थर"],      // recall only: keywords of a right answer
        "choices": [ { "id": "a", "icon": "🪨", "label": { "en": "Drop stones", "hi": "पत्थर डाले" } } ] // optional tap fallback
      }
    }
  ]
}
```
- One spoken chunk = consecutive segments up to and including the next segment that has a pause (or the
  last segment). The last segment has no pause; the final chunk ends with the moral and a soft good-night.
- 5 stories, keep ids: `elephant-river`, `clever-crow`, `monkey-crocodile`, `lost-kite`, `sweets-thief`.
  Panchatantra folk tales retold in our own words + originals. 6-9 segments, 3-4 pauses each, one `open`
  pause ("Any question for Nani, or shall I go on?"). Grade-2 English (short words, short sentences).
  Hindi in Devanagari, natural spoken Hindi a grandmother would use. Each chunk ≤ 900 characters.

## Flow
`name` → `pickStory` → `story` → `done` | `disclosure-ended`.
- name (en): "Hello, my little one! I am your Nani. What is your name?" Name extraction must handle
  English ("my name is Aarav", "I am Aarav", "I'm Aarav", "Aarav") plus existing Hindi patterns.
- pickStory: Nani greets by name and lists stories in the current lang; cards show English titles.
  Voice-pick by keywords or tap.
- story: each reply = [reaction to child] + next chunk + its pause question.
  - Live (Gemini): JSON `{ reaction, childAskedQuestion, understood, offTopic, telling }`. `reaction`
    1-2 sentences (praise / answer the child's question in-story / gently give the answer on a missed recall).
    `telling` = the next chunk retold for this child in `session.lang` (may add ≤ 2 sentences of aside,
    must keep every plot event, ends with the pause question). Validate: safety check, script check for
    lang (en: Latin only; hi/mix: mostly Devanagari with English allowed in Latin), length ≤ 1.6× stored
    text + 200 chars and ≤ 1000 chars total. Any failure → scripted.
  - Scripted fallback: generic warm reaction in lang (recall: matched `expect` → praise, else "Good try! ..."
    + nothing harsh), then stored `text[lang === "en" ? "en" : "hi"]` + pause question.
  - Silence turn at a pause: first time re-ask the question kindly ("Are you still with me, {name}?");
    second time continue the story anyway (not counted as answered).
  - Off-topic: gentle steer back, continue. Repeated off-topic is fine: the story always moves forward.
  - Engagement: a pause counts as answered when the child replied with on-topic, non-silent speech.
- Safety: keep `classifyChild` and DISCLOSURE flow (line in lang), check every Gemini line before speaking.

## Conversation turns (2026-11-29, supersedes the reaction/telling rules above where they differ)
User feedback: every reply was generic praise + a throwaway one-liner + a 350-470 char chunk; Nani never conversed.
- At a pause Gemini classifies the turn: `intent: "answer" | "question" | "chat" | "continue"`. One schema, only
  `intent` required: `{intent, talk}` when talking, `{intent, reaction, understood, telling}` when telling.
- question / chat with `talksAtPause < 2`: Nani does not narrate. `talk` = 2-3 short sentences (≤ 320 chars), a
  true, simple answer (or a warm reply linked to the story), ending in ONE question back or "Shall I go on with the
  story?". Story position unchanged, pause and choices stay open. Taps never talk. Unsure facts → "Nani is not sure,
  what do you think?"; scary / violent / medical / adult topics → gently back to the story.
- Otherwise (answer, continue, 2 talks used, second silence): reaction = ONE short specific sentence (no praise of the
  question, name / pet name only now and then) + telling with at most ONE aside; cap 1.25× stored + 80 (≤ 1000).
- `talk` gets the Nani-line safety + script checks; a bad talk line → scripted talk line, no second-model retry.
- Scripted (no key / Gemini down): a question-looking turn (`?` or why/what/how/who/where/kyun/kya/kaise/क्यों/क्या/कैसे
  as whole words) gets one fixed talk line per pause, then the story goes on; "go on" gets a plain bridge line.
- Session: optional `talksAtPause` (reset when the story moves) and `childQuestions` (recap: "Questions {name} asked
  Nani"). Optional, so token version stays 2 and older tokens still open.

## Language mirroring
`detectLang(text): "en" | "hi" | "mix" | null` (null for empty/too short → keep previous):
Devanagari share, plus for Latin text a romanized-Hindi lexicon (hai, nahi, kya, mera, naam, mujhe, kaun,
accha, haan, aur, ...) vs English words. Devanagari + any Latin English word → mix; Latin with ≥ 2
romanized-Hindi words or ≥ 40% of tokens → mix or hi. `TurnResult.lang` tells the client.
TTS: `en` → Sarvam `language_code: "en-IN"`; `hi`/`mix` → `"hi-IN"`. The TTS URL signature binds lang.
Browser speechSynthesis fallback uses `en-IN`/`hi-IN` voice accordingly. Browser speech recognition uses
`en-IN` while lang is en, `hi-IN` otherwise.

## Avatar
`src/components/NaniAvatar.tsx`: `export function NaniAvatar({ size, mood }: { size: number; mood: NaniMood })`,
`export type NaniMood = "idle" | "speaking" | "listening" | "thinking" | "happy"`. Inline SVG based on
`public/nani.svg` (same character), always alive: blink loop (irregular, incl. occasional double blink),
breathing, slow head turn/tilt; speaking → mouth moves; listening → leans/tilts, eyebrows up, eyes on child;
thinking → eyes glance up-side, small dots; happy → eyes widen (exclaim) then smile-crinkle. CSS keyframes
only, transforms on groups, `prefers-reduced-motion` keeps only a slow blink. No new dependencies.
