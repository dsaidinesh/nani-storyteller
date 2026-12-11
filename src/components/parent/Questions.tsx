"use client";

// Screens 1-4: one question each. The parent taps an answer, then Continue (no extra confirm step).
import { useState, type ReactNode } from "react";
import { ageDraft, suggestedLength } from "@/lib/parent/parse";
import { cleanChildName, isChildAge, LIVE_LANGS } from "@/lib/story/settings";
import { langName, priorityDesc, priorityName, t, type UiLang } from "@/lib/parent/strings";
import type { ParentSettings, Priority, StoryLang } from "@/lib/types";
import { BackIcon, Chip, Note, ProgressDots, PButton, TickIcon } from "./ui";

export type QuestionProps = {
  ui: UiLang;
  /** What we know so far for this question: saved, or pre-filled by an earlier sentence. */
  draft: Partial<ParentSettings>;
  onConfirm: (fields: Partial<ParentSettings>) => void;
  onBack: () => void;
};

/** Only the languages live sessions run in (Hindi and Telugu are paused). */
const LANGS: StoryLang[] = ["hi", "en", "te"].filter((l) => LIVE_LANGS.includes(l as StoryLang)) as StoryLang[];
const AGES = [8, 9, 10, 11, 12];
const LENGTHS = [5, 10, 15] as const;
const PRIORITIES: Priority[] = ["calm", "values", "learning"];

/** The frame every question shares: Back, "n of 4", the question, the choices, then Continue at the bottom. */
function Frame({
  ui,
  step,
  onBack,
  title,
  helper,
  children,
  canContinue,
  onContinue,
}: {
  ui: UiLang;
  step: number;
  onBack: () => void;
  title: string;
  helper?: string;
  children: ReactNode;
  canContinue: boolean;
  onContinue: () => void;
}) {
  return (
    <section className="flex flex-col gap-6" aria-labelledby={`q${step}`}>
      <div className="flex items-center justify-between">
        <button type="button" className="p-back" onClick={onBack}>
          <BackIcon />
          <span>{t(ui, "back")}</span>
        </button>
        <ProgressDots step={step} total={4} label={t(ui, "progress", { n: step, total: 4 })} />
      </div>
      <div className="flex flex-col gap-2">
        <h1 id={`q${step}`} className="p-question" tabIndex={-1}>
          {title}
        </h1>
        {helper ? <p className="p-helper">{helper}</p> : null}
      </div>
      {children}
      <div className="pt-2">
        <PButton label={t(ui, "continue")} wide isDisabled={!canContinue} onClick={() => canContinue && onContinue()} />
      </div>
    </section>
  );
}

/** Shown when a saved value can't be used (e.g. a saved age no child has). */
export type BoxNotice = "notChildAge" | null;

function BoxNote({ ui, notice }: { ui: UiLang; notice: BoxNotice }) {
  return notice ? <Note tone="warn">{t(ui, notice)}</Note> : null;
}

function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="p-group" role="group" aria-label={label}>
      <p className="p-group-label" aria-hidden="true">
        {label}
      </p>
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
}

// ---- Screen 1: languages ------------------------------------------------------

/** One language per session: the summary line names only the story language. */
export function confirmLangsText(ui: UiLang, main: StoryLang): string {
  return t(ui, "confirmLangsOnly", { main: langName(ui, main) });
}

export function LanguagesScreen(p: QuestionProps) {
  const { ui } = p;
  // Hindi and Telugu are paused: a saved choice of either becomes English.
  const live = (l: StoryLang): StoryLang => (LIVE_LANGS.includes(l) ? l : "en");
  const [main, setMain] = useState<StoryLang | undefined>(p.draft.mainLang ? live(p.draft.mainLang) : undefined);

  return (
    <Frame
      ui={ui}
      step={1}
      onBack={p.onBack}
      title={t(ui, "q1")}
      helper={t(ui, "q1Helper")}
      canContinue={Boolean(main)}
      onContinue={() => main && p.onConfirm({ mainLang: main, alsoFine: [] })}
    >
      <ChipGroup label={t(ui, "mainGroup")}>
        {LANGS.map((l) => (
          <Chip key={l} label={langName(ui, l)} selected={main === l} onClick={() => setMain(l)} />
        ))}
      </ChipGroup>
    </Frame>
  );
}

// ---- Screen 2: the child (name + age) -----------------------------------------

export function AgeScreen(p: QuestionProps) {
  const { ui } = p;
  // A saved age no child has is never offered: ask for the child's age instead.
  const { initial, notice } = ageDraft(p.draft.age);
  const [age, setAge] = useState<number | undefined>(isChildAge(initial) ? initial : undefined);
  const [name, setName] = useState(p.draft.childName ?? "");
  const childName = cleanChildName(name);
  const nameBad = name.trim() !== "" && !childName;
  const ready = isChildAge(age) && Boolean(childName);

  return (
    <Frame
      ui={ui}
      step={2}
      onBack={p.onBack}
      title={t(ui, "q2")}
      helper={t(ui, "q2Helper")}
      canContinue={ready}
      onContinue={() => isChildAge(age) && childName && p.onConfirm({ age, ageBand: age <= 9 ? "8-9" : "10-12", childName })}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="child-name" className="p-group-label">
          {t(ui, "childNameLabel")}
        </label>
        <div className="p-answer">
          <input
            id="child-name"
            className="p-textarea"
            value={name}
            maxLength={30}
            required
            aria-invalid={nameBad || undefined}
            placeholder={t(ui, "childNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
            enterKeyHint="done"
            autoComplete="off"
            autoCapitalize="words"
            spellCheck={false}
          />
        </div>
        {nameBad ? <Note tone="warn">{t(ui, "childNameBad")}</Note> : <p className="p-small">{t(ui, "childNameHelper")}</p>}
      </div>
      <BoxNote ui={ui} notice={notice === "notChildAge" ? notice : null} />
      <ChipGroup label={t(ui, "ageGroup")}>
        {AGES.map((n) => (
          <Chip key={n} label={String(n)} ariaLabel={t(ui, "ageChipLabel", { n })} selected={age === n} onClick={() => setAge(n)} />
        ))}
      </ChipGroup>
    </Frame>
  );
}

// ---- Screen 3: what matters most ---------------------------------------------

export function PrioritiesScreen(p: QuestionProps) {
  const { ui } = p;
  const [picked, setPicked] = useState<Priority[]>(p.draft.priorities ?? []);
  const [full, setFull] = useState(false);

  const toggle = (x: Priority) => {
    if (picked.includes(x)) {
      setFull(false);
      setPicked(picked.filter((y) => y !== x));
    } else if (picked.length >= 2) setFull(true);
    else setPicked([...picked, x]);
  };

  return (
    <Frame
      ui={ui}
      step={3}
      onBack={p.onBack}
      title={t(ui, "q3")}
      helper={t(ui, "q3Helper")}
      canContinue={picked.length > 0}
      onContinue={() => picked.length && p.onConfirm({ priorities: picked })}
    >
      <div className="flex flex-col gap-3" role="group" aria-label={t(ui, "q3")}>
        {PRIORITIES.map((x) => {
          const on = picked.includes(x);
          return (
            <button key={x} type="button" className="p-tile" data-selected={on || undefined} aria-pressed={on} onClick={() => toggle(x)}>
              <span className="p-tile-check" aria-hidden="true">
                {on ? <TickIcon /> : null}
              </span>
              <span className="flex flex-col gap-1 text-left">
                <span className="p-tile-title">{priorityName(ui, x)}</span>
                <span className="p-tile-desc">{priorityDesc(ui, x)}</span>
              </span>
            </button>
          );
        })}
      </div>
      {full ? <Note tone="info">{t(ui, "maxTwo")}</Note> : null}
    </Frame>
  );
}

// ---- Screen 4: story length ---------------------------------------------------

export function LengthScreen(p: QuestionProps) {
  const { ui } = p;
  const suggested = suggestedLength(p.draft.age);
  const [len, setLen] = useState<5 | 10 | 15 | undefined>(p.draft.lengthMin ?? suggested);

  return (
    <Frame
      ui={ui}
      step={4}
      onBack={p.onBack}
      title={t(ui, "q4")}
      helper={t(ui, "q4Helper")}
      canContinue={Boolean(len)}
      onContinue={() => len && p.onConfirm({ lengthMin: len })}
    >
      <ChipGroup label={t(ui, "orTap")}>
        {LENGTHS.map((n) => (
          <Chip
            key={n}
            label={t(ui, "minutes", { n })}
            selected={len === n}
            badge={n === suggested ? t(ui, "suggested") : undefined}
            onClick={() => setLen(n)}
          />
        ))}
      </ChipGroup>
    </Frame>
  );
}
