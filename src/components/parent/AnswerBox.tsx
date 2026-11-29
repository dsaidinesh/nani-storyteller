"use client";

// The answer box every question shares: type, paste, dictate (any app) or tap the mic.
import { useId, useState, type KeyboardEvent } from "react";
import { langName, t, type UiLang } from "@/lib/parent/strings";
import type { StoryLang } from "@/lib/types";
import { MicIcon, Note, PButton } from "./ui";
import type { MicOutcome, useParentMic } from "./useParentMic";

export type Mic = ReturnType<typeof useParentMic>;

export type BoxNotice = "notUnderstood" | "silence" | "whichMain" | "error" | "lang" | "notChildAge" | null;

export function AnswerBox({
  ui,
  placeholder,
  mic,
  onAnswer,
  onMicProblem,
  notice,
}: {
  ui: UiLang;
  placeholder: string;
  mic: Mic;
  /** Called with whatever the parent typed, pasted, dictated or said. */
  onAnswer: (text: string) => void;
  onMicProblem: (outcome: Exclude<MicOutcome, { text: string }>["problem"]) => void;
  notice: BoxNotice;
}) {
  const [text, setText] = useState("");
  const id = useId();
  const other: StoryLang = mic.speechLang === "en" ? "hi" : "en";

  const submit = (value = text) => {
    if (!value.trim()) return;
    onAnswer(value.trim());
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const speak = async () => {
    if (mic.listening) {
      mic.stop();
      return;
    }
    const out = await mic.listen();
    if ("text" in out) {
      setText(out.text);
      submit(out.text);
    } else onMicProblem(out.problem);
  };

  const showMic = mic.supported && !mic.denied;

  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={id} className="sr-only">
        {t(ui, "answerBoxLabel")}
      </label>
      <div className="p-answer">
        <textarea
          id={id}
          className="p-textarea"
          rows={2}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          enterKeyHint="done"
          autoComplete="off"
          spellCheck={false}
        />
        {showMic ? (
          <button
            type="button"
            className="p-mic"
            data-listening={mic.listening || undefined}
            aria-pressed={mic.listening}
            aria-label={mic.listening ? t(ui, "micListening") : t(ui, "micStart")}
            onClick={() => void speak()}
          >
            <MicIcon className="size-7" />
          </button>
        ) : null}
      </div>
      {mic.listening ? (
        <p className="p-listening" role="status">
          <span className="p-listening-dot" aria-hidden="true" /> {t(ui, "micListeningHint")}
        </p>
      ) : null}
      {text.trim() ? <PButton label={t(ui, "submitAnswer")} tone="secondary" wide onClick={() => submit()} /> : null}

      {mic.denied ? <Note tone="warn">{t(ui, "micDenied")}</Note> : null}
      {!mic.supported ? <Note tone="warn">{t(ui, "micUnsupported")}</Note> : null}
      {notice === "lang" ? (
        <Note tone="warn">
          <p>{t(ui, "micLangUnsupported", { lang: langName(ui, mic.speechLang) })}</p>
          <button type="button" className="p-link mt-1" onClick={() => mic.setSpeechLang(other)}>
            {t(ui, "micTryLang", { lang: langName(ui, other) })}
          </button>
        </Note>
      ) : notice ? (
        <Note tone={notice === "whichMain" ? "info" : "warn"}>{t(ui, notice === "error" ? "micError" : notice)}</Note>
      ) : null}
    </div>
  );
}
