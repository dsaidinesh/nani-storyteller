/**
 * Narrator engine: one child turn in, one Nani reply out.
 *
 * Flow: name -> pickStory -> story (chunks with pauses) -> done | disclosure-ended.
 * Order per turn: STT -> language mirroring -> classifyChild -> reply -> ttsUrl.
 * In the story, a reply is either a conversation turn (the child asked Nani a
 * question or shared something: Nani answers in 2-3 sentences and the pause stays
 * open, at most maxTalks times) or a short reaction plus the next stored
 * chunk ending in its pause question. Gemini may retell the chunk for this child
 * (in the child's language); anything off-spec falls back to the stored text.
 *
 * With parent settings (sealed into the session at /api/session) the end of a story
 * can lead on: story -> quiz (Learning) -> offer ("one more story?", time budget left)
 * -> pickStory, or -> done. Without settings the flow is exactly as before.
 */
import {
  CONTINUE_CHOICE_ID,
  type Choice,
  type Lang,
  type Localized,
  type Narration,
  type ParentSettings,
  type Pause,
  type QuizQuestion,
  type Recap,
  type Session,
  type Story,
  type TurnResult,
} from "@/lib/types";
import { createSession, openSession, sealSession } from "@/lib/story/session";
import {
  chunkAt,
  chunkText,
  getStory,
  goodNight,
  listStories,
  matchStory,
  quizQuestions,
  textKey,
  type Closing,
} from "@/lib/stories";
import { extractName, fillSlots, matchesKeyword } from "@/lib/story/text";
import { nextAllowedLang, scoreLang } from "@/lib/story/lang";
import { classifyChild, DISCLOSURE_LINE, SAFE_NANI_LINE } from "@/lib/story/safety";
import { buildNarratorPrompt, buildQuizPrompt, type NarratorEvent } from "@/lib/story/prompt";
import { englishWordsUsed } from "@/lib/story/english";
import { ttsPath } from "@/lib/story/voiced";
import {
  allowedLangs,
  budgetLeft,
  calmOn,
  maxTalks,
  quizOn,
  speakMs,
  ttsPace,
  turnMs,
  valuesOn,
} from "@/lib/story/settings";
import { naniReply } from "@/lib/services/gemini";
import { transcribe } from "@/lib/services/sarvam";

/** The very first line, in English (the default). */
export const NAME_QUESTION = "Hello, my little one! I am your Nani. What is your name?";

/** Engine-owned lines, per language ("mix" uses the Hindi line). */
export const LINES = {
  /** The first line; Hindi when the parent's main language is Hindi. */
  nameQuestion: {
    en: NAME_QUESTION,
    hi: "नमस्ते, मेरे प्यारे! मैं तुम्हारी नानी हूँ। तुम्हारा नाम क्या है?",
  },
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
  /** The re-ask with parent settings: only the stories still to tell, in their order. */
  storyReaskList: {
    en: "Which story would you like, my dear? {stories}?",
    hi: "कौन सी कहानी सुनोगे, बेटा? {stories}?",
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
  // ---- Parent settings: end-of-story quiz (Learning), another story (time budget), closings
  quizIntro: { en: "Now a tiny quiz before sleep, {childName}!", hi: "अब सोने से पहले एक छोटा सा सवाल, {childName}!" },
  quizNext: { en: "One more:", hi: "एक और सवाल:" },
  quizMiss: { en: "Good try, {childName}! The answer was: {answer}.", hi: "अच्छी कोशिश, {childName}! जवाब था: {answer}।" },
  quizSkip: { en: "That's all right. The answer was: {answer}.", hi: "कोई बात नहीं। जवाब था: {answer}।" },
  offer: { en: "Shall I tell you one more story?", hi: "क्या मैं तुम्हें एक और कहानी सुनाऊँ?" },
  offerPick: {
    en: "Lovely! Which story shall Nani tell you now? {stories}?",
    hi: "अच्छा! अब नानी कौन सी कहानी सुनाए? {stories}?",
  },
  goodNight: {
    en: "That is all for tonight. Good night, {childName}. Sweet dreams!",
    hi: "आज के लिए इतना ही। शुभ रात्रि, {childName}। मीठे सपने देखना!",
  },
  goodNightCalm: {
    en: "Now close your eyes, {childName}, and breathe slowly. Good night, sleep softly.",
    hi: "अब आँखें बंद करो, {childName}, और धीरे-धीरे साँस लो। शुभ रात्रि, आराम से सो जाओ।",
  },
  /** Values: the last line says the moral again, clearly. */
  rememberMoral: { en: "Remember tonight's lesson: {moral}", hi: "आज की सीख याद रखना: {moral}" },
} satisfies Record<string, Localized>;

/** The always-there tap option during a story: it moves on without an answer. */
export const CONTINUE_CHOICE: Choice = { id: CONTINUE_CHOICE_ID, icon: "📖", label: "Tell me more" };
/**
 * The quiz's tap: skips the question (same id as "Tell me more", so it counts as asked, not
 * right) and Nani says the answer ("That's all right. The answer was: ...").
 */
export const QUIZ_SKIP_CHOICE: Choice = { id: CONTINUE_CHOICE_ID, icon: "🤔", label: "Tell me the answer" };
/** Tap answers to "Shall I tell you one more story?". */
export const OFFER_CHOICES: Choice[] = [
  { id: "yes", icon: "📖", label: "One more story" },
  { id: "no", icon: "🌙", label: "Good night" },
];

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
/** Conversation turns Nani allows at one pause before the story goes on (default; Calm sleep allows 1). */
export const MAX_TALKS_PER_PAUSE = 2;

type TellReply = Extract<Narration, { mode: "tell" }>;

// A question word as a whole word (\b does not work next to Devanagari: "क्योंकि" is not "क्यों").
const QUESTION_WORD =
  /(?<![\p{L}\p{M}])(?:why|what|how|who|where|kyun|kyon|kyu|kya|kaise|क्यों|क्या|कैसे)(?![\p{L}\p{M}])/iu;

const GO_ON = /(?<![\p{L}\p{M}])(?:go on|carry on|continue|next|tell me more|no question|aage|आगे)(?![\p{L}\p{M}])/iu;

/** "One more story?" answers. A story named in the reply wins over both. */
const SAY_NO =
  /(?<![\p{L}\p{M}])(?:no|nope|nah|nahi|nahin|nai|bas|enough|sleepy|tired|good night|नहीं|नही|बस|नींद)(?![\p{L}\p{M}])/iu;
/**
 * "I'm not sleepy", "I don't feel tired", "abhi neend nahi aayi": a negated sleepy word means
 * the child wants more, so it is checked before the no-words (which include "sleepy", "nahi").
 * Within one clause only: the up-to-2 words between carry no punctuation. The Hindi order
 * ("neend nahi", "नींद नहीं") must be adjacent, so "I'm tired nahi nani" is not a negation.
 */
const NEG = String.raw`(?:not|[a-z]*n't|nahi|nahin|nai|नहीं|नही)`;
const SLEEPY = String.raw`(?:sleepy|sleep|tired|neend|nind|नींद|थका|थकी)`;
const GAP2 = String.raw`(?:\s+[^\s,.;:!?।]+){0,2}?\s+`;
const NOT_SLEEPY = new RegExp(
  String.raw`(?<![\p{L}\p{M}])(?:${NEG}${GAP2}${SLEEPY}|(?:neend|nind|नींद)\s+(?:nahi|nahin|nai|नहीं|नही))(?![\p{L}\p{M}])`,
  "iu",
);
/**
 * "One more", "another", "(bas) ek aur", "एक और कहानी": the child asks for another story.
 * Checked before the no-words, so "bas ek aur" or "no, one more please" is not good night.
 */
const ONE_MORE =
  /(?<![\p{L}\p{M}])(?:one more|another|ek aur|aur ek|एक और|और एक)(?![\p{L}\p{M}])/iu;
const SAY_YES =
  /(?<![\p{L}\p{M}])(?:yes|yeah|yep|ok|okay|sure|please|one more|another|haan|haa|han|hanji|ji|chalo|हाँ|हां|जी|ठीक|चलो)(?![\p{L}\p{M}])/iu;

/** Scripted (no Gemini) guess that the child asked Nani a question. */
export function looksLikeQuestion(text: string): boolean {
  return text.includes("?") || QUESTION_WORD.test(text);
}

const say = (line: Localized, lang: Lang, slots: Record<string, string | undefined> = {}) =>
  fillSlots(line[textKey(lang)], slots);

/** Stories the child can still pick: all of them, or with settings the untold ones (moral-first for Values). */
function available(s: Session): Story[] {
  if (!s.settings) return listStories();
  const told = new Set(s.told ?? []);
  return listStories({ moralFirst: valuesOn(s) }).filter((t) => !told.has(t.id));
}

function storyList(s: Session): NonNullable<TurnResult["stories"]> {
  return available(s).map((t) => ({ id: t.id, icon: t.icon, title: t.title.en }));
}

/** "A, B, C or D" in the session's language. */
function storyNames(s: Session): string {
  const key = textKey(s.lang);
  const titles = available(s).map((t) => t.title[key]);
  const last = titles.pop();
  if (!titles.length) return last ?? "";
  return `${titles.join(", ")}${key === "en" ? ", or " : " या "}${last}`;
}

function ttsUrl(line: string, s: Session): string | null {
  return process.env.SARVAM_API_KEY ? ttsPath(line, s.lang, Date.now(), ttsPace(s)) : null;
}

/** The pause waiting for the child's answer (story phase only). */
function openPause(s: Session, story: Story | undefined): { pause: Pause; segmentId: string } | undefined {
  const seg = story?.segments[s.segmentIndex - 1];
  return seg?.pause ? { pause: seg.pause, segmentId: seg.id } : undefined;
}

/** The open quiz question (quiz phase only). */
function openQuiz(s: Session, story: Story | undefined): QuizQuestion | undefined {
  return story && s.quizIndex !== undefined ? quizQuestions(story)[s.quizIndex] : undefined;
}

function choicesFor(pause: Pause): Choice[] {
  return [...(pause.choices ?? []).map((c) => ({ id: c.id, icon: c.icon, label: c.label.en })), CONTINUE_CHOICE];
}

/** The reply for session `s`, which is sealed into the returned token (nothing is kept server-side). */
function result(s: Session, transcript: string, naniLine: string, sources: Sources): TurnResult {
  const story = s.storyId ? getStory(s.storyId) : undefined;
  const open = s.phase === "story" ? openPause(s, story) : undefined;
  const extra: Partial<TurnResult> =
    s.phase === "quiz"
      ? { segmentId: `quiz-${s.quizIndex ?? 0}`, choices: [QUIZ_SKIP_CHOICE] }
      : s.phase === "offer"
        ? { segmentId: "offer", choices: OFFER_CHOICES, stories: storyList(s) }
        : {};
  return {
    sessionId: s.id,
    sessionToken: sealSession(s),
    transcript,
    naniLine,
    ttsUrl: ttsUrl(naniLine, s),
    phase: s.phase,
    lang: s.lang,
    ...(open ? { segmentId: open.segmentId } : {}),
    choices: open ? choicesFor(open.pause) : [],
    ...(s.phase === "pickStory" ? { stories: storyList(s) } : {}),
    ...extra,
    sources,
  };
}

function finish(s: Session, transcript: string, line: string, sources: Sources): TurnResult {
  const out: Session = { ...s, history: [...s.history, { who: "nani", text: line }] };
  // The story-length budget (settings only): estimated time Nani spends saying it.
  if (s.settings) out.elapsedMs = (s.elapsedMs ?? 0) + speakMs(line, s.lang, ttsPace(s));
  return result(out, transcript, line, sources);
}

/** A new session; `settings` (already validated) are sealed into it. */
export function startSession(settings?: ParentSettings | null): TurnResult {
  const s = createSession(settings);
  return finish(s, "", say(LINES.nameQuestion, s.lang), { stt: "none", llm: "fixed" });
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
  // The story-length budget: every child turn (even a silent one) takes time.
  if (s.settings) s.elapsedMs = (s.elapsedMs ?? 0) + turnMs(input.durationMs);

  // Nani mirrors the child, but only on clear evidence (taps, silence, short or noisy replies keep it),
  // and only into the languages the parent allowed.
  if (transcript) {
    const before = s.lang;
    s.lang = nextAllowedLang(s.lang, transcript, s.settings ? allowedLangs(s.settings) : undefined);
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
  if (stt === "unavailable") return finish(s, "", reask(s, story), sources);

  if (transcript) {
    s.history.push({ who: "child", text: transcript });
    s.childTranscripts.push(transcript);
    if (stt === "sarvam" || stt === "client") s.spokenMs += Math.max(0, input.durationMs ?? 0);
  }

  if (s.phase === "name") return nameTurn(s, transcript, sources);
  if (s.phase === "pickStory") return pickTurn(s, transcript, tapped, sources);
  if (s.phase === "quiz") return quizTurn(s, story, transcript, tapped, sources);
  if (s.phase === "offer") return offerTurn(s, story, transcript, tapped, sources);
  return storyTurn(s, story, transcript, tapped, sources);
}

/** The question open in this phase, asked again. */
function reask(s: Session, story: Story | undefined): string {
  switch (s.phase) {
    case "name":
      return say(LINES.nameReask, s.lang);
    case "story": {
      const open = openPause(s, story);
      return open ? open.pause.question[textKey(s.lang)] : storyReask(s);
    }
    case "quiz":
      return openQuiz(s, story)?.question[textKey(s.lang)] ?? say(LINES.offer, s.lang);
    case "offer":
      return say(LINES.offer, s.lang);
    default:
      return storyReask(s);
  }
}

function storyReask(s: Session): string {
  return s.settings ? say(LINES.storyReaskList, s.lang, { stories: storyNames(s) }) : say(LINES.storyReask, s.lang);
}

function nameTurn(s: Session, transcript: string, sources: Sources): TurnResult {
  const name = extractName(transcript);
  if (!name) return finish(s, transcript, say(LINES.nameReask, s.lang), sources);
  const next: Session = { ...s, childName: name, phase: "pickStory" };
  return finish(next, transcript, say(LINES.storyPrompt, s.lang, { childName: name, stories: storyNames(next) }), sources);
}

async function pickTurn(s: Session, transcript: string, tapped: string | undefined, sources: Sources): Promise<TurnResult> {
  const left = available(s);
  const story = (tapped ? left.find((t) => t.id === tapped) : undefined) ?? (transcript ? matchStory(transcript, left) : undefined);
  if (!story) return finish(s, transcript, storyReask(s), sources);
  return startStory(s, story, transcript, sources);
}

/** The child picked `story`: Nani welcomes them to it and tells its first chunk. */
async function startStory(s: Session, story: Story, transcript: string, sources: Sources): Promise<TurnResult> {
  const next: Session = {
    ...s,
    phase: "story",
    storyId: story.id,
    segmentIndex: 0,
    pauseSilences: 0,
    talksAtPause: 0,
    quizIndex: undefined,
    quizQuiet: undefined,
    ...(s.settings ? { told: [...(s.told ?? []), story.id] } : {}),
  };
  const scripted = say(LINES.picked, s.lang, { title: story.title[textKey(s.lang)], childName: s.childName });
  const reply = await naniReply(buildNarratorPrompt(next, story, { kind: "picked" }, endingFor(next, story).closing));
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

/** What follows a story's final chunk. Without settings it is always the end, as before. */
type After = "quiz" | "offer" | "end";

/** True when there is time and a story left for "Shall I tell you one more story?". */
function canOffer(s: Session, extraMs = 0): boolean {
  return !!s.settings && available(s).length > 0 && budgetLeft(s, extraMs);
}

/**
 * How the current story ends if its final chunk is told now from session `s`: what follows
 * it and how the chunk closes (the moral only when Nani keeps talking). The budget counts
 * the final chunk itself, estimated from its stored text.
 */
function endingFor(s: Session, story: Story): { after: After; closing: Closing } {
  if (!s.settings) return { after: "end", closing: "night" };
  const soft: Closing = calmOn(s) ? "calm" : "night";
  if (quizOn(s) && quizQuestions(story).length) return { after: "quiz", closing: "moral" };
  const chunk = chunkAt(story, s.segmentIndex);
  const finalMs = chunk ? speakMs(chunkText(story, chunk, textKey(s.lang), s.childName ?? "", "moral"), s.lang, ttsPace(s)) : 0;
  return canOffer(s, finalMs) ? { after: "offer", closing: "moral" } : { after: "end", closing: soft };
}

/** Nani's last words of the night (after a quiz or the offer): the moral again for Values, then a good night. */
function goodNightLine(s: Session, story: Story | undefined): string {
  const moral = valuesOn(s) && story ? say(LINES.rememberMoral, s.lang, { moral: story.moral[textKey(s.lang)] }) : "";
  const night = say(calmOn(s) ? LINES.goodNightCalm : LINES.goodNight, s.lang, { childName: s.childName });
  return moral ? `${moral} ${night}` : night;
}

/** Ends the session, or offers another story when the budget allows. `lead` is said first. */
function afterStory(s: Session, story: Story | undefined, lead: string, transcript: string, sources: Sources): TurnResult {
  const base: Session = { ...s, quizIndex: undefined, pauseSilences: 0 };
  if (canOffer(base)) return finish({ ...base, phase: "offer" }, transcript, join(lead, say(LINES.offer, s.lang)), sources);
  return finish({ ...base, phase: "done" }, transcript, join(lead, goodNightLine(s, story)), sources);
}

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

/** Case, punctuation and whitespace-insensitive form, for "did the telling say the moral?". */
const normalized = (t: string) =>
  t.normalize("NFC").toLowerCase().replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim();

/**
 * Tells the chunk at s.segmentIndex: Gemini's reaction + retelling when it
 * validated, else `scripted` + the stored text. `answered` (0/1) is added to
 * the engagement count. Moves the session past the chunk (to its pause, or to the end).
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
  const key = textKey(s.lang);
  const ending = chunk.final ? endingFor(s, story) : undefined;
  let line = reply
    ? `${reply.reaction} ${reply.telling}`.trim()
    : `${scripted} ${chunkText(story, chunk, key, s.childName ?? "", ending?.closing)}`;
  // Values: the moral must be said clearly. Gemini's final retelling is kept; if it does not
  // contain the moral's words, Nani adds the stored moral sentence.
  if (reply && ending && valuesOn(s) && !normalized(reply.telling).includes(normalized(story.moral[key]))) {
    const moral = story.moral[key];
    line = join(line, ending.after === "end" ? say(LINES.rememberMoral, s.lang, { moral }) : goodNight(story, key, "", "moral"));
  }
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
  if (!ending || ending.after === "end") return finish(next, transcript, line, sources);
  if (ending.after === "offer") return finish({ ...next, phase: "offer" }, transcript, join(line, say(LINES.offer, s.lang)), sources);
  // The quiz: the first question is asked straight after the story.
  const q = quizQuestions(story)[0];
  const quiz = { asked: (s.quiz?.asked ?? 0) + 1, correct: s.quiz?.correct ?? 0 };
  const ask = join(say(LINES.quizIntro, s.lang, { childName: s.childName }), q.question[key]);
  return finish({ ...next, phase: "quiz", quizIndex: 0, quizQuiet: 0, quiz }, transcript, join(line, ask), sources);
}

/** The answer word Nani says after a missed quiz question: the first keyword in the session's script. */
function answerWord(q: QuizQuestion, key: keyof Localized): string {
  const devanagari = /[ऀ-ॿ]/;
  const word = q.expect.find((w) => (key === "hi" ? devanagari.test(w) : !devanagari.test(w))) ?? q.expect[0] ?? "";
  return key === "en" ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

/**
 * End-of-story quiz (Learning): the child answers a recall question; Nani reacts (Gemini's
 * one validated sentence, else a scripted line) and asks the next one, then good night or the offer.
 * Silence once re-asks; a "Tell me more" tap skips the question (asked, not right). Silence
 * twice means the child has fallen asleep: the rest of the quiz and the offer are skipped.
 */
async function quizTurn(
  s: Session,
  story: Story | undefined,
  transcript: string,
  tapped: string | undefined,
  sources: Sources,
): Promise<TurnResult> {
  const q = openQuiz(s, story);
  if (!story || !q) return afterStory(s, story, "", transcript, sources);
  const key = textKey(s.lang);
  const slots = { childName: s.childName, answer: answerWord(q, key) };

  // A stale picture tap from the story: ask again, nothing counted.
  if (tapped && tapped !== CONTINUE_CHOICE_ID) return finish(s, "", q.question[key], sources);

  let reaction: string;
  let hit = false;
  if (tapped) {
    reaction = say(LINES.quizSkip, s.lang, slots);
  } else if (!transcript) {
    const silences = s.pauseSilences + 1;
    if (silences < 2) {
      const line = `${say(LINES.stillThere, s.lang, { childName: s.childName })} ${q.question[key]}`;
      return finish({ ...s, pauseSilences: silences }, "", line, sources);
    }
    // Silent twice: the child has most likely fallen asleep. No more questions and no
    // offer; Nani just says good night.
    const asleep: Session = { ...s, phase: "done", quizIndex: undefined, pauseSilences: 0 };
    return finish(asleep, "", goodNightLine(s, story), sources);
  } else {
    hit = matchesKeyword(transcript, q.expect);
    const reply = await naniReply(buildQuizPrompt(s, story, q, transcript, hit));
    const said = reply?.mode === "tell" && reply.reaction ? reply.reaction : null;
    reaction = said ?? say(hit ? LINES.recallHit : LINES.quizMiss, s.lang, slots);
    sources.llm = said && reply ? reply.source : "scripted";
  }

  const asked = s.quiz?.asked ?? 1;
  const correct = (s.quiz?.correct ?? 0) + (hit ? 1 : 0);
  const quizQuiet = (s.quizQuiet ?? 0) + (s.pauseSilences > 0 ? 1 : 0);
  const nextIndex = (s.quizIndex ?? 0) + 1;
  const nextQ = quizQuestions(story)[nextIndex];
  if (nextQ) {
    const next: Session = { ...s, quizIndex: nextIndex, quizQuiet, pauseSilences: 0, quiz: { asked: asked + 1, correct } };
    return finish(next, transcript, join(reaction, say(LINES.quizNext, s.lang), nextQ.question[key]), sources);
  }
  return afterStory({ ...s, quizQuiet, quiz: { asked, correct } }, story, reaction, transcript, sources);
}

/**
 * "Shall I tell you one more story?": a story named or tapped starts it; yes goes back to the
 * story list (untold stories only); no, or silence / an unclear reply twice, says good night.
 */
async function offerTurn(
  s: Session,
  story: Story | undefined,
  transcript: string,
  tapped: string | undefined,
  sources: Sources,
): Promise<TurnResult> {
  const left = available(s);
  const picked = (tapped ? left.find((t) => t.id === tapped) : undefined) ?? (transcript ? matchStory(transcript, left) : undefined);
  if (picked) return startStory(s, picked, transcript, sources);
  const goodNightNow = () => finish({ ...s, phase: "done", pauseSilences: 0 }, transcript, goodNightLine(s, story), sources);
  const wantsMore = !tapped && (NOT_SLEEPY.test(transcript) || ONE_MORE.test(transcript));
  if (tapped === "no" || (!tapped && !wantsMore && SAY_NO.test(transcript))) return goodNightNow();
  if (left.length && (tapped === "yes" || wantsMore || (!tapped && SAY_YES.test(transcript)))) {
    const next: Session = { ...s, phase: "pickStory", pauseSilences: 0 };
    return finish(next, transcript, say(LINES.offerPick, s.lang, { stories: storyNames(next) }), sources);
  }
  const silences = s.pauseSilences + 1;
  // Every quiz question met silence first: the child is drifting off, one silence is enough.
  const drowsy = !!story && s.quizQuiet !== undefined && s.quizQuiet >= quizQuestions(story).length;
  if (silences >= 2 || (!transcript && !tapped && drowsy)) return goodNightNow();
  const line = transcript ? say(LINES.offer, s.lang) : `${say(LINES.stillThere, s.lang, { childName: s.childName })} ${say(LINES.offer, s.lang)}`;
  return finish({ ...s, pauseSilences: silences }, transcript, line, sources);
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
  // Nani may chat (answer the child's own question) up to maxTalks times per pause; a picture tap is always an answer.
  const talks = s.talksAtPause ?? 0;
  const talkAllowed = !tapped && talks < maxTalks(s);
  const event: NarratorEvent = { kind: "answer", pause, childText, recallHit, talkAllowed };
  const before: Session = transcript ? { ...s, answers: [...s.answers, transcript.slice(0, MAX_ANSWER_CHARS)] } : s;
  const reply = await naniReply(buildNarratorPrompt(before, story, event, endingFor(before, story).closing));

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

/**
 * The parent's recap. With several stories told (time budget), storyTitle joins their titles
 * ("A and B"), storyTitles lists them, storyIcon is the first story's, moral the last story's,
 * and targetWords cover every story told.
 */
export function getRecap(token: string): Recap | "not_found" {
  const s = openSession(token);
  if (!s) return "not_found";
  const ids = s.told?.length ? s.told : s.storyId ? [s.storyId] : [];
  const stories = ids.map(getStory).filter((t): t is Story => !!t);
  const first = stories[0];
  const last = stories[stories.length - 1];
  const targetWords = [...new Set(stories.flatMap((t) => t.targetWords))];
  const { words, targetHits } = englishWordsUsed(s.childTranscripts, targetWords);
  const titles = stories.map((t) => t.title.en);
  return {
    childName: s.childName,
    storyTitle: titles.length ? titles.join(" and ") : "Nani's story",
    ...(s.told ? { storyTitles: titles } : {}),
    ...(first ? { storyIcon: first.icon, moral: last.moral.en } : {}),
    questionsAnswered: s.answered,
    questionsAsked: s.pausesAsked,
    childQuestions: s.childQuestions ?? 0,
    childWords: s.answers.slice(-3),
    englishWords: words,
    targetWords,
    targetHits,
    ...(s.quiz ? { quiz: { ...s.quiz } } : {}),
    spokenSeconds: Math.round(s.spokenMs / 1000),
    flags: s.flags,
  };
}
