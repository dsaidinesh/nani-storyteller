"use client";

// The parent's one-time setup (screens 0-5), the hand-off, and parent home.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NaniAvatar } from "@/components/NaniAvatar";
import { fetchTtsSample } from "@/lib/client/api";
import { acknowledgeFlags, loadPendingFlags } from "@/lib/client/liveRecap";
import { playClip, primeAudio, stopNani } from "@/lib/client/playback";
import {
  abortBrowserListen,
  browserListenDetailed,
  browserSpeak,
  canBrowserListen,
  isMicBlocked,
  stopBrowserListen,
} from "@/lib/client/speech";
import { isStoryTime, parseSetupAnswer, suggestedLength, type ParsedSetup } from "@/lib/parent/parse";
import { completeSettings, type ParentState, type SetupScreen } from "@/lib/parent/storage";
import { langName, priorityName, SAMPLE_LINES, speechTag, t, type UiLang } from "@/lib/parent/strings";
import type { ParentSettings, StoryLang } from "@/lib/types";
import { AgeScreen, confirmLangsText, LanguagesScreen, LengthScreen, PrioritiesScreen, type QuestionProps } from "./Questions";
import { CrossIcon, MicIcon, Note, PButton, SpeakerIcon, TickIcon } from "./ui";
import { useParentMic } from "./useParentMic";

export type ParentView = { kind: "setup"; screen: SetupScreen } | { kind: "home" } | { kind: "handoff" };

type Field = "languages" | "age" | "priorities" | "length";
const FIELD_SCREEN: Record<Field, SetupScreen> = { languages: 1, age: 2, priorities: 3, length: 4 };

function fieldsOf(p: Partial<ParentSettings>): Field[] {
  const out: Field[] = [];
  if (p.mainLang || p.alsoFine) out.push("languages");
  if (p.age !== undefined) out.push("age");
  if (p.priorities) out.push("priorities");
  if (p.lengthMin) out.push("length");
  return out;
}

/** The first question still unanswered, or the quick check. */
function firstMissing(s: Partial<ParentSettings>): SetupScreen {
  if (!s.mainLang || !s.alsoFine) return 1;
  if (s.age === undefined) return 2;
  if (!s.priorities?.length) return 3;
  if (!s.lengthMin) return 4;
  return 5;
}

export function initialView(state: ParentState | null): ParentView {
  if (!state) return { kind: "setup", screen: 0 };
  if (state.setupComplete) return { kind: "home" };
  const last = state.lastScreen;
  if (last === 5) return { kind: "setup", screen: firstMissing(state.settings) };
  return { kind: "setup", screen: last };
}

export function ParentFlow({
  state,
  onSave,
  onReset,
  onStartChild,
}: {
  state: ParentState;
  /** Persists the state (device only). */
  onSave: (s: ParentState) => void;
  /** Deletes everything saved on the device. */
  onReset: () => void;
  onStartChild: () => void;
}) {
  const ui = state.uiLang;
  const [view, setView] = useState<ParentView>(() => initialView(state));
  /** Answers from earlier sentences, waiting for their own screen's Yes. Never saved. */
  const [prefill, setPrefill] = useState<Partial<ParentSettings>>({});
  const [returnTo, setReturnTo] = useState<"review" | "home" | null>(null);
  const [recommended, setRecommended] = useState(false);
  const mic = useParentMic(ui);
  const mainRef = useRef<HTMLElement>(null);

  const viewKey = view.kind === "setup" ? `s${view.screen}` : view.kind;
  useEffect(() => {
    // Move focus to the new screen's heading so screen readers announce it.
    const h = mainRef.current?.querySelector<HTMLElement>("h1");
    h?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [viewKey]);

  useEffect(() => {
    mic.setSpeechLang(ui);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the UI language only
  }, [ui]);

  const save = (patch: Partial<ParentState>) => onSave({ ...state, ...patch });

  const go = (screen: SetupScreen) => {
    setView({ kind: "setup", screen });
    if (!state.setupComplete) save({ lastScreen: screen });
  };

  const onParsed = (p: ParsedSetup) => {
    const { mainUnclear: _unclear, ...fields } = p;
    void _unclear;
    setPrefill((old) => ({ ...old, ...fields }));
  };

  const confirm = (field: Field, fields: Partial<ParentSettings>) => {
    let settings = { ...state.settings, ...fields };
    // This field is settled; drop its pending pre-fill.
    setPrefill((old) => {
      const n = { ...old };
      if (field === "languages") {
        delete n.mainLang;
        delete n.alsoFine;
      }
      if (field === "age") {
        delete n.age;
        delete n.ageBand;
      }
      if (field === "priorities") delete n.priorities;
      if (field === "length") delete n.lengthMin;
      return n;
    });
    let next: SetupScreen = (FIELD_SCREEN[field] + 1) as SetupScreen;
    if (recommended && field === "age") {
      const main = ui;
      settings = {
        ...settings,
        mainLang: main,
        alsoFine: [],
        priorities: ["calm"],
        lengthMin: suggestedLength(settings.age),
      };
      setRecommended(false);
      next = 5;
    }
    if (returnTo === "home") {
      onSave({ ...state, settings });
      setReturnTo(null);
      setView({ kind: "home" });
      return;
    }
    if (returnTo === "review") {
      next = 5;
      setReturnTo(null);
    }
    onSave({ ...state, settings, lastScreen: state.setupComplete ? state.lastScreen : next });
    setView({ kind: "setup", screen: next });
  };

  const back = (screen: SetupScreen) => {
    if (returnTo === "home") {
      setReturnTo(null);
      setView({ kind: "home" });
      return;
    }
    if (returnTo === "review") {
      setReturnTo(null);
      go(5);
      return;
    }
    if (recommended && screen === 2) {
      setRecommended(false);
      go(0);
      return;
    }
    go((screen - 1) as SetupScreen);
  };

  const edit = (field: Field, from: "review" | "home") => {
    setReturnTo(from);
    setView({ kind: "setup", screen: FIELD_SCREEN[field] });
  };

  const questionProps = (field: Field): QuestionProps => {
    const pending = fieldsOf(prefill).includes(field);
    return {
      ui,
      mic,
      draft: { ...state.settings, ...prefill },
      prefilled: pending,
      onParsed,
      onConfirm: (f) => confirm(field, f),
      onBack: () => back(FIELD_SCREEN[field]),
    };
  };

  let body: ReactNode;
  if (view.kind === "home") {
    body = (
      <Home
        ui={ui}
        settings={state.settings}
        onEdit={(f) => edit(f, "home")}
        onStart={() => setView({ kind: "handoff" })}
        onSwitchLang={() => save({ uiLang: ui === "en" ? "hi" : "en" })}
        onDelete={() => {
          setPrefill({});
          onReset();
          setView({ kind: "setup", screen: 0 });
        }}
      />
    );
  } else if (view.kind === "handoff") {
    body = <Handoff ui={ui} onOpen={onStartChild} />;
  } else {
    const s = view.screen;
    body =
      s === 0 ? (
        <Welcome
          ui={ui}
          mic={mic}
          onPick={(lang) => {
            onSave({ ...state, uiLang: lang, lastScreen: 1 });
            setRecommended(false);
            setView({ kind: "setup", screen: 1 });
          }}
          onRecommended={() => {
            setRecommended(true);
            onSave({ ...state, lastScreen: 2 });
            setView({ kind: "setup", screen: 2 });
          }}

        />
      ) : s === 1 ? (
        <LanguagesScreen key={`1-${ui}`} {...questionProps("languages")} />
      ) : s === 2 ? (
        <AgeScreen key="2" {...questionProps("age")} />
      ) : s === 3 ? (
        <PrioritiesScreen key="3" {...questionProps("priorities")} />
      ) : s === 4 ? (
        <LengthScreen key="4" {...questionProps("length")} />
      ) : (
        <Review
          ui={ui}
          settings={state.settings}
          mic={mic}
          onBack={() => go(4)}
          onEdit={(f) => edit(f, "review")}
          onStart={() => {
            onSave({ ...state, setupComplete: true, lastScreen: 5 });
            setView({ kind: "handoff" });
          }}
        />
      );
  }

  return (
    <main ref={mainRef} className="parent min-h-dvh" lang={ui === "hi" ? "hi" : "en"}>
      <div key={viewKey} className="p-screen mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-10 pt-4">
        <Offline ui={ui} />
        {body}
      </div>
    </main>
  );
}

function Offline({ ui }: { ui: UiLang }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return offline ? (
    <div className="pb-4">
      <Note tone="warn">{t(ui, "offline")}</Note>
    </div>
  ) : null;
}

// ---- Screen 0 -------------------------------------------------------------------

function Welcome({
  ui,
  mic,
  onPick,
  onRecommended,
}: {
  ui: UiLang;
  mic: ReturnType<typeof useParentMic>;
  onPick: (l: UiLang) => void;
  onRecommended: () => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const say = async () => {
    const out = await mic.listen();
    if ("text" in out) {
      const lang = parseSetupAnswer(out.text, "language").mainLang;
      // The parent screens are English or Hindi; naming Telugu here keeps them in English.
      if (lang) onPick(lang === "hi" ? "hi" : "en");
      else setNotice(t(ui, "notUnderstood"));
    } else if (out.problem === "silence") setNotice(t(ui, "silence"));
    else if (out.problem === "error" || out.problem === "lang") setNotice(t(ui, "micError"));
  };
  return (
    <section className="flex flex-1 flex-col justify-center gap-8 py-6" aria-labelledby="welcome-title">
      <div className="flex flex-col items-center gap-3 text-center">
        <NaniAvatar size={150} mood="idle" />
        <h1 id="welcome-title" className="p-title" tabIndex={-1}>
          {t(ui, "welcomeTitle")}
        </h1>
      </div>
      <div className="flex flex-col gap-3">
        <p className="p-helper text-center" id="welcome-ask">
          {t(ui, "welcomeAsk")}
        </p>
        <div className="grid grid-cols-2 gap-3" role="group" aria-labelledby="welcome-ask">
          <button
            type="button"
            className="p-lang"
            lang="hi"
            aria-pressed={ui === "hi"}

            onClick={() => onPick("hi")}
          >
            हिन्दी
          </button>
          <button type="button" className="p-lang" lang="en" aria-pressed={ui === "en"} onClick={() => onPick("en")}>
            English
          </button>
        </div>
        {mic.supported && !mic.denied ? (
          <button
            type="button"
            className="p-say"
            data-listening={mic.listening || undefined}
            onClick={() => (mic.listening ? mic.stop() : void say())}
          >
            <MicIcon className="size-6" />
            <span>{mic.listening ? t(ui, "micListening") : `${t("hi", "micStart")} / ${t("en", "micStart")}`}</span>
          </button>
        ) : null}
        {notice ? <Note tone="warn">{notice}</Note> : null}
        <p className="p-body text-center">{t(ui, "welcomeLine")}</p>
      </div>
      <div className="flex flex-col items-center gap-1">
        <button type="button" className="p-link" onClick={onRecommended}>
          {t(ui, "useRecommended")}
        </button>
        <p className="p-small">{t(ui, "recommendedNote")}</p>
      </div>
    </section>
  );
}

// ---- Summary rows (quick check and home) -------------------------------------------

function SummaryCard({
  ui,
  settings,
  onEdit,
}: {
  ui: UiLang;
  settings: Partial<ParentSettings>;
  onEdit: (f: Field) => void;
}) {
  const rows: { field: Field; label: string; value: string }[] = [
    {
      field: "languages",
      label: t(ui, "rowLanguage"),
      value: settings.mainLang ? confirmLangsText(ui, settings.mainLang) : "—",
    },
    { field: "age", label: t(ui, "rowAge"), value: settings.age !== undefined ? t(ui, "confirmAge", { n: settings.age }) : "—" },
    {
      field: "priorities",
      label: t(ui, "rowPriorities"),
      value: settings.priorities?.length ? settings.priorities.map((p) => priorityName(ui, p)).join(", ") : "—",
    },
    { field: "length", label: t(ui, "rowLength"), value: settings.lengthMin ? t(ui, "minutes", { n: settings.lengthMin }) : "—" },
  ];
  return (
    <dl className="p-card divide-y divide-[var(--p-line)]">
      {rows.map((r) => (
        <div key={r.field} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <dt className="p-small">{r.label}</dt>
            <dd className="p-row-value">{r.value}</dd>
          </div>
          <button type="button" className="p-edit" aria-label={t(ui, "editLabel", { what: r.label })} onClick={() => onEdit(r.field)}>
            {t(ui, "edit")}
          </button>
        </div>
      ))}
    </dl>
  );
}

// ---- Screen 5 -------------------------------------------------------------------

type Check = { state: "idle" | "busy" | "ok" | "fail"; text?: string; other?: StoryLang };

async function hasVoice(tag: string): Promise<boolean> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  const synth = window.speechSynthesis;
  let voices = synth.getVoices();
  if (!voices.length) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 1200);
      synth.addEventListener(
        "voiceschanged",
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
    voices = synth.getVoices();
  }
  const base = tag.split("-")[0].toLowerCase();
  return voices.some((v) => v.lang.replace("_", "-").toLowerCase().startsWith(base));
}

function Review({
  ui,
  settings,
  mic,
  onBack,
  onEdit,
  onStart,
}: {
  ui: UiLang;
  settings: Partial<ParentSettings>;
  mic: ReturnType<typeof useParentMic>;
  onBack: () => void;
  onEdit: (f: Field) => void;
  onStart: () => void;
}) {
  const main: StoryLang = settings.mainLang ?? ui;
  const [hear, setHear] = useState<Check>({ state: "idle" });
  const [test, setTest] = useState<Check>({ state: "idle" });
  const ready = completeSettings(settings) !== null;

  useEffect(
    () => () => {
      // Leaving the quick check: drop a running mic test and the sample voice.
      abortBrowserListen();
      stopNani();
    },
    [],
  );

  // Must be called straight from the tap: everything before the first await
  // runs inside the user gesture, which iOS needs to unlock audio and speech.
  const playSample = async (lang: StoryLang) => {
    if (hear.state === "busy") return;
    primeAudio();
    setHear({ state: "busy" });
    const other: StoryLang = lang === "en" ? "hi" : "en";
    const blob = await fetchTtsSample(lang);
    if (blob && (await playClip(blob))) {
      setHear({ state: "ok", text: t(ui, "hearDone") });
      return;
    }
    if (!(await hasVoice(speechTag(lang)))) {
      setHear({ state: "fail", text: t(ui, "hearNoVoice", { lang: langName(ui, lang) }), other });
      return;
    }
    const spoken = await browserSpeak(SAMPLE_LINES[lang], speechTag(lang), { requireVoice: true });
    setHear(
      spoken
        ? { state: "ok", text: t(ui, "hearDone") }
        : { state: "fail", text: t(ui, "hearFailed", { lang: langName(ui, lang) }), other },
    );
  };

  const testMic = async () => {
    if (test.state === "busy") {
      stopBrowserListen();
      return;
    }
    if (!canBrowserListen()) {
      setTest({ state: "fail", text: t(ui, "micUnsupported") });
      return;
    }
    setTest({ state: "busy", text: t(ui, "testMicSay") });
    const res = await browserListenDetailed(speechTag(mic.speechLang));
    if (res.text) {
      const heard = t(ui, "heard", { text: res.text });
      setTest(isStoryTime(res.text) ? { state: "ok", text: `${heard}\n${t(ui, "micWorks")}` } : { state: "fail", text: `${heard}\n${t(ui, "micTips")}` });
    } else if (isMicBlocked(res.error)) setTest({ state: "fail", text: t(ui, "micDenied") });
    else setTest({ state: "fail", text: t(ui, "micHeardNothing") });
  };

  return (
    <section className="flex flex-col gap-6" aria-labelledby="review-title">
      <div className="flex items-center justify-between">
        <button type="button" className="p-back" onClick={onBack}>
          <BackArrow />
          <span>{t(ui, "back")}</span>
        </button>
      </div>
      <div className="flex flex-col gap-2">
        <h1 id="review-title" className="p-question" tabIndex={-1}>
          {t(ui, "reviewTitle")}
        </h1>
        <p className="p-helper">{t(ui, "reviewLine")}</p>
      </div>
      <SummaryCard ui={ui} settings={settings} onEdit={onEdit} />

      <div className="flex flex-col gap-3">
        <PButton
          label={hear.state === "busy" ? t(ui, "hearPlaying") : t(ui, "hearNarrator")}
          tone="secondary"
          wide
          icon={<SpeakerIcon />}
          isLoading={hear.state === "busy"}
          onClick={() => void playSample(main)}
        />
        <CheckResult check={hear}>
          {hear.other ? (
            <button type="button" className="p-link mt-1" onClick={() => void playSample(hear.other!)}>
              {t(ui, "hearOther", { lang: langName(ui, hear.other) })}
            </button>
          ) : null}
        </CheckResult>
        <PButton
          label={test.state === "busy" ? t(ui, "micListening") : t(ui, "testMic")}
          tone="secondary"
          wide
          icon={<MicIcon />}
          onClick={() => void testMic()}
        />
        <CheckResult check={test} />
      </div>

      <Privacy ui={ui} />
      <PButton label={t(ui, "start")} wide isDisabled={!ready} onClick={onStart} className="p-btn-xl" />
    </section>
  );
}

function BackArrow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 6l-6 6 6 6" />
    </svg>
  );
}

function CheckResult({ check, children }: { check: Check; children?: ReactNode }) {
  if (check.state === "idle" || !check.text) return null;
  const tone = check.state === "ok" ? "ok" : check.state === "busy" ? "info" : "warn";
  return (
    <div className="p-note" data-tone={tone} role="status">
      <span className="p-note-icon">
        {check.state === "ok" ? <TickIcon /> : check.state === "fail" ? <CrossIcon /> : <MicIcon className="size-5" />}
      </span>
      <div>
        {check.text.split("\n").map((line, i) => (
          <p key={i} className={i === 0 && check.text!.includes("\n") ? "font-semibold" : undefined}>
            {line}
          </p>
        ))}
        {children}
      </div>
    </div>
  );
}

function Privacy({ ui }: { ui: UiLang }) {
  return (
    <section className="p-privacy" aria-labelledby="privacy-title">
      <h2 id="privacy-title" className="p-privacy-title">
        {t(ui, "privacyTitle")}
      </h2>
      <ul className="flex flex-col gap-2">
        <li>{t(ui, "privacy1")}</li>
        <li>{t(ui, "privacy2")}</li>
        <li>{t(ui, "privacy3")}</li>
      </ul>
    </section>
  );
}

// ---- Hand-off and home ------------------------------------------------------------

function Handoff({ ui, onOpen }: { ui: UiLang; onOpen: () => void }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-8 text-center" aria-labelledby="handoff-title">
      <NaniAvatar size={170} mood="happy" />
      <h1 id="handoff-title" className="p-title" tabIndex={-1}>
        {t(ui, "handoff")}
      </h1>
      <p className="p-helper">{t(ui, "handoffHint")}</p>
      <PButton label={t(ui, "openNight")} wide onClick={onOpen} className="p-btn-xl" />
    </section>
  );
}

function Home({
  ui,
  settings,
  onEdit,
  onStart,
  onDelete,
  onSwitchLang,
}: {
  ui: UiLang;
  settings: Partial<ParentSettings>;
  onEdit: (f: Field) => void;
  onStart: () => void;
  onDelete: () => void;
  onSwitchLang: () => void;
}) {
  const [asking, setAsking] = useState(false);
  // Disclosure flags stay on the device until a parent reads them here (the child can't clear them).
  const [flags, setFlags] = useState(loadPendingFlags);
  return (
    <section className="flex flex-col gap-6" aria-labelledby="home-title">
      {flags.length > 0 ? (
        <div className="p-confirm" role="alert" aria-labelledby="flag-title">
          <p id="flag-title" className="p-body font-semibold">
            {t(ui, "flagTitle")}
          </p>
          <p className="p-body pt-2">{t(ui, "flagLine")}</p>
          {flags.map((f, i) => (
            <blockquote key={i} className="p-body border-l-4 pl-3 my-2">
              {f.words}
            </blockquote>
          ))}
          <p className="p-small pb-3">{t(ui, "flagAdvice")}</p>
          <PButton
            label={t(ui, "flagAck")}
            tone="secondary"
            wide
            onClick={() => {
              acknowledgeFlags();
              setFlags([]);
            }}
          />
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <NaniAvatar size={56} mood="idle" />
          <div>
            <h1 id="home-title" className="p-question" tabIndex={-1}>
              {t(ui, "homeTitle")}
            </h1>
            <p className="p-small">{t(ui, "homeLine")}</p>
          </div>
        </div>
      </div>
      <button type="button" className="p-link self-start" lang={ui === "en" ? "hi" : "en"} onClick={onSwitchLang}>
        {t(ui, "switchLang")}
      </button>
      <SummaryCard ui={ui} settings={settings} onEdit={onEdit} />
      <PButton label={t(ui, "startBedtime")} wide onClick={onStart} className="p-btn-xl" />
      <div className="pt-6">
        {asking ? (
          <div className="p-confirm" role="alertdialog" aria-labelledby="delete-q">
            <p id="delete-q" className="p-body font-semibold">
              {t(ui, "deleteConfirm")}
            </p>
            <div className="flex flex-col gap-3 pt-3">
              <PButton label={t(ui, "deleteYes")} tone="danger" wide onClick={onDelete} />
              <PButton label={t(ui, "deleteNo")} tone="secondary" wide onClick={() => setAsking(false)} />
            </div>
          </div>
        ) : (
          <PButton label={t(ui, "deleteAll")} tone="quiet" wide onClick={() => setAsking(true)} />
        )}
      </div>
    </section>
  );
}
