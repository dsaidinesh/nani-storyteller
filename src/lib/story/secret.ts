import { createHash, createHmac } from "node:crypto";

let warned = false;

/**
 * The server's 32-byte master key, the same on every instance that shares the
 * env vars. Real deployments set NANI_SESSION_SECRET. Without it the key is
 * derived from the API keys, which is stable but only good enough for a demo
 * (with no keys at all it is a public constant).
 */
function masterKey(): Buffer {
  const secret = process.env.NANI_SESSION_SECRET;
  if (secret) return createHash("sha256").update(secret).digest();
  if (!warned && process.env.NODE_ENV === "production") {
    warned = true;
    console.warn("nani: NANI_SESSION_SECRET is not set; session tokens use a key derived from the API keys");
  }
  const fallback = "nani-dev:" + (process.env.SARVAM_API_KEY ?? "") + (process.env.GEMINI_API_KEY ?? "");
  return createHash("sha256").update(fallback).digest();
}

/** A purpose-bound subkey, so the session cipher and the TTS signature never share a key. */
export function subkey(purpose: "session" | "tts"): Buffer {
  return createHmac("sha256", masterKey()).update(`nani-${purpose}-v1`).digest();
}
