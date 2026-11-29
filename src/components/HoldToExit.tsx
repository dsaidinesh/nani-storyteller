"use client";

// The small moon in the child screen's corner: press and hold 3 s to return to parent home.
// A ring fills while holding; letting go early cancels.
import { useEffect, useRef, useState } from "react";

const HOLD_MS = 3000;
const R = 20;
const C = 2 * Math.PI * R;

export function HoldToExit({ label, onExit }: { label: string; onExit: () => void }) {
  const [progress, setProgress] = useState(0);
  const holding = useRef(false);
  const raf = useRef<number | null>(null);

  const cancel = () => {
    holding.current = false;
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setProgress(0);
  };

  const begin = () => {
    if (holding.current) return;
    holding.current = true;
    let t0: number | null = null;
    const step = (now: number) => {
      if (!holding.current) return;
      t0 ??= now;
      const p = Math.min(1, (now - t0) / HOLD_MS);
      setProgress(p);
      if (p >= 1) {
        cancel();
        onExit();
        return;
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };

  useEffect(() => () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
  }, []);

  const seconds = Math.ceil(((1 - progress) * HOLD_MS) / 1000);

  return (
    <button
      type="button"
      className="hold-exit"
      aria-label={label}
      data-holding={progress > 0 || undefined}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        begin();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          begin();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") cancel();
      }}
      onBlur={cancel}
    >
      <svg viewBox="0 0 48 48" className="size-12" aria-hidden="true">
        <circle cx="24" cy="24" r={R} fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" />
        <circle
          cx="24"
          cy="24"
          r={R}
          fill="none"
          stroke="var(--night-gold, #F3C969)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={C}
          strokeDashoffset={C * (1 - progress)}
          transform="rotate(-90 24 24)"
        />
        {/* crescent moon */}
        <path d="M27.5 15.5a9 9 0 1 0 5 15.6 7.2 7.2 0 0 1-5-15.6z" fill="currentColor" fillOpacity="0.75" />
      </svg>
      {progress > 0 ? (
        <span className="hold-exit-count" aria-live="polite">
          {seconds}
        </span>
      ) : null}
    </button>
  );
}
