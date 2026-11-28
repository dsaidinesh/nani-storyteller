/**
 * Stateless sessions: the whole Session travels with the client as an
 * encrypted, authenticated token, so any server instance can run the next turn.
 *
 * Token = base64url( 0x01 | iv(12) | tag(16) | AES-256-GCM(deflateRaw(JSON(session))) )
 * The client can neither read nor change it; any failure opens as "not found".
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Session } from "@/lib/types";
import { subkey } from "@/lib/story/secret";

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const AAD = Buffer.from("nani-session-v1");

/** Sessions expire 1 hour after they were created. */
export const SESSION_TTL_MS = 60 * 60 * 1000;
/** The prompt only needs the last few turns; the "stay finished" path only the last Nani line. */
export const MAX_HISTORY = 12;
/** Enough for a whole story (12 story turns plus name and theme), for the recap. */
export const MAX_TRANSCRIPTS = 20;
const MAX_FLAGS = 5;
/** Longest token accepted (base64url chars); real ones are a few KB. */
export const MAX_TOKEN_CHARS = 48 * 1024;
const MAX_PLAIN_BYTES = 256 * 1024;

/** Keeps the token small: only what the engine and the recap read. */
function trim(s: Session): Session {
  return {
    ...s,
    history: s.history.slice(-MAX_HISTORY),
    childTranscripts: s.childTranscripts.slice(-MAX_TRANSCRIPTS),
    flags: s.flags.slice(-MAX_FLAGS),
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

function isSession(v: unknown): v is Session {
  const s = v as Session;
  return (
    !!s &&
    typeof s === "object" &&
    typeof s.id === "string" &&
    typeof s.phase === "string" &&
    typeof s.createdAt === "number" &&
    Array.isArray(s.history) &&
    Array.isArray(s.childTranscripts) &&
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
