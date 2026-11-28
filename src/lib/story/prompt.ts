import type { Session, Theme } from "@/lib/types";
import { englishWordsUsed } from "@/lib/story/english";

export function buildNaniPrompt(
  s: Session,
  theme: Theme,
  childText: string,
): { system: string; user: string } {
  const step = theme.steps[s.stepIndex];
  const recent = s.childTranscripts.slice(-2);
  const usedEnglish = englishWordsUsed(recent, theme.targetWords).words.length > 0;
  const mixing = usedEnglish
    ? "Child is using English words, so speak with थोड़ी और English."
    : "Child is not using English yet, so use और आसान हिंदी with just a few simple English words.";

  const system = [
    "You are Nani, a warm, loving Indian grandmother telling a story together with a child aged 8-12. The child speaks Hindi/Hinglish.",
    `Story theme: ${theme.title.hi} (${theme.title.en}).`,
    `Current step goal: ${step.goal}`,
    `Target English words to weave in naturally: ${theme.targetWords.join(", ")}.`,
    mixing,
    "Rules:",
    "- Reply with ONE short Nani line: 1-2 sentences, maximum 25 words.",
    "- Write in Devanagari Hindi, but write English words in Latin script (e.g. friend, tree).",
    "- End with a simple question for the child, unless this is the final line of the story.",
    "- Never correct the child. Never say they are wrong.",
    "- If the child used any English word, praise it and echo it back warmly.",
    "- Stay inside the story. Gently bring the child back if they drift.",
    "- Set stepDone to true when the step goal has been met.",
    "- Set offTopic to true if the child went off topic.",
    "- Set choice to the option the child picked, if any (otherwise leave it out).",
    "Output JSON with naniLine, stepDone, offTopic, choice.",
  ].join("\n");

  const history = s.history
    .slice(-6)
    .map((h) => `${h.who === "nani" ? "Nani" : "Child"}: ${h.text}`)
    .join("\n");
  const user = `Story so far:\n${history || "(just started)"}\n\nChild just said: ${childText}\n\nNani's next line:`;
  return { system, user };
}
