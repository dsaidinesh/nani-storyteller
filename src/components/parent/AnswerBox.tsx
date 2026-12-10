"use client";

// The answer box every question shares: the parent types (or pastes) the answer.
import { useId, useState, type KeyboardEvent } from "react";
import { t, type UiLang } from "@/lib/parent/strings";
import { Note, PButton } from "./ui";

export type BoxNotice = "notUnderstood" | "whichMain" | "notChildAge" | null;

export function AnswerBox({
  ui,
  placeholder,
  onAnswer,
  notice,
}: {
  ui: UiLang;
  placeholder: string;
  /** Called with whatever the parent typed or pasted (phone keyboards' own dictation works here too). */
  onAnswer: (text: string) => void;
  notice: BoxNotice;
}) {
  const [text, setText] = useState("");
  const id = useId();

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
      </div>
      {text.trim() ? <PButton label={t(ui, "submitAnswer")} tone="secondary" wide onClick={() => submit()} /> : null}
      {notice ? (
        <Note tone={notice === "whichMain" ? "info" : "warn"}>{t(ui, notice)}</Note>
      ) : null}
    </div>
  );
}
