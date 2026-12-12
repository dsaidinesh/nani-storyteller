/**
 * One live session's story state: what Nani may offer, where she is in the story, and what the child has
 * done. Nani's tools are thin wrappers over this class; it never calls the network, so it is unit-tested.
 */
import { eligible, storyEmoji, type LibStory } from "@/lib/library";
import type { ParentSettings, ProgressRecord, SafetyFlag, Skill, SkillTally, StoryLang } from "@/lib/types";

export type { ProgressRecord, SafetyFlag, Skill, SkillTally } from "@/lib/types";

export type { StoryCard } from "@/lib/live/protocol";
import type { StoryCard } from "@/lib/live/protocol";

export type PartOut = {
  storyId: string;
  /** In the session language where the library has it (Hindi); English otherwise. */
  title: string;
  part: number;
  of: number;
  /** English source text: Nani tells it in the session language, in her own words. */
  text: string;
  note?: string;
  isLast: boolean;
  /**
   * A good place to stop and ask the child one question. Otherwise Nani tells the next part straight on, so the
   * story flows (stopping after every 3-sentence part felt choppy). Never on the first or last part.
   */
  askHere: boolean;
  tally: SkillTally;
  timeLeftMin: number;
};

export type StoryEnd = {
  done: true;
  moral: string;
  quiz: { question: string; answer: string };
  canOfferAnother: boolean;
};

const SKILLS: readonly Skill[] = ["recall", "prediction", "feelings", "reasoning", "new-words"];
/** Minutes past the parent's chosen length after which the session ends whatever happens. */
export const HARD_STOP_EXTRA_MIN = 5;
/** Another story is offered only with at least this much of the chosen length left. */
export const OFFER_MARGIN_MS = 2 * 60_000;

/** Request words that say nothing about which story ("tell me a story please"). */
const FILLER = new Set(
  "a an the me my one story stories tell please about with and some another kahani sunao".split(" "),
);

const emptyTally = (): SkillTally =>
  Object.fromEntries(SKILLS.map((k) => [k, { asked: 0, gotIt: 0, withHint: 0, notYet: 0 }])) as SkillTally;

export class StoryState {
  readonly lang: StoryLang;
  childName?: string;
  readonly records: ProgressRecord[] = [];
  readonly flags: SafetyFlag[] = [];
  readonly told: string[] = [];
  /** Everything the child said this session (final transcripts and taps), for the recap. */
  readonly childLines: string[] = [];
  private readonly pool: LibStory[];
  private readonly startedAt: number;
  private story?: LibStory;
  /** Parts told of the current story (0 before start). */
  private told_parts = 0;
  private finished = false;

  constructor(
    lib: LibStory[],
    readonly settings: ParentSettings,
    private readonly now: () => number = Date.now,
    private readonly random: () => number = Math.random,
    allStories = process.env.NANI_ALL_STORIES === "1",
  ) {
    this.lang = settings.mainLang;
    if (settings.childName) this.childName = settings.childName;
    this.pool = eligible(lib, { age: settings.age, allStories });
    this.startedAt = now();
  }

  setChildName(name: string): void {
    const n = name.trim().slice(0, 40);
    if (n) this.childName = n;
  }

  /** Up to `count` untold stories, those matching the child's `request` first, the rest in random order. */
  offer(request?: string, count = 5): StoryCard[] {
    const words = (request ?? "")
      .toLowerCase()
      .split(/[^\p{L}\p{M}]+/u)
      .filter((w) => w.length > 2 && !FILLER.has(w));
    const score = (s: LibStory) => {
      const hay = [s.title, s.title_hi, s.mood, s.collection, ...s.themes, ...s.characters].join(" ").toLowerCase();
      return words.filter((w) => hay.includes(w)).length;
    };
    const left = this.pool
      .filter((s) => !this.told.includes(s.id))
      .map((s) => ({ s, score: score(s), r: this.random() }))
      .sort((a, b) => b.score - a.score || a.r - b.r);
    return left.slice(0, count).map(({ s }) => ({
      id: s.id,
      title: this.titleOf(s),
      emoji: storyEmoji(s.id),
      summary: s.summary,
      minutes: s.minutes,
    }));
  }

  /** The last part was a question point and the child hasn't spoken since. */
  private waitingForChild = false;

  start(id: string): PartOut {
    if (this.story && !this.finished) throw new Error("story_in_progress");
    const s = this.pool.find((x) => x.id === id);
    if (!s || this.told.includes(id)) throw new Error("not_offered");
    this.story = s;
    this.told_parts = 0;
    this.finished = false;
    this.told.push(id);
    return this.partOut();
  }

  next(): PartOut | StoryEnd {
    const s = this.story;
    if (!s) throw new Error("no_story");
    if (this.finished) throw new Error("story_finished");
    // A question point: the story goes on once the child has answered (said or tapped anything).
    if (this.waitingForChild) throw new Error("ask_first");
    if (this.told_parts >= s.parts.length) {
      this.finished = true;
      return {
        done: true,
        moral: this.lang === "hi" ? s.moral_hi : s.moral,
        quiz: s.quiz,
        canOfferAnother: this.canOfferAnother(),
      };
    }
    return this.partOut();
  }

  /** When the last story part was handed out (0 before any). */
  private lastPartAt = 0;

  /** Time since the last part was handed out. */
  msSinceLastPart(): number {
    return this.now() - this.lastPartAt;
  }

  /** A story is under way and its next part is due (not finished, not waiting for the child's answer). */
  get storyGoesOn(): boolean {
    return !!this.story && !this.finished && !this.waitingForChild;
  }

  /** A story has started and is not over yet (it may be waiting for the child's answer). */
  get storyUnderWay(): boolean {
    return !!this.story && !this.finished;
  }

  /** Words in the next part of the current story (0 when there is none). */
  peekWords(): number {
    const t = this.story?.parts[this.told_parts];
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  }

  /** Parts of the current story told so far (0 before a story). */
  get partsTold(): number {
    return this.told_parts;
  }

  /** The stories started this session, in order. */
  storiesTold(): LibStory[] {
    return this.told.map((id) => this.pool.find((s) => s.id === id)!);
  }

  /** The story being told, if any (finished or not). */
  get current(): LibStory | undefined {
    return this.story;
  }

  note(r: Omit<ProgressRecord, "storyId" | "partId" | "at">): SkillTally {
    // An answer was recorded, so the child has replied (GPT-Live may note it before the transcript arrives).
    this.waitingForChild = false;
    this.records.push({
      ...r,
      storyId: this.story?.id ?? "",
      partId: `p${Math.max(1, this.told_parts)}`,
      at: this.now() - this.startedAt,
    });
    return this.tally();
  }

  /**
   * A line the child said or tapped. `answers` false: heard while Nani was talking (maybe her own voice echoed
   * back), so it is kept for the recap but doesn't count as the answer to her question.
   */
  childSaid(text: string, answers = true): void {
    const t = text.trim();
    if (!t) return;
    this.childLines.push(t);
    if (answers) this.waitingForChild = false;
  }

  flag(words: string): void {
    this.flags.push({ kind: "disclosure", words, at: this.now() - this.startedAt });
  }

  tally(): SkillTally {
    const t = emptyTally();
    for (const r of this.records) {
      const k = t[r.skill];
      k.asked++;
      if (r.result === "got-it") k.gotIt++;
      else if (r.result === "with-hint") k.withHint++;
      else k.notYet++;
    }
    return t;
  }

  elapsedMs(): number {
    return this.now() - this.startedAt;
  }

  timeLeftMs(): number {
    return this.settings.lengthMin * 60_000 - this.elapsedMs();
  }

  canOfferAnother(): boolean {
    return this.timeLeftMs() >= OFFER_MARGIN_MS;
  }

  pastHardStop(): boolean {
    return this.elapsedMs() > (this.settings.lengthMin + HARD_STOP_EXTRA_MIN) * 60_000;
  }

  titleOf(s: LibStory): string {
    return this.lang === "hi" ? s.title_hi : s.title;
  }

  /** Every third part by default, every other part for Learning, never mid-story for Calm sleep. */
  private asksAfter(part: number, of: number): boolean {
    const p = this.settings.priorities;
    if (p.includes("calm") || part === of) return false;
    return part % (p.includes("learning") ? 2 : 3) === 0;
  }

  private partOut(): PartOut {
    const s = this.story!;
    const i = this.told_parts;
    this.told_parts++;
    this.lastPartAt = this.now();
    return {
      storyId: s.id,
      title: this.titleOf(s),
      part: i + 1,
      of: s.parts.length,
      text: s.parts[i],
      ...(s.note ? { note: s.note } : {}),
      isLast: i === s.parts.length - 1,
      askHere: (this.waitingForChild = this.asksAfter(i + 1, s.parts.length)),
      tally: this.tally(),
      timeLeftMin: Math.max(0, Math.round(this.timeLeftMs() / 60_000)),
    };
  }
}
