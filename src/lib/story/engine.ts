/**
 * Story engine: one child turn in, one Nani line out.
 *
 * Order per turn: STT -> classifyChild -> reply (Gemini or scripted) ->
 * advance -> record history -> ttsUrl. The name and pickTheme phases are
 * engine-owned with fixed lines; only story steps ever reach Gemini.
 */
import type { Choice, Recap, Session, Step, Theme, TurnResult } from "@/lib/types";
import { createSession, advance, openSession, sealSession } from "@/lib/story/session";
import { getTheme, listThemes, matchTheme } from "@/lib/themes";
import { extractName, fillSlots, matchChoice } from "@/lib/story/text";
import { classifyChild, DISCLOSURE_LINE, SAFE_NANI_LINE } from "@/lib/story/safety";
import { buildNaniPrompt } from "@/lib/story/prompt";
import { englishWordsUsed } from "@/lib/story/english";
import { ttsPath } from "@/lib/story/voiced";
import { naniReply } from "@/lib/services/gemini";
import { transcribe } from "@/lib/services/sarvam";

export const NAME_QUESTION = "नमस्ते बेटा! मैं तुम्हारी नानी हूँ। तुम्हारा नाम क्या है?";
export const NAME_REASK = "बेटा, अपना नाम ज़ोर से बताओ ना?";
export const THEME_PROMPT = "वाह {childName}! आज कौन सी कहानी सुनोगे? हाथी, कौआ, बंदर, पतंग या मिठाई?";
export const THEME_REASK = "कौन सी कहानी? हाथी वाली या बंदर वाली?";
/** Closing line when the story ends on the scripted path (Gemini writes its own final line). */
export const END_LINE = "वाह {childName}! हमारी कहानी पूरी हुई। तुमने बहुत अच्छी कहानी बनाई, शाबाश!";

export type TurnInput = {
  text?: string;
  choiceId?: string;
  audio?: Blob;
  mimeType?: string;
  durationMs?: number;
};

type Sources = TurnResult["sources"];

/** Longest child text the engine accepts from any input path. */
export const MAX_TEXT_CHARS = 1000;

function themeList(): NonNullable<TurnResult["themes"]> {
  return listThemes().map((t) => ({ id: t.id, icon: t.icon, title: t.title.hi }));
}

function slotsOf(s: Session): Record<string, string | undefined> {
  return { ...s.slots, childName: s.childName };
}

/** Scripted line said at the current position of the session (start of a step, or the end). */
function scriptedLine(s: Session, theme: Theme): string {
  if (s.phase === "done") return fillSlots(END_LINE, slotsOf(s));
  const step = theme.steps[s.stepIndex];
  return fillSlots(step.scripted[s.turnInStep % step.scripted.length], slotsOf(s));
}

function ttsUrl(line: string): string | null {
  return process.env.SARVAM_API_KEY ? ttsPath(line) : null;
}

/** The reply for session `s`, which is sealed into the returned token (nothing is kept server-side). */
function result(s: Session, transcript: string, naniLine: string, sources: Sources): TurnResult {
  const theme = s.themeId ? getTheme(s.themeId) : undefined;
  const step = s.phase === "story" && theme ? theme.steps[s.stepIndex] : undefined;
  return {
    sessionId: s.id,
    sessionToken: sealSession(s),
    transcript,
    naniLine,
    ttsUrl: ttsUrl(naniLine),
    phase: s.phase,
    ...(step ? { stepId: step.id } : {}),
    choices: step ? step.choices : [],
    ...(s.phase === "pickTheme" ? { themes: themeList() } : {}),
    sources,
  };
}

/** Copy arrays so `advance`'s shallow spread never shares them with older snapshots. */
function withNani(s: Session, line: string): Session {
  return { ...s, history: [...s.history, { who: "nani", text: line }] };
}

export function startSession(): TurnResult {
  const s = withNani(createSession(), NAME_QUESTION);
  return result(s, "", NAME_QUESTION, { stt: "none", llm: "fixed" });
}

/** A Gemini `choice` counts only if it names one of the step's real choices. */
function validChoice(step: Step, raw: string | undefined): Choice | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  return (
    step.choices.find((c) => c.label.toLowerCase() === v || c.id.toLowerCase() === v) ??
    matchChoice(raw, step.choices)
  );
}

/** Short free-text phrase (story name), Devanagari/Latin letters only. */
function shortPhrase(text: string, max: number): string | undefined {
  const t = text.replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max).trim() : undefined;
}

async function readInput(
  input: TurnInput,
): Promise<{ transcript: string; tapped?: string; stt: string }> {
  if (input.choiceId) return { transcript: "", tapped: input.choiceId, stt: "tap" };
  if (input.audio) {
    const t = await transcribe(input.audio, input.mimeType ?? input.audio.type);
    return { transcript: (t ?? "").slice(0, MAX_TEXT_CHARS).trim(), stt: t === null ? "unavailable" : "sarvam" };
  }
  return { transcript: (input.text ?? "").slice(0, MAX_TEXT_CHARS).trim(), stt: "client" };
}

/** Runs one turn on the session sealed in `token`; the result carries the new token. */
export async function runTurn(token: string, input: TurnInput): Promise<TurnResult | "not_found"> {
  const found = openSession(token);
  if (!found) return "not_found";
  let s: Session = { ...found, history: [...found.history], childTranscripts: [...found.childTranscripts] };

  const { transcript, tapped, stt } = await readInput(input);
  // "fixed": engine-owned lines (name, theme, disclosure) never involve the LLM, so they are not a fallback.
  const sources: Sources = { stt, llm: "fixed" };

  // Safety first, in every phase.
  if (transcript && classifyChild(transcript) === "disclosure") {
    s = withNani(
      { ...s, phase: "disclosure-ended", flags: [...s.flags, { kind: "disclosure", words: transcript }] },
      DISCLOSURE_LINE,
    );
    return result(s, transcript, DISCLOSURE_LINE, sources);
  }

  // Finished sessions stay finished.
  if (s.phase === "done" || s.phase === "disclosure-ended") {
    const last = [...s.history].reverse().find((h) => h.who === "nani")?.text ?? DISCLOSURE_LINE;
    return result(s, transcript, last, sources);
  }

  // STT down (no key / failure): not a miss and no progress. Repeat the current prompt so the client can fall back.
  if (stt === "unavailable") {
    const theme = s.themeId ? getTheme(s.themeId) : undefined;
    const step = s.phase === "story" && theme ? theme.steps[s.stepIndex] : undefined;
    const line =
      s.phase === "name"
        ? NAME_REASK
        : s.phase === "pickTheme"
          ? THEME_REASK
          : step
            ? fillSlots(step.reask, slotsOf(s))
            : fillSlots(END_LINE, slotsOf(s));
    return finish(s, "", line, sources);
  }

  if (transcript) {
    s.history.push({ who: "child", text: transcript });
    s.childTranscripts.push(transcript);
    if (stt === "sarvam" || stt === "client") s.spokenMs += Math.max(0, input.durationMs ?? 0);
  }

  if (s.phase === "name") return nameTurn(s, transcript, sources);
  if (s.phase === "pickTheme") return themeTurn(s, transcript, tapped, sources);
  return storyTurn(s, transcript, tapped, sources);
}

function finish(s: Session, transcript: string, line: string, sources: Sources): TurnResult {
  const out = withNani(s, line);
  return result(out, transcript, line, sources);
}

function nameTurn(s: Session, transcript: string, sources: Sources): TurnResult {
  const name = extractName(transcript);
  if (!name) return finish(s, transcript, NAME_REASK, sources);
  const next: Session = { ...s, childName: name, phase: "pickTheme" };
  return finish(next, transcript, fillSlots(THEME_PROMPT, { childName: name }), sources);
}

function themeTurn(s: Session, transcript: string, tapped: string | undefined, sources: Sources): TurnResult {
  const theme = (tapped ? getTheme(tapped) : undefined) ?? (transcript ? matchTheme(transcript) : undefined);
  if (!theme) return finish(s, transcript, THEME_REASK, sources);
  const next: Session = { ...s, phase: "story", themeId: theme.id, stepIndex: 0, turnInStep: 0, misses: 0 };
  // The opening line is fixed by design (Gemini is not asked), so the pill stays "live".
  return finish(next, transcript, scriptedLine(next, theme), sources);
}

/** Records slots for the step the child just answered. */
function captureSlots(
  s: Session,
  step: Step,
  childText: string,
  picked: Choice | undefined,
): Record<string, string> {
  const slots = { ...s.slots };
  if (picked) slots[step.id] = picked.label;
  if (step.id === "opening" && !slots.heroName) {
    const name = picked?.label ?? extractName(childText) ?? undefined;
    if (name) slots.heroName = name.slice(0, 20);
  }
  if (step.id === "friend" && picked) slots.choice = picked.label;
  if (step.id === "ending" && !slots.ending) {
    const title = picked?.label ?? shortPhrase(childText, 40);
    if (title) slots.ending = title;
  }
  return slots;
}

/** Slots the scripted lines rely on must exist once their step is left. */
function guaranteeSlots(s: Session, left: Step): Session {
  const slots = { ...s.slots };
  if (left.id === "opening" && !slots.heroName) slots.heroName = slots.opening ?? left.choices[0].label;
  if (left.id === "friend" && !slots.choice) slots.choice = slots.friend ?? left.choices[0].label;
  return { ...s, slots };
}

async function storyTurn(
  s: Session,
  transcript: string,
  tapped: string | undefined,
  sources: Sources,
): Promise<TurnResult> {
  const theme = s.themeId ? getTheme(s.themeId) : undefined;
  const step = theme?.steps[s.stepIndex];
  sources.llm = "scripted"; // story lines come from Gemini or fall back to the script
  if (!theme || !step) {
    sources.llm = "fixed";
    // Should not happen; close the story rather than crash.
    return finish({ ...s, phase: "done" }, transcript, fillSlots(END_LINE, slotsOf(s)), sources);
  }

  const tappedChoice = tapped ? step.choices.find((c) => c.id === tapped) : undefined;
  const childText = tappedChoice ? tappedChoice.label : transcript;
  if (tapped && !tappedChoice) {
    // Stale/unknown tap (e.g. a button from an earlier step): re-ask, no miss counted.
    sources.llm = "fixed";
    return finish(s, transcript, fillSlots(step.reask, slotsOf(s)), sources);
  }
  if (tappedChoice) s.history.push({ who: "child", text: tappedChoice.label });

  // Silence / nothing usable: gentle re-ask, no LLM.
  if (!childText) {
    const reask = fillSlots(step.reask, slotsOf(s));
    let next = advance({ ...s, offTopicStreak: 0 }, theme, { stepDone: false, heard: false });
    if (next.stepIndex !== s.stepIndex || next.phase !== s.phase) {
      next = guaranteeSlots(next, step);
      return finish(next, transcript, scriptedLine(next, theme), sources);
    }
    sources.llm = "fixed";
    return finish(next, transcript, reask, sources);
  }

  const final = s.stepIndex === theme.steps.length - 1;
  const reply = await naniReply(buildNaniPrompt(s, theme, childText), final);

  let picked = tappedChoice ?? matchChoice(childText, step.choices);
  if (!picked && reply) picked = validChoice(step, reply.choice);

  const offTopic = !!reply?.offTopic && !picked;
  const withSlots: Session = { ...s, slots: offTopic ? s.slots : captureSlots(s, step, childText, picked) };
  // Safety net: a reply under 2 words is not a clear answer, so Gemini's stepDone is ignored,
  // unless a choice was matched/tapped or the opening step just captured the hero's name.
  const childWords = childText.split(/\s+/).filter((w) => /[\p{L}\p{M}]/u.test(w)).length;
  const namedHero = step.id === "opening" && !s.slots.heroName && !!withSlots.slots.heroName;
  const geminiDone = !!reply?.stepDone && (childWords >= 2 || !!picked || namedHero);
  // On the final step Gemini's line is the closing line, so the story always ends there.
  const stepDone = reply ? geminiDone || final : s.turnInStep + 1 >= step.scripted.length;
  const streak = reply?.offTopic ? (s.offTopicStreak ?? 0) + 1 : 0;
  const unsafe = !!reply && (classifyChild(reply.naniLine) === "disclosure" || streak >= 2);
  withSlots.offTopicStreak = unsafe ? 0 : streak;

  let next = advance(withSlots, theme, { stepDone, heard: true });
  if (next.stepIndex !== s.stepIndex || next.phase !== "story") next = guaranteeSlots(next, step);

  if (!reply) return finish(next, transcript, scriptedLine(next, theme), sources);

  sources.llm = reply.source;
  let line = reply.naniLine;
  if (unsafe) {
    line = next.phase === "done" ? scriptedLine(next, theme) : `${SAFE_NANI_LINE} ${scriptedLine(next, theme)}`;
    sources.llm = "scripted";
  }
  return finish(next, transcript, line, sources);
}

export function getRecap(token: string): Recap | "not_found" {
  const s = openSession(token);
  if (!s) return "not_found";
  const theme = s.themeId ? getTheme(s.themeId) : undefined;
  const { words, targetHits } = englishWordsUsed(s.childTranscripts, theme?.targetWords ?? []);
  return {
    childName: s.childName,
    storyTitle: s.slots.ending ?? theme?.title.hi ?? "नानी की कहानी",
    englishWords: words,
    targetHits,
    spokenSeconds: Math.round(s.spokenMs / 1000),
    flags: s.flags,
  };
}
