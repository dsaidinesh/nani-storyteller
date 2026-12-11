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
  "Indian English accent with a soft Telugu (South Indian) lilt. Gentle, low-to-medium pitch, slightly breathy and soft, " +
  "a little husky with age, smiling as she speaks. Slow, unhurried, affectionate pace with natural pauses; " +
  "quiet bedtime loudness, never shouting. Sounds kind, cosy and reassuring.";

const script_hint =
  "Ammo, come, kanna, sit close to Nani. Tonight I will tell you a nice story. " +
  "One day, a little crow was very thirsty. He saw a pot. Hmm, what did he do? " +
  "He put in one small stone. Then one more stone. Slowly, slowly, the water came up! " +
  "The crow drank the water. He was so happy. Ammo, what a smart crow, no? " +
  "Now close your eyes, kanna, and listen. Good night, my dear.";

const res = await fetch("https://api.openai.com/v1/audio/voices", {
  method: "POST",
  headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
  body: JSON.stringify({ type: "prompt", name: "nani-grandmother-te", prompt, model: "auto", script_hint }),
});
const body = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
if (!res.ok || !body.id) {
  console.error(`voice not created (HTTP ${res.status}): ${body.error?.message ?? "no details"}`);
  process.exit(1);
}
console.log(`NANI_LIVE_VOICE=${body.id}`);
