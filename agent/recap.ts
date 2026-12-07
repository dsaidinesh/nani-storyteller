/** The parent's recap of a live session, built from the story state's records. */
import { storyEmoji } from "@/lib/library";
import { englishWordsUsed } from "@/lib/story/english";
import type { Recap, Skill, SkillSummary } from "@/lib/types";
import type { StoryState } from "./state";

const SKILL_ORDER: readonly Skill[] = ["recall", "prediction", "feelings", "reasoning", "new-words"];
/** A skill is "strong" from this many questions on, with at least STRONG_SHARE got right unaided. */
const STRONG_MIN_ASKED = 2;
const STRONG_SHARE = 0.75;
/** A skill "needs help" when at least this share needed a hint or wasn't there yet. */
const HELP_SHARE = 0.5;
/** How many of the child's own lines the recap quotes. */
const CHILD_WORDS = 3;

export function skillSummaries(s: StoryState): SkillSummary[] {
  const tally = s.tally();
  return SKILL_ORDER.filter((k) => tally[k].asked > 0).map((skill) => {
    const t = tally[skill];
    return {
      skill,
      asked: t.asked,
      strong: t.asked >= STRONG_MIN_ASKED && t.gotIt / t.asked >= STRONG_SHARE,
      needsHelp: (t.withHint + t.notYet) / t.asked >= HELP_SHARE,
    };
  });
}

export function buildRecap(s: StoryState): Recap {
  const stories = s.storiesTold();
  const last = stories.at(-1);
  const quiz = s.records.filter((r) => r.expected !== undefined);
  const { words } = englishWordsUsed(s.childLines, []);
  return {
    ...(s.childName ? { childName: s.childName } : {}),
    storyTitle: stories.map((x) => x.title).join(" and "),
    storyTitles: stories.map((x) => x.title),
    ...(last ? { storyIcon: storyEmoji(last.id), moral: last.moral } : {}),
    questionsAsked: s.records.length,
    questionsAnswered: s.records.filter((r) => r.result !== "not-yet").length,
    childQuestions: 0,
    childWords: s.childLines.slice(0, CHILD_WORDS),
    englishWords: words,
    targetWords: [],
    targetHits: [],
    ...(quiz.length ? { quiz: { asked: quiz.length, correct: quiz.filter((r) => r.result === "got-it").length } } : {}),
    spokenSeconds: Math.round(s.elapsedMs() / 1000),
    flags: s.flags.map((f) => ({ kind: f.kind, words: f.words })),
    progress: [...s.records],
    skills: skillSummaries(s),
  };
}
