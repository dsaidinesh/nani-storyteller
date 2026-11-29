# Parent Setup Flow: build spec (2026-11-29)

User chose: build the FULL spec below, with these binding adaptations.

## Adaptations (override the spec text where they conflict)
1. **Ages 8 to 12**, not 3 to 8. Age chips: 8, 9, 10, 11, 12. Number words: English eight..twelve; Hindi aath, nau, das, gyarah, barah (आठ नौ दस ग्यारह बारह). Outside 8-12 → "This is made for children aged 8 to 12." with Go back / Continue anyway. Age bands: 8-9, 10-12. Suggested length: 8-9 → 10 min, 10-12 → 15 min.
2. **Languages: English and Hindi only** (no Telugu anywhere: no button, no strings column, no matching). The language file still has an `en` and a `hi` column so Telugu can be added later by adding a column.
3. **Effects on the story (server side, via settings sent with `/api/session`, sealed into the session token):**
   - Main language → Nani's starting language (`en` or `hi`).
   - "Also fine" languages → language mirroring may only switch into allowed languages (main + also-fine). If only English is allowed, Nani stays English; Hinglish (`mix`) is allowed only when both are allowed.
   - Age band → one line in the Gemini prompts on how simply to speak (8-9: very simple words, short sentences; 10-12: a little richer).
   - Calm sleep → Sarvam TTS pace slower (0.75 instead of 0.85) and at most 1 conversation turn per pause; softer closing.
   - Values → stories offered/listed moral-first and Nani states the moral clearly at the end.
   - Learning and curiosity → 2 conversation turns per pause (current) and an end-of-story quiz on: after the last chunk Nani asks 2 short recall questions (from the story's `recall` pauses) before good night; answers count in the recap.
   - Story length (5/10/15 minutes) → a bedtime *session* budget. One story is about 3-5 minutes. When a story ends and the budget has time left, Nani offers another story ("Shall I tell you one more?"); when the budget is used up she says good night. Stories are not split into episodes in v1.
   - If no settings are saved (old links, tests), behaviour is exactly as today.
4. **Child night screen**: after Start, the existing story UI renders in a dark night theme (the child's screen is the dark one; parent screens stay light).
5. Everything else in the spec stands, adapted to en/hi.

---

# Parent Setup Flow: Build Specification (as given by the user)

## Goal
Build the parent's first-time setup for a voice-first bedtime storyteller for children. The parent is the first user and the gatekeeper. The flow must take about one minute, work by voice or typing, and never save anything the parent hasn't confirmed. It runs once, then the parent hands the device to the child.

## Look and feel (all parent screens)
- Light, warm background (soft cream), indigo text, and gold primary buttons with indigo labels for good contrast. The child's night screen is the dark one; the parent screens stay light and clean.
- Big tap targets: buttons at least 56 pixels tall, with generous spacing. Body text at least 18 points. Works from 360 pixels wide, portrait.
- Rounded, friendly font that supports Devanagari as well as English.
- One question per screen. Progress dots ("1 of 4") and a Back button on every question screen.
- Gentle fade between screens. No flashing, no sounds except the narrator sample.
- Never rely on colour alone. Add icons or text to every state. All controls have screen-reader labels.
- Every word shown on screen comes from one editable language file (English, Hindi), so native speakers can review it.

## How every answer works
Each question has the same four parts:
1. **An answer box** that accepts typing or dictation from any dictation app (for example Wispr Flow), with a placeholder that shows a sample answer.
2. **A built-in microphone button** that listens for one answer using the browser's speech recognition, in the language chosen on Screen 0.
3. **Answer chips** (tappable choices) always visible below, as a backup.
4. **A confirmation step.** After an answer, show "We understood: ___" with two buttons, "Yes, that's right" and "Change". Never save or move on without a Yes. "Change" returns to the box with the chips highlighted.

**Answering several things at once:** if the parent says "Hindi mostly, English also fine, he's nine", accept all of it, pre-fill the relevant screens, and still show each confirmation as the parent reaches it.

## Screen 0: Welcome and language
- Big buttons shown in their own scripts: **हिन्दी**, **English**. The parent taps one or says it. This sets the language of all parent screens.
- Line under the buttons: "Set this up once. Your child's night screen stays simple."
- Secondary link: **"Use recommended settings"**. It sets the story language to the chosen language, "also fine" to English, priority to Calm sleep, and length to 10 minutes. It still asks the child's age (the one required question), then jumps to Screen 5.

## Screen 1: Languages at home
- **Question:** "Which language should we tell stories in, and which others are also fine?"
- **Chips, two groups:** *Main story language* (pick one): Hindi, English. *Also fine* (pick any): Hindi, English.
- **Placeholder example:** "Hindi mostly, English also fine."
- **Helper text:** "Stories are told in the main language. Your child can answer in any of the others."
- **Matching rules:** accept native script, romanised spelling and mixed speech. Words like "also", "too", "bhi", "chalega" mean "also fine". The first language named, or the one marked "mostly", is the main one. If no main language is clear, ask once: "Which one is the main language?" with the chips.
- **Confirmation text:** "Stories in Hindi. Also fine: English."

## Screen 2: Child's age
- **Question:** "How old is your child?" Chips per adaptation 1. Placeholder: "She is nine."
- **What it sets:** an age band that controls the simplicity of the AI's answers and a suggested story length. One child only in version one.
- **Confirmation text:** "Age 9."

## Screen 3: What matters most
- **Question:** "What do you want most from bedtime?" Three big tiles, pick up to two:
  - **Calm sleep.** Slower, softer pacing and a gentler wind-down.
  - **Values from our stories.** Stories with a clear moral are offered first.
  - **Learning and curiosity.** The narrator asks questions back and the end-of-story quiz is on by default.
- **Placeholder example:** "Calm sleep, and a little learning."
- **Confirmation text:** "Calm sleep, Learning and curiosity."
- If the parent picks nothing, default to Calm sleep and say so.

## Screen 4: Story length
- **Question:** "How long should a story be?" Buttons: 5, 10, 15 minutes. Age-suggested default highlighted.
- **Placeholder:** "Ten minutes." **Matching:** numbers and words, or "short / medium / long" → 5 / 10 / 15 (Hindi: paanch, das, pandrah; chhota, lamba).
- **Helper text:** "Long stories are split into short episodes that fit this time." (v1 wording per adaptation 3: "Nani tells one or more stories that fit this time.")
- **Confirmation text:** "10 minutes."

## Screen 5: Quick check and confirm
1. **Summary card** with all four answers and an Edit link beside each.
2. **"Hear the narrator" button.** Plays a short sample in the main language ("Come, little one, let's have a story.") via the existing TTS path. If no voice, say so plainly and offer the other language.
3. **"Test the microphone" button.** The parent says "Story time" and sees "Heard: ___". A green tick if it matched. If not, tips: speak closer, reduce noise, or try again.
4. **Privacy note** (exact words below).
5. **One large "Start" button.** After tapping it: "Hand the device to your child." Then the dark child night screen opens.

## Privacy note (show in plain words)
- "No account. Your settings stay on this device."
- "We don't store any audio."
- "When your child asks a question, the typed-out question (not the voice) is sent to an online AI service, which answers using only the story's notes."

## After setup: parent home
- Shows the four saved settings, each with an Edit button, and a big **"Start bedtime"** button.
- A **"Delete all saved settings"** button, with a confirmation.
- From the child night screen, the parent returns here by pressing and holding a small corner control for 3 seconds. PIN lock is phase two.

## Error and edge states
- **Not understood:** "We didn't catch that. Tap one of these, or say it again." Show the chips.
- **Silence:** wait a few seconds, then show the chips. Never block the parent.
- **Microphone permission denied:** switch to tap-and-type and explain how to allow the mic later.
- **Browser can't recognise the chosen language:** tell the parent, offer the other language for speech.
- **Dictation mixes languages or spells oddly:** match against keyword lists and romanised spellings; if it fails, fall back to chips.
- **Parent leaves midway:** save progress and resume at the same screen.
- **Offline:** setup still works with typing and chips (narrator sample and mic test may need internet; say so).

## What is saved (device only, localStorage)
Main language and also-fine languages; age band and exact age; what matters most (up to two); story length in minutes; setup complete (yes/no) and last screen reached. No names, no accounts, no audio, no photos.

## Not in version one
Parent PIN lock, question log, bedtime window, more than one child, per-game controls, accounts.

## Acceptance checklist
1. A parent can finish setup in under two minutes using only voice and taps.
2. Every answer shows "We understood: ..." and nothing is saved before a Yes.
3. Answering two questions in one sentence pre-fills the later screens.
4. Typing, a dictation app and the built-in microphone all work in every answer box.
5. Mixed and romanised answers ("Hindi mostly, English bhi chalega") are understood.
6. The chips work with no voice at all.
7. Microphone denied still lets the parent finish setup.
8. "Hear the narrator" and "Test the microphone" both give clear pass or fail messages.
9. Settings survive closing and reopening, and "Delete all saved settings" removes them.
10. All text appears correctly in Hindi and English scripts.

## Shared contract
`ParentSettings` in `src/lib/types.ts` (committed on main before the build started). The client sends it as
`POST /api/session` body `{ "settings": ParentSettings }`; the server validates it (unknown/invalid → ignored,
behave as today) and seals it into the session token. Device storage key: `nani.parent.v1` (localStorage).
