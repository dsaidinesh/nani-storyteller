"use client";

// Screens 1-4: one question each, answered by box, mic or chips, then confirmed.
import { useState, type ReactNode } from "react";
import { ageAnswer, ageDraft, parseSetupAnswer, suggestedLength, type ParsedSetup, type ParseHint } from "@/lib/parent/parse";
import { isChildAge } from "@/lib/story/settings";
import { langName, priorityDesc, priorityName, t, type UiLang } from "@/lib/parent/strings";
import type { ParentSettings, Priority, StoryLang } from "@/lib/types";
import { AnswerBox, type BoxNotice, type Mic } from "./AnswerBox";
import { BackIcon, Chip, Note, ProgressDots, PButton, TickIcon } from "./ui";

export type QuestionProps = {
  ui: UiLang;
  mic: Mic;
  /** What we know so far for this question: saved, or pre-filled by an earlier sentence. */
  draft: Partial<ParentSettings>;
  /** True when this screen's field came from an earlier sentence and still needs a Yes. */
  prefilled: boolean;
  /** Fields a sentence answered (for this and later screens). */
  onParsed: (p: ParsedSetup) => void;
  onConfirm: (fields: Partial<ParentSettings>) => void;
  onBack: () => void;
};

const LANGS: StoryLang[] = ["hi", "en"];
const AGES = [8, 9, 10, 11, 12];
const LENGTHS = [5, 10, 15] as const;
const PRIORITIES: Priority[] = ["calm", "values", "learning"];

/** The frame every question shares: Back, "n of 4", the question, then the answer or the confirmation. */
function Frame({
  ui,
  step,
  onBack,
  title,
  helper,
  children,
}: {
  ui: UiLang;
  step: number;
  onBack: () => void;
  title: string;
  helper?: string;
  children: ReactNode;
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
    </section>
  );
}

/** "We understood: …" with Yes / Change (or other actions, e.g. the age warning). */
function Confirm({
  ui,
  text,
  extra,
  onYes,
  onChange,
  actions,
}: {
  ui: UiLang;
  text: string;
  extra?: ReactNode;
  onYes: () => void;
  onChange: () => void;
  actions?: ReactNode;
}) {
  return (
    <div className="p-confirm" role="region" aria-live="polite" aria-label={t(ui, "weUnderstood")}>
      <p className="p-confirm-label">{t(ui, "weUnderstood")}</p>
      <p className="p-confirm-text">{text}</p>
      {extra}
      <div className="flex flex-col gap-3 pt-2">
        {actions ?? (
          <>
            <PButton label={t(ui, "yesRight")} icon={<TickIcon />} wide onClick={onYes} />
            <PButton label={t(ui, "change")} tone="secondary" wide onClick={onChange} />
          </>
        )}
      </div>
    </div>
  );
}

/** Shared ask/confirm state for one question. */
function useAsk<T>(initial: T | undefined, prefilled: boolean, initialNotice: BoxNotice = null) {
  const [value, setValue] = useState<T | undefined>(initial);
  const [confirming, setConfirming] = useState(prefilled && initial !== undefined);
  const [notice, setNotice] = useState<BoxNotice>(initialNotice);
  const [highlight, setHighlight] = useState(initialNotice !== null);
  return {
    value,
    setValue,
    confirming,
    notice,
    highlight,
    /** Show "We understood" for this value. */
    understood(v: T) {
      setValue(v);
      setNotice(null);
      setConfirming(true);
    },
    /** Nothing usable: say so and point at the chips. */
    miss(n: BoxNotice = "notUnderstood") {
      setNotice(n);
      setHighlight(true);
    },
    /** The mic gave no answer: say why (denied / unsupported show their own note) and point at the chips. */
    micProblem(problem: string) {
      const n = micNotice(problem);
      if (n) setNotice(n);
      setHighlight(true);
    },
    change() {
      setConfirming(false);
      setNotice(null);
      setHighlight(true);
    },
  };
}

function useAnswer(hint: ParseHint, onParsed: (p: ParsedSetup) => void) {
  return (text: string) => {
    const p = parseSetupAnswer(text, hint);
    onParsed(p);
    return p;
  };
}

function micNotice(problem: string): BoxNotice {
  if (problem === "silence") return "silence";
  if (problem === "lang") return "lang";
  if (problem === "error") return "error";
  return null; // denied / unsupported: the box shows its own note
}

// ---- Screen 1: languages ------------------------------------------------------

type Langs = { main?: StoryLang; also: StoryLang[] };

export function confirmLangsText(ui: UiLang, main: StoryLang, also: StoryLang[]): string {
  const others = also.filter((l) => l !== main);
  if (!others.length) return t(ui, "confirmLangsOnly", { main: langName(ui, main) });
  return t(ui, "confirmLangs", { main: langName(ui, main), also: others.map((l) => langName(ui, l)).join(", ") });
}

export function LanguagesScreen(p: QuestionProps) {
  const { ui } = p;
  const initial: Langs | undefined = p.draft.mainLang
    ? { main: p.draft.mainLang, also: p.draft.alsoFine ?? [] }
    : p.draft.alsoFine
      ? { also: p.draft.alsoFine }
      : undefined;
  const ask = useAsk<Langs>(initial, p.prefilled && Boolean(initial?.main));
  const v = ask.value ?? { also: [] };
  const parse = useAnswer("language", p.onParsed);
  const [mainHighlight, setMainHighlight] = useState(false);

  const onAnswer = (text: string) => {
    const r = parse(text);
    if (r.mainLang) ask.understood({ main: r.mainLang, also: r.alsoFine ?? [] });
    else if (r.mainUnclear) {
      ask.setValue({ also: r.alsoFine ?? [] });
      setMainHighlight(true);
      ask.miss("whichMain");
    } else ask.miss();
  };

  const setMain = (l: StoryLang) => ask.setValue({ main: l, also: v.also.filter((x) => x !== l) });
  const toggleAlso = (l: StoryLang) =>
    ask.setValue({ ...v, also: v.also.includes(l) ? v.also.filter((x) => x !== l) : [...v.also, l] });

  return (
    <Frame ui={ui} step={1} onBack={p.onBack} title={t(ui, "q1")} helper={t(ui, "q1Helper")}>
      {ask.confirming && v.main ? (
        <Confirm
          ui={ui}
          text={confirmLangsText(ui, v.main, v.also)}
          onYes={() => p.onConfirm({ mainLang: v.main, alsoFine: v.also.filter((l) => l !== v.main) })}
          onChange={ask.change}
        />
      ) : (
        <>
          <AnswerBox
            ui={ui}
            placeholder={t(ui, "q1Placeholder")}
            mic={p.mic}
            onAnswer={onAnswer}
            onMicProblem={ask.micProblem}
            notice={ask.notice}
          />
          <ChipGroup label={t(ui, "mainGroup")} highlight={ask.highlight || mainHighlight}>
            {LANGS.map((l) => (
              <Chip key={l} label={langName(ui, l)} selected={v.main === l} highlight={ask.highlight || mainHighlight} onClick={() => setMain(l)} />
            ))}
          </ChipGroup>
          <ChipGroup label={t(ui, "alsoGroup")} highlight={ask.highlight}>
            {LANGS.map((l) => (
              <Chip
                key={l}
                label={langName(ui, l)}
                selected={v.main === l || v.also.includes(l)}
                disabled={v.main === l}
                badge={v.main === l ? t(ui, "isMain") : undefined}
                highlight={ask.highlight}
                onClick={() => toggleAlso(l)}
              />
            ))}
          </ChipGroup>
          <PButton label={t(ui, "continue")} wide isDisabled={!v.main} onClick={() => v.main && ask.understood(v)} />
        </>
      )}
    </Frame>
  );
}

function ChipGroup({ label, highlight, children }: { label: string; highlight?: boolean; children: ReactNode }) {
  return (
    <div className="p-group" role="group" aria-label={label} data-highlight={highlight || undefined}>
      <p className="p-group-label" aria-hidden="true">
        {label}
      </p>
      <div className="flex flex-wrap gap-3">{children}</div>
    </div>
  );
}

// ---- Screen 2: age ------------------------------------------------------------

export function AgeScreen(p: QuestionProps) {
  const { ui } = p;
  // An earlier sentence ("she is 20") may have pre-filled an age no child has: never offer
  // to save it (the server would drop every setting), ask for the child's age instead.
  const { initial, notice } = ageDraft(p.draft.age);
  const ask = useAsk<number>(initial, p.prefilled, notice);
  const parse = useAnswer("age", p.onParsed);
  const age = ask.value;
  const outside = age !== undefined && (age < 8 || age > 12);

  const onAnswer = (text: string) => {
    const r = parse(text);
    const a = ageAnswer(r.age);
    if (a.ok) ask.understood(a.age);
    else ask.miss(a.notice);
  };
  const yes = () => isChildAge(age) && p.onConfirm({ age, ageBand: age <= 9 ? "8-9" : "10-12" });

  return (
    <Frame ui={ui} step={2} onBack={p.onBack} title={t(ui, "q2")} helper={t(ui, "q2Helper")}>
      {ask.confirming && age !== undefined ? (
        <Confirm
          ui={ui}
          text={t(ui, "confirmAge", { n: age })}
          onYes={yes}
          onChange={ask.change}
          extra={outside ? <Note tone="warn">{t(ui, "ageOutside")}</Note> : undefined}
          actions={
            outside ? (
              <>
                <PButton label={t(ui, "goBack")} wide onClick={ask.change} />
                <PButton label={t(ui, "continueAnyway")} tone="secondary" wide onClick={yes} />
              </>
            ) : undefined
          }
        />
      ) : (
        <>
          <AnswerBox ui={ui} placeholder={t(ui, "q2Placeholder")} mic={p.mic} onAnswer={onAnswer} onMicProblem={ask.micProblem} notice={ask.notice} />
          <ChipGroup label={t(ui, "orTap")} highlight={ask.highlight}>
            {AGES.map((n) => (
              <Chip
                key={n}
                label={String(n)}
                ariaLabel={t(ui, "ageChipLabel", { n })}
                selected={age === n}
                highlight={ask.highlight}
                onClick={() => ask.understood(n)}
              />
            ))}
          </ChipGroup>
        </>
      )}
    </Frame>
  );
}

// ---- Screen 3: what matters most ---------------------------------------------

export function PrioritiesScreen(p: QuestionProps) {
  const { ui } = p;
  const ask = useAsk<Priority[]>(p.draft.priorities, p.prefilled);
  const parse = useAnswer("priorities", p.onParsed);
  const picked = ask.value ?? [];
  const [full, setFull] = useState(false);
  const [defaulted, setDefaulted] = useState(false);

  const onAnswer = (text: string) => {
    const r = parse(text);
    if (r.priorities?.length) {
      setDefaulted(false);
      ask.understood(r.priorities);
    } else ask.miss();
  };
  const toggle = (x: Priority) => {
    if (picked.includes(x)) {
      setFull(false);
      ask.setValue(picked.filter((y) => y !== x));
    } else if (picked.length >= 2) setFull(true);
    else ask.setValue([...picked, x]);
  };
  const next = () => {
    setDefaulted(!picked.length);
    ask.understood(picked.length ? picked : ["calm"]);
  };
  const value = ask.value?.length ? ask.value : (["calm"] as Priority[]);

  return (
    <Frame ui={ui} step={3} onBack={p.onBack} title={t(ui, "q3")} helper={t(ui, "q3Helper")}>
      {ask.confirming ? (
        <Confirm
          ui={ui}
          text={t(ui, "confirmPriorities", { list: value.map((x) => priorityName(ui, x)).join(", ") })}
          extra={defaulted ? <Note tone="info">{t(ui, "defaultCalm")}</Note> : undefined}
          onYes={() => p.onConfirm({ priorities: value })}
          onChange={ask.change}
        />
      ) : (
        <>
          <AnswerBox ui={ui} placeholder={t(ui, "q3Placeholder")} mic={p.mic} onAnswer={onAnswer} onMicProblem={ask.micProblem} notice={ask.notice} />
          <div className="p-group" role="group" aria-label={t(ui, "orTap")} data-highlight={ask.highlight || undefined}>
            <p className="p-group-label" aria-hidden="true">
              {t(ui, "orTap")}
            </p>
            <div className="flex flex-col gap-3">
              {PRIORITIES.map((x) => {
                const on = picked.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    className="p-tile"
                    data-selected={on || undefined}
                    data-highlight={ask.highlight || undefined}
                    aria-pressed={on}
                    onClick={() => toggle(x)}
                  >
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
          </div>
          {full ? <Note tone="info">{t(ui, "maxTwo")}</Note> : null}
          <PButton label={t(ui, "continue")} wide onClick={next} />
        </>
      )}
    </Frame>
  );
}

// ---- Screen 4: story length ---------------------------------------------------

export function LengthScreen(p: QuestionProps) {
  const { ui } = p;
  const ask = useAsk<5 | 10 | 15>(p.draft.lengthMin, p.prefilled);
  const parse = useAnswer("length", p.onParsed);
  const suggested = suggestedLength(p.draft.age);
  const onAnswer = (text: string) => {
    const r = parse(text);
    if (r.lengthMin) ask.understood(r.lengthMin);
    else ask.miss();
  };
  const len = ask.value;

  return (
    <Frame ui={ui} step={4} onBack={p.onBack} title={t(ui, "q4")} helper={t(ui, "q4Helper")}>
      {ask.confirming && len ? (
        <Confirm ui={ui} text={t(ui, "confirmLength", { n: len })} onYes={() => p.onConfirm({ lengthMin: len })} onChange={ask.change} />
      ) : (
        <>
          <AnswerBox ui={ui} placeholder={t(ui, "q4Placeholder")} mic={p.mic} onAnswer={onAnswer} onMicProblem={ask.micProblem} notice={ask.notice} />
          <ChipGroup label={t(ui, "orTap")} highlight={ask.highlight}>
            {LENGTHS.map((n) => (
              <Chip
                key={n}
                label={t(ui, "minutes", { n })}
                selected={len === n}
                badge={n === suggested ? t(ui, "suggested") : undefined}
                highlight={ask.highlight}
                onClick={() => ask.understood(n)}
              />
            ))}
          </ChipGroup>
        </>
      )}
    </Frame>
  );
}

