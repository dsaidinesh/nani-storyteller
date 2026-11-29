# Parent Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Parents set up Nani once (language, age, priorities, length) by voice, dictation, typing or chips, and the settings shape the child's bedtime session.

**Architecture:** Client-only parent flow saved in localStorage (`nani.parent.v1`), sent as `{ settings }` with `POST /api/session`, validated server-side and sealed into the stateless session token, where the engine applies it (start language, allowed languages, age simplicity, calm pace, quiz, moral-first, session length budget).

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind 4, Astryx, vitest, Sarvam, Gemini.

**Spec:** `docs/superpowers/specs/2026-11-29-parent-setup.md` (its "Adaptations" section overrides the body).

## Global Constraints
- Ages 8-12; English and Hindi only (no Telugu); strings in one file with `en`/`hi` columns.
- Shared contract `ParentSettings` in `src/lib/types.ts` (commit dbef25e) — shape unchanged.
- No settings sent = behaviour identical to today (all existing tests stay green).
- Nothing about the child (names, audio) is stored on the server; settings live on the device only.
- Parent screens light (cream, indigo text, gold buttons); child screen dark night theme.
- Buttons ≥ 56px, body ≥ 18pt, works at 360px wide, screen-reader labels, never colour-only.

## Review Focus
1. A multi-answer sentence ("Hindi mostly, English also fine, he's nine, ten minutes") pre-fills later screens but each still needs its own Yes.
2. "das" ambiguity: age 10 vs 10 minutes resolved by context words.
3. English-only allowed languages: an English child turn in a Hindi-main session never switches to English unless allowed; mix only when both allowed.
4. Calm pace bound into the signed TTS URL (tamper → rejected).
5. Session budget: second story never repeats the first; silence twice at the offer ends with good night.

### Task 1: Parent setup screens (client)
Implemented per spec "Screens 0-5", "Parent home", "Edge states", "What is saved"; parser `src/lib/parent/parse.ts` + tests; strings `src/lib/parent/strings.ts`; `src/app/api/tts-sample/route.ts`; dark child theme; hold-corner return; `startSession` sends `{ settings }`.

### Task 2: Settings applied by the server
Implemented per spec "Adaptations" item 3 and "Shared contract": `parseSettings`, start lang, allowed-language-constrained mirroring, age-band prompt line, calm pace (signed), learning quiz (Recap `quiz`), values moral-first, session length budget with "one more story".

### Task 3: Integration
After Tasks 1 and 2 merge: RecapCard shows quiz results and all stories told; child screen respects returned settings; end-to-end playthrough with settings on live keys; README parent section (screens + behaviour); deploy.
