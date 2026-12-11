/**
 * Creates Nani's GPT-Live voice from a description (OpenAI prompt-designed voice; creating it is free, using it is
 * billed as normal GPT-Live time). Prints the voice id: set it as NANI_LIVE_VOICE for the agent.
 *
 *   npm run live:voice
 *
 * Prompt voices must be adult and must not imitate a real person: this one describes a kind of voice, nobody in
 * particular.
 */
const key = process.env.OPENAI_API_KEY;
if (!key) {
  console.error("OPENAI_API_KEY is not set (.env)");
  process.exit(1);
}

const prompt =
  "A warm, elderly Indian grandmother in her late sixties telling bedtime stories to her grandchild. " +
  "Indian English accent with a soft Hindi lilt. Gentle, low-to-medium pitch, slightly breathy and soft, " +
  "a little husky with age, smiling as she speaks. Slow, unhurried, affectionate pace with natural pauses; " +
  "quiet bedtime loudness, never shouting. Sounds kind, cosy and reassuring.";

const script_hint =
  "Arre beta, come, come, sit close to Nani. Tonight I will tell you a very special story. " +
  "Once upon a time, in a little village by the river, there lived a clever crow. Hmm, and do you know what he did? " +
  "Close your eyes now, and listen softly.";

const res = await fetch("https://api.openai.com/v1/audio/voices", {
  method: "POST",
  headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
  body: JSON.stringify({ type: "prompt", name: "nani-grandmother", prompt, model: "auto", script_hint }),
});
const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
if (!res.ok || !body.id) {
  console.error(`voice not created (HTTP ${res.status}): ${body.error?.message ?? "no details"}`);
  process.exit(1);
}
console.log(`NANI_LIVE_VOICE=${body.id}`);
