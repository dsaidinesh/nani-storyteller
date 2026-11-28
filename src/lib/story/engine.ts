/**
 * Narrator engine: one child turn in, one Nani reply out.
 *
 * Flow: name -> pickStory -> story (chunks with pauses) -> done | disclosure-ended.
 * Order per turn: STT -> language mirroring -> classifyChild -> reply -> ttsUrl.
 * In the story, a reply is either a conversation turn (the child asked Nani a
 * question or shared something: Nani answers in 2-3 sentences and the pause stays
 * open, at most MAX_TALKS_PER_PAUSE times) or a short reaction plus the next stored
 * chunk ending in its pause question. Gemini may retell the chunk for this child
 * (in the child's language); anything off-spec falls back to the stored text.
 */
import {
  CONTINUE_CHOICE_ID,
  type Choice,
  type Lang,
  type Localized,
  type Narration,
  type Pause,
  type Recap,
  type Session,
  type Story,
  type TurnResult,
} from "@/lib/types";
import { createSession, openSession, sealSession } from "@/lib/story/session";
import { chunkAt, chunkText, getStory, listStories, matchStory, textKey } from "@/lib/stories";
import { extractName, fillSlots, matchesKeyword } from "@/lib/story/text";
import { nextLang, scoreLang } from "@/lib/story/lang";
import { classifyChild, DISCLOSURE_LINE, SAFE_NANI_LINE } from "@/lib/story/safety";
import { buildNarratorPrompt, type NarratorEvent } from "@/lib/story/prompt";
import { englishWordsUsed } from "@/lib/story/english";
import { ttsPath } from "@/lib/story/voiced";
import { naniReply } from "@/lib/services/gemini";
import { transcribe } from "@/lib/services/sarvam";

/** The very first line, always English. */
export const NAME_QUESTION = "Hello, my little one! I am your Nani. What is your name?";

/** Engine-owned lines, per language ("mix" uses the Hindi line). */
export const LINES = {
  nameReask: {
    en: "Tell me your name, my dear. What shall Nani call you?",
    hi: "बेटा, अपना नाम ज़ोर से बताओ ना? नानी तुम्हें क्या बुलाए?",
  },
  storyPrompt: {
    en: "What a lovely name, {childName}! Which story shall Nani tell you tonight? {stories}?",
    hi: "वाह {childName}, कितना प्यारा नाम है! आज नानी कौन सी कहानी सुनाए? {stories}?",
  },
  storyReask: {
    en: "Which story would you like, my dear? The crow, the elephant, the monkey, the kite, or the sweets?",
    hi: "कौन सी कहानी सुनोगे, बेटा? कौआ, हाथी, बंदर, पतंग या मिठाई?",
  },
  stillThere: { en: "Are you still with me, {childName}?", hi: "{childName}, तुम मेरे साथ हो ना?" },
  picked: {
    en: "Ah, {title}! Snuggle up, {childName}, and listen.",
    hi: "अच्छा, {title}! आराम से लेट जाओ, {childName}, और सुनो।",
  },
  recallHit: { en: "Yes, that's right, {childName}! You remembered.", hi: "हाँ, बिल्कुल सही, {childName}! तुम्हें तो याद है।" },
  recallMiss: {
    en: "Good try, {childName}! Let us listen and remember together.",
    hi: "अच्छी कोशिश, {childName}! चलो, साथ में सुनते और याद करते हैं।",
  },
  predict: { en: "Ooh, good guess, {childName}! Let us see what happens.", hi: "अरे वाह, अच्छा सोचा, {childName}! चलो देखते हैं आगे क्या हुआ।" },
  feeling: { en: "Thank you for telling me how you feel, {childName}.", hi: "मुझे अपने मन की बात बताने के लिए शुक्रिया, {childName}।" },
  moveOn: { en: "That's all right, my dear. Let me go on.", hi: "कोई बात नहीं, बेटा। मैं आगे सुनाती हूँ।" },
  continueTap: { en: "All right, let us go on!", hi: "ठीक है, चलो आगे सुनते हैं!" },
  /** Nani's talk turn when Gemini is down or its talk line failed validation. */
  talkScripted: {
    en: "What a lovely question! Nani will think about it. Shall we listen to the story and find out more?",
    hi: "कितना प्यारा सवाल है! नानी इसके बारे में सोचेगी। चलो, कहानी सुनें और आगे जानें?",
  },
  /** Added to a talk line that forgot to hand the turn back to the child. */
  goOnAsk: { en: "Shall I go on with the story?", hi: "कहानी आगे सुनाऊँ?" },
  storyOver: { en: "Our story is over for tonight. Good night, {childName}!", hi: "आज की कहानी पूरी हुई। शुभ रात्रि, {childName}!" },
} satisfies Record<string, Localized>;

/** The always-there tap option during a story: it moves on without an answer. */
export const CONTINUE_CHOICE: Choice = { id: CONTINUE_CHOICE_ID, icon: "📖", label: "Tell me more" };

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
/** A child answer kept for the recap is cut to this length. */
const MAX_ANSWER_CHARS = 120;
/** Conversation turns Nani allows at one pause before the story goes on. */
export const MAX_TALKS_PER_PAUSE = 2;

type TellReply = Extract<Narration, { mode: "tell" }>;

// A question word as a whole word (\b does not work next to Devanagari: "क्योंकि" is not "क्यों").
const QUESTION_WORD =
  /(?<![\p{L}\p{M}])(?:why|what|how|who|where|kyun|kyon|kyu|kya|kaise|क्यों|क्या|कैसे)(?![\p{L}\p{M}])/iu;

const GO_ON = /(?<![\p{L}\p{M}])(?:go on|carry on|continue|next|tell me more|no question|aage|आगे)(?![\p{L}\p{M}])/iu;

/** Scripted (no Gemini) guess that the child asked Nani a question. */
export function looksLikeQuestion(text: string): boolean {
  return text.includes("?") || QUESTION_WORD.test(text);
}

const say = (line: Localized, lang: Lang, slots: Record<string, string | undefined> = {}) =>
  fillSlots(line[textKey(lang)], slots);

function storyList(): NonNullable<TurnResult["stories"]> {
  return listStories().map((t) => ({ id: t.id, icon: t.icon, title: t.title.en }));
}

/** "A, B, C or D" in the session's language. */
function storyNames(lang: Lang): string {
  const key = textKey(lang);
  const titles = listStories().map((t) => t.title[key]);
  const last = titles.pop();
  return `${titles.join(", ")}${key === "en" ? ", or " : " या "}${last}`;
}

function ttsUrl(line: string, lang: Lang): string | null {
  return process.env.SARVAM_API_KEY ? ttsPath(line, lang) : null;
}

/** The pause waiting for the child's answer (story phase only). */
function openPause(s: Session, story: Story | undefined): { pause: Pause; segmentId: string } | undefined {
  const seg = story?.segments[s.segmentIndex - 1];
  return seg?.pause ? { pause: seg.pause, segmentId: seg.id } : undefined;
}

function choicesFor(pause: Pause): Choice[] {
  return [...(pause.choices ?? []).map((c) => ({ id: c.id, icon: c.icon, label: c.label.en })), CONTINUE_CHOICE];
}

/** The reply for session `s`, which is sealed into the returned token (nothing is kept server-side). */
function result(s: Session, transcript: string, naniLine: string, sources: Sources): TurnResult {
  const story = s.storyId ? getStory(s.storyId) : undefined;
  const open = s.phase === "story" ? openPause(s, story) : undefined;
  return {
    sessionId: s.id,
    sessionToken: sealSession(s),
    transcript,
    naniLine,
    ttsUrl: ttsUrl(naniLine, s.lang),
    phase: s.phase,
    lang: s.lang,
    ...(open ? { segmentId: open.segmentId } : {}),
    choices: open ? choicesFor(open.pause) : [],
    ...(s.phase === "pickStory" ? { stories: storyList() } : {}),
    sources,
  };
}

function finish(s: Session, transcript: string, line: string, sources: Sources): TurnResult {
  const out: Session = { ...s, history: [...s.history, { who: "nani", text: line }] };
  return result(out, transcript, line, sources);
}

export function startSession(): TurnResult {
  return finish(createSession(), "", NAME_QUESTION, { stt: "none", llm: "fixed" });
}

async function readInput(input: TurnInput): Promise<{ transcript: string; tapped?: string; stt: string }> {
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
  let s: Session = {
    ...found,
    history: [...found.history],
    childTranscripts: [...found.childTranscripts],
    answers: [...found.answers],
  };

  const { transcript, tapped, stt } = await readInput(input);
  // "fixed": engine-owned lines (name, story pick, re-asks, disclosure) never involve the LLM.
  const sources: Sources = { stt, llm: "fixed" };

  // Finished sessions stay finished (and keep their language).
  if (s.phase === "done" || s.phase === "disclosure-ended") {
    const last = [...s.history].reverse().find((h) => h.who === "nani")?.text ?? DISCLOSURE_LINE[textKey(s.lang)];
    return result(s, transcript, last, sources);
  }

  // Nani mirrors the child, but only on clear evidence (taps, silence, short or noisy replies keep it).
  if (transcript) {
    const before = s.lang;
    s.lang = nextLang(s.lang, transcript);
    // Diagnostics only: counts and languages, never the child's words.
    const { hi, en } = scoreLang(transcript);
    console.info(`[nani] turn phase=${s.phase} stt=${stt} words hi=${hi} en=${en} lang ${before}->${s.lang}`);
  }

  // Safety first, in every phase.
  if (transcript && classifyChild(transcript) === "disclosure") {
    s = { ...s, phase: "disclosure-ended", flags: [...s.flags, { kind: "disclosure", words: transcript }] };
    s.history.push({ who: "child", text: transcript });
    s.childTranscripts.push(transcript);
    return finish(s, transcript, DISCLOSURE_LINE[textKey(s.lang)], sources);
  }

  const story = s.storyId ? getStory(s.storyId) : undefined;

  // STT down (no key / failure): no progress and no silence counted. Ask again so the client can fall back.
  if (stt === "unavailable") {
    const open = s.phase === "story" ? openPause(s, story) : undefined;
    const line =
      s.phase === "name"
        ? say(LINES.nameReask, s.lang)
        : s.phase === "pickStory"
          ? say(LINES.storyReask, s.lang)
          : open
            ? open.pause.question[textKey(s.lang)]
            : say(LINES.storyReask, s.lang);
    return finish(s, "", line, sources);
  }

  if (transcript) {
    s.history.push({ who: "child", text: transcript });
    s.childTranscripts.push(transcript);
    if (stt === "sarvam" || stt === "client") s.spokenMs += Math.max(0, input.durationMs ?? 0);
  }

  if (s.phase === "name") return nameTurn(s, transcript, sources);
  if (s.phase === "pickStory") return pickTurn(s, transcript, tapped, sources);
  return storyTurn(s, story, transcript, tapped, sources);
}

function nameTurn(s: Session, transcript: string, sources: Sources): TurnResult {
  const name = extractName(transcript);
  if (!name) return finish(s, transcript, say(LINES.nameReask, s.lang), sources);
  const next: Session = { ...s, childName: name, phase: "pickStory" };
  return finish(next, transcript, say(LINES.storyPrompt, s.lang, { childName: name, stories: storyNames(s.lang) }), sources);
}

async function pickTurn(s: Session, transcript: string, tapped: string | undefined, sources: Sources): Promise<TurnResult> {
  const story = (tapped ? getStory(tapped) : undefined) ?? (transcript ? matchStory(transcript) : undefined);
  if (!story) return finish(s, transcript, say(LINES.storyReask, s.lang), sources);
  const next: Session = { ...s, phase: "story", storyId: story.id, segmentIndex: 0, pauseSilences: 0, talksAtPause: 0 };
  const scripted = say(LINES.picked, s.lang, { title: story.title[textKey(s.lang)], childName: s.childName });
  const reply = await naniReply(buildNarratorPrompt(next, story, { kind: "picked" }));
  return tellNext(next, story, transcript, scripted, reply?.mode === "tell" ? reply : null, 0, sources);
}

/** The scripted reaction to an answer at `pause` (Gemini down or off-spec). */
function scriptedReaction(s: Session, pause: Pause, recallHit: boolean): string {
  const slots = { childName: s.childName };
  switch (pause.kind) {
    case "recall":
      return say(recallHit ? LINES.recallHit : LINES.recallMiss, s.lang, slots);
    case "predict":
      return say(LINES.predict, s.lang, slots);
    case "feeling":
      return say(LINES.feeling, s.lang, slots);
    case "open":
      return say(SAFE_NANI_LINE, s.lang);
  }
}

/**
 * Tells the chunk at s.segmentIndex: Gemini's reaction + retelling when it
 * validated, else `scripted` + the stored text. `answered` (0/1) is added to
 * the engagement count. Moves the session past the chunk (to its pause, or to "done").
 */
function tellNext(
  s: Session,
  story: Story,
  transcript: string,
  scripted: string,
  reply: TellReply | null,
  answered: number,
  sources: Sources,
): TurnResult {
  const chunk = chunkAt(story, s.segmentIndex);
  if (!chunk) {
    return finish({ ...s, phase: "done" }, transcript, say(LINES.storyOver, s.lang, { childName: s.childName }), sources);
  }
  const line = reply
    ? `${reply.reaction} ${reply.telling}`.trim()
    : `${scripted} ${chunkText(story, chunk, textKey(s.lang), s.childName ?? "")}`;
  sources.llm = reply ? reply.source : "scripted";
  const next: Session = {
    ...s,
    answered: s.answered + answered,
    segmentIndex: chunk.end + 1,
    pauseSilences: 0,
    talksAtPause: 0,
    pausesAsked: s.pausesAsked + (chunk.pause ? 1 : 0),
    phase: chunk.final ? "done" : "story",
  };
  return finish(next, transcript, line, sources);
}

/**
 * A conversation turn: Nani answers the child's question (or what they shared)
 * and the story waits. The pause stays open, its choices are still offered.
 */
function talkTurn(s: Session, transcript: string, talk: string, llm: string, sources: Sources): TurnResult {
  const line = talk.includes("?") ? talk : `${talk} ${say(LINES.goOnAsk, s.lang)}`;
  sources.llm = llm;
  const next: Session = {
    ...s,
    talksAtPause: (s.talksAtPause ?? 0) + 1,
    childQuestions: (s.childQuestions ?? 0) + 1,
    pauseSilences: 0,
  };
  return finish(next, transcript, line, sources);
}

async function storyTurn(
  s: Session,
  story: Story | undefined,
  transcript: string,
  tapped: string | undefined,
  sources: Sources,
): Promise<TurnResult> {
  const open = openPause(s, story);
  if (!story || !open) {
    // Should not happen; close the story rather than crash.
    return finish({ ...s, phase: "done" }, transcript, say(LINES.storyOver, s.lang, { childName: s.childName }), sources);
  }
  const { pause } = open;
  const key = textKey(s.lang);

  if (tapped === CONTINUE_CHOICE_ID) return tellNext(s, story, "", say(LINES.continueTap, s.lang), null, 0, sources);

  let childText = transcript;
  if (tapped) {
    const choice = pause.choices?.find((c) => c.id === tapped);
    if (!choice) {
      // Stale/unknown tap (e.g. a button from an earlier pause): ask again, nothing counted.
      return finish(s, "", pause.question[key], sources);
    }
    childText = choice.label[key];
    s.history.push({ who: "child", text: childText });
  }

  // Silence: the first time Nani checks in kindly; the second time the story goes on anyway.
  if (!childText) {
    const silences = s.pauseSilences + 1;
    if (silences < 2) {
      const line = `${say(LINES.stillThere, s.lang, { childName: s.childName })} ${pause.question[key]}`;
      return finish({ ...s, pauseSilences: silences }, "", line, sources);
    }
    return tellNext(s, story, "", say(LINES.moveOn, s.lang), null, 0, sources);
  }

  const recallHit =
    pause.kind === "recall" &&
    (matchesKeyword(childText, pause.expect) ||
      (!!tapped && matchesKeyword(Object.values(pause.choices?.find((c) => c.id === tapped)?.label ?? {}).join(" "), pause.expect)));
  // Nani may chat (answer the child's own question) up to twice per pause; a picture tap is always an answer.
  const talks = s.talksAtPause ?? 0;
  const talkAllowed = !tapped && talks < MAX_TALKS_PER_PAUSE;
  const event: NarratorEvent = { kind: "answer", pause, childText, recallHit, talkAllowed };
  const before: Session = transcript ? { ...s, answers: [...s.answers, transcript.slice(0, MAX_ANSWER_CHARS)] } : s;
  const reply = await naniReply(buildNarratorPrompt(before, story, event));

  // Conversation: the story does not move. A talk line that failed validation becomes the scripted one.
  if (reply?.mode === "talk") {
    return reply.talk
      ? talkTurn(before, transcript, reply.talk, reply.source, sources)
      : talkTurn(before, transcript, say(LINES.talkScripted, s.lang), "scripted", sources);
  }
  // Gemini down: a question-looking turn gets one scripted talk turn, then the story goes on as usual.
  const asked = reply ? reply.intent === "question" || reply.intent === "chat" : !tapped && looksLikeQuestion(childText);
  if (!reply && asked && talks === 0) {
    return talkTurn(before, transcript, say(LINES.talkScripted, s.lang), "scripted", sources);
  }

  // Engagement: the pause counts as answered unless Gemini found the turn off-topic chat
  // (the scripted path can't judge, so it counts; a picture tap counts too).
  const answered = reply?.intent === "chat" ? 0 : 1;
  const next: Session = { ...before, childQuestions: (before.childQuestions ?? 0) + (asked ? 1 : 0) };
  // Scripted: "go on" gets a plain bridge, not praise for a guess the child never made.
  const scripted = !tapped && !asked && GO_ON.test(childText) ? say(LINES.continueTap, s.lang) : scriptedReaction(s, pause, recallHit);
  return tellNext(next, story, transcript, scripted, reply, answered, sources);
}

export function getRecap(token: string): Recap | "not_found" {
  const s = openSession(token);
  if (!s) return "not_found";
  const story = s.storyId ? getStory(s.storyId) : undefined;
  const { words, targetHits } = englishWordsUsed(s.childTranscripts, story?.targetWords ?? []);
  return {
    childName: s.childName,
    storyTitle: story?.title.en ?? "Nani's story",
    ...(story ? { storyIcon: story.icon, moral: story.moral.en } : {}),
    questionsAnswered: s.answered,
    questionsAsked: s.pausesAsked,
    childQuestions: s.childQuestions ?? 0,
    childWords: s.answers.slice(-3),
    englishWords: words,
    targetWords: story?.targetWords ?? [],
    targetHits,
    spokenSeconds: Math.round(s.spokenMs / 1000),
    flags: s.flags,
  };
}
