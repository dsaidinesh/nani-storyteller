/**
 * GPT-Live: the lines our own code gives Nani to speak a story step.
 *
 * Her voice model only hands off to its helper (who runs the story tools) after the child's voice. A tapped card
 * or answer, or a nudge from our code, made her say "one moment" and wait until the child spoke again (2026-12-11:
 * 15 of 17 taps). So for taps and stalls our code runs the story step itself and asks her to tell the result.
 * Such a line is capped at 500 tokens, hence the word cap on the text.
 */
import type { StoryStep } from "./tools";

/** Story words in one line to Nani: with the wrapper, well under GPT-Live's 500-token cap. */
export const DIRECT_MAX_WORDS = 260;

/** Why the line comes now: the lead-in Nani says before the story text. */
export type Lead = { kind: "pick"; title: string } | { kind: "answer"; label: string } | { kind: "goOn" };

const LEAD: { [K in Lead["kind"]]: (l: Extract<Lead, { kind: K }>) => string } = {
  pick: (l) => `The child tapped the story "${l.title}" on the screen. Say one happy word about their choice, then begin.`,
  answer: (l) =>
    `The child tapped the answer "${l.label}". Say one short warm line about it (never say it is wrong), then go on.`,
  goOn: () => "Go on with the story now.",
};

const lead = (l: Lead) => (LEAD[l.kind] as (x: Lead) => string)(l);

function ending(end: { moral: string; canOfferAnother: boolean }): string {
  return (
    `Then say its moral simply: "${end.moral}". Then ` +
    (end.canOfferAnother ? "ask if they want one more story." : "say a short, warm good night.")
  );
}

/** The instruction for Nani to tell `step` (her helper's tools gave it to our code, not to her). */
export function tellLine(step: StoryStep, why: Lead, speakIn?: string): string {
  const lang = speakIn ? `\n${speakIn}` : "";
  if ("done" in step) return `${lead(why)} The story is over. ${ending(step)}${lang}`;
  const after = step.storyEnd
    ? ending(step.storyEnd)
    : step.askHere
      ? "Then ask the child one short question about it and wait for their answer."
      : "Then pause.";
  return (
    `${lead(why)} Tell this part of the story now in your own warm, very easy words, close to it: add nothing, ` +
    `skip nothing, and don't say you were waiting.${lang}\n\n${step.text}\n\n${after}`
  );
}
