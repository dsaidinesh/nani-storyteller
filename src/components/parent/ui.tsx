"use client";

// Small building blocks for the parent screens (light theme: cream, indigo ink, gold).
import { Button } from "@astryxdesign/core/Button";
import type { ReactNode } from "react";

type Tone = "primary" | "secondary" | "quiet" | "danger";

const TONE: Record<Tone, string> = {
  primary: "p-btn p-btn-primary",
  secondary: "p-btn p-btn-secondary",
  quiet: "p-btn p-btn-quiet",
  danger: "p-btn p-btn-danger",
};

export function PButton({
  label,
  onClick,
  tone = "primary",
  icon,
  wide = false,
  isDisabled,
  isLoading,
  ariaLabel,
  className = "",
}: {
  label: string;
  onClick?: () => void;
  tone?: Tone;
  icon?: ReactNode;
  wide?: boolean;
  isDisabled?: boolean;
  isLoading?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <Button
      label={label}
      aria-label={ariaLabel}
      variant={tone === "primary" ? "primary" : "secondary"}
      size="lg"
      icon={icon}
      isDisabled={isDisabled}
      isLoading={isLoading}
      onClick={onClick}
      width={wide ? "100%" : undefined}
      className={`${TONE[tone]} ${className}`}
    />
  );
}

/** A tappable answer. Selected state shows a tick and the word, not only colour. */
export function Chip({
  label,
  selected,
  onClick,
  highlight,
  badge,
  ariaLabel,
  disabled,
  lang,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  highlight?: boolean;
  badge?: string;
  ariaLabel?: string;
  disabled?: boolean;
  lang?: string;
}) {
  return (
    <button
      type="button"
      className="p-chip"
      data-selected={selected || undefined}
      data-highlight={highlight || undefined}
      aria-pressed={selected}
      aria-label={ariaLabel}
      disabled={disabled}
      lang={lang}
      onClick={onClick}
    >
      {selected ? (
        <span className="p-chip-tick" aria-hidden="true">
          <TickIcon />
        </span>
      ) : null}
      <span>{label}</span>
      {badge ? <span className="p-chip-badge">{badge}</span> : null}
    </button>
  );
}

export function TickIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function CrossIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function InfoIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.6v.2" />
    </svg>
  );
}

export function MicIcon({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" stroke="none" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}

export function SpeakerIcon({ className = "size-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}

export function BackIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 6l-6 6 6 6" />
    </svg>
  );
}

/** A message with an icon, so the state never relies on colour alone. */
export function Note({ tone, children, live = true }: { tone: "info" | "ok" | "warn"; children: ReactNode; live?: boolean }) {
  return (
    <div className="p-note" data-tone={tone} role={live ? "status" : undefined}>
      <span className="p-note-icon">
        {tone === "ok" ? <TickIcon /> : tone === "warn" ? <InfoIcon /> : <InfoIcon />}
      </span>
      <div>{children}</div>
    </div>
  );
}

/** "1 of 4" with four dots; the text carries the meaning, the dots echo it. */
export function ProgressDots({ step, total, label }: { step: number; total: number; label: string }) {
  return (
    <div className="flex items-center gap-3" role="group" aria-label={label}>
      <div className="flex gap-1.5" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className="p-dot" data-state={i + 1 < step ? "done" : i + 1 === step ? "now" : "todo"} />
        ))}
      </div>
      <span className="p-progress-text" aria-hidden="true">
        {label}
      </span>
    </div>
  );
}
