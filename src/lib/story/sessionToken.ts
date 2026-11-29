/**
 * Stateless sessions: the whole Session travels with the client as an
 * encrypted, authenticated token, so any server instance can run the next turn.
 *
 * Token = base64url( 0x02 | iv(12) | tag(16) | AES-256-GCM(deflateRaw(JSON(session))) )
 * The client can neither read nor change it; any failure opens as "not found".
 * Version 2 is the narrator session (story/segment/lang); version 1 tokens no longer open.
 * Fields added later (talksAtPause, childQuestions; settings, told, elapsedMs, quiz, quizIndex) are
 * optional, so older v2 tokens still open.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Session } from "@/lib/types";
import { subkey } from "@/lib/story/secret";
import { parseSettings } from "@/lib/story/settings";

export const TOKEN_VERSION = 2;
const VERSION = TOKEN_VERSION;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const AAD = Buffer.from("nani-session-v2");

/** Sessions expire 1 hour after they were created. */
export const SESSION_TTL_MS = 60 * 60 * 1000;
/** The prompt only needs the last few turns; the "stay finished" path only the last Nani line. */
export const MAX_HISTORY = 12;
/** Older history lines are only prompt context: a story chunk is cut to this many characters. */
export const MAX_OLD_LINE_CHARS = 300;
/** Enough for a whole story (name, story pick, up to 2 turns per pause), for the recap. */
export const MAX_TRANSCRIPTS = 20;
/** The child's own answers kept for the recap. */
export const MAX_ANSWERS = 5;
const MAX_FLAGS = 5;
/** Longest token accepted (base64url chars); real ones are a few KB. */
export const MAX_TOKEN_CHARS = 48 * 1024;
const MAX_PLAIN_BYTES = 256 * 1024;

/** Keeps the token small: only what the engine and the recap read. */
function trim(s: Session): Session {
  const history = s.history.slice(-MAX_HISTORY);
  return {
    ...s,
    // The newest line is kept whole: a finished story repeats it.
    history: history.map((h, i) =>
      i === history.length - 1 || h.text.length <= MAX_OLD_LINE_CHARS
        ? h
        : { ...h, text: h.text.slice(0, MAX_OLD_LINE_CHARS) },
    ),
    childTranscripts: s.childTranscripts.slice(-MAX_TRANSCRIPTS),
    answers: s.answers.slice(-MAX_ANSWERS),
    // The first disclosure is the one that matters most; keep it plus the newest ones.
    flags: s.flags.length > MAX_FLAGS ? [s.flags[0], ...s.flags.slice(1).slice(-(MAX_FLAGS - 1))] : s.flags,
  };
}

export function sealSession(s: Session): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", subkey("session"), iv);
  cipher.setAAD(AAD);
  const plain = deflateRawSync(Buffer.from(JSON.stringify(trim(s)), "utf8"));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]).toString("base64url");
}

const PHASES = new Set<string>(["name", "pickStory", "story", "quiz", "offer", "done", "disclosure-ended"]);
const LANGS = new Set<string>(["en", "hi", "mix"]);
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown) => typeof v === "string";
const optNum = (v: unknown) => v === undefined || num(v);
function optQuiz(v: unknown): boolean {
  if (v === undefined) return true;
  const q = v as { asked?: unknown; correct?: unknown } | null;
  return !!q && typeof q === "object" && num(q.asked) && num(q.correct);
}

function isSession(v: unknown): v is Session {
  const s = v as Session;
  return (
    !!s &&
    typeof s === "object" &&
    str(s.id) &&
    PHASES.has(s.phase) &&
    num(s.createdAt) &&
    num(s.segmentIndex) &&
    LANGS.has(s.lang) &&
    num(s.pauseSilences) &&
    num(s.answered) &&
    num(s.pausesAsked) &&
    num(s.spokenMs) &&
    optNum(s.talksAtPause) &&
    optNum(s.childQuestions) &&
    optNum(s.elapsedMs) &&
    optNum(s.quizIndex) &&
    optNum(s.quizQuiet) &&
    optQuiz(s.quiz) &&
    (s.settings === undefined || parseSettings(s.settings) !== null) &&
    (s.told === undefined || (Array.isArray(s.told) && s.told.every(str))) &&
    (s.storyId === undefined || str(s.storyId)) &&
    Array.isArray(s.answers) &&
    s.answers.every(str) &&
    Array.isArray(s.history) &&
    s.history.every((h) => !!h && (h.who === "nani" || h.who === "child") && str(h.text)) &&
    Array.isArray(s.childTranscripts) &&
    s.childTranscripts.every(str) &&
    Array.isArray(s.flags)
  );
}

/** The session in a token, or undefined if it is missing, tampered, from another key, or expired. */
export function openSession(token: unknown): Session | undefined {
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_CHARS) return undefined;
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 1 + IV_BYTES + TAG_BYTES + 1 || raw[0] !== VERSION) return undefined;
    const iv = raw.subarray(1, 1 + IV_BYTES);
    const tag = raw.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", subkey("session"), iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(raw.subarray(1 + IV_BYTES + TAG_BYTES)), decipher.final()]);
    const s: unknown = JSON.parse(inflateRawSync(plain, { maxOutputLength: MAX_PLAIN_BYTES }).toString("utf8"));
    if (!isSession(s)) return undefined;
    if (Date.now() - s.createdAt > SESSION_TTL_MS) return undefined;
    return s;
  } catch {
    return undefined;
  }
}
