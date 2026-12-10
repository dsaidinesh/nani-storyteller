// Parent setup state, kept on this device only (localStorage "nani.parent.v1").
// Only confirmed answers are written: a field lands here after the parent's "Yes".
import { cleanChildName, isChildAge } from "@/lib/story/settings";
import type { UiLang } from "@/lib/parent/strings";
import type { AgeBand, ParentSettings, Priority, StoryLang } from "@/lib/types";

export const STORAGE_KEY = "nani.parent.v1";

/** 0 welcome, 1-4 questions, 5 quick check. */
export type SetupScreen = 0 | 1 | 2 | 3 | 4 | 5;

export type ParentState = {
  v: 1;
  uiLang: UiLang;
  /** Confirmed answers so far. */
  settings: Partial<ParentSettings>;
  setupComplete: boolean;
  lastScreen: SetupScreen;
};

const LANGS: StoryLang[] = ["en", "hi", "te"];
const PRIORITIES: Priority[] = ["calm", "values", "learning"];

function isLang(v: unknown): v is StoryLang {
  return LANGS.includes(v as StoryLang);
}

/** Keeps only well-formed fields of an untrusted settings object. */
export function cleanSettings(raw: unknown): Partial<ParentSettings> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<ParentSettings> = {};
  if (isLang(r.mainLang)) out.mainLang = r.mainLang;
  if (Array.isArray(r.alsoFine)) out.alsoFine = [...new Set(r.alsoFine.filter(isLang))];
  // Same bound as the server: one out-of-range age would make it drop all the settings.
  if (isChildAge(r.age)) out.age = r.age;
  if (r.ageBand === "8-9" || r.ageBand === "10-12") out.ageBand = r.ageBand as AgeBand;
  if (Array.isArray(r.priorities)) {
    const p = [...new Set(r.priorities.filter((x): x is Priority => PRIORITIES.includes(x as Priority)))].slice(0, 2);
    if (p.length) out.priorities = p;
  }
  if (r.lengthMin === 5 || r.lengthMin === 10 || r.lengthMin === 15) out.lengthMin = r.lengthMin;
  const childName = cleanChildName(r.childName);
  if (childName) out.childName = childName;
  return out;
}

/** The full settings object, or null if any field is still missing. */
export function completeSettings(s: Partial<ParentSettings>): ParentSettings | null {
  const { mainLang, alsoFine, age, ageBand, priorities, lengthMin } = s;
  if (!mainLang || !alsoFine || age === undefined || !ageBand || !priorities?.length || !lengthMin) return null;
  const childName = cleanChildName(s.childName);
  return {
    mainLang,
    alsoFine: alsoFine.filter((l) => l !== mainLang),
    age,
    ageBand,
    priorities,
    lengthMin,
    ...(childName ? { childName } : {}),
  };
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadParentState(): ParentState | null {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Record<string, unknown>;
    const settings = cleanSettings(p.settings);
    const last = typeof p.lastScreen === "number" && p.lastScreen >= 0 && p.lastScreen <= 5 ? p.lastScreen : 0;
    const setupComplete = p.setupComplete === true && completeSettings(settings) !== null;
    return {
      v: 1,
      uiLang: p.uiLang === "hi" ? "hi" : "en",
      settings,
      setupComplete,
      lastScreen: last as SetupScreen,
    };
  } catch {
    return null;
  }
}

export function saveParentState(state: ParentState): void {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode / storage full: the flow still works for this visit.
  }
}

export function clearParentState(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Settings to start a live session with (POST /api/livekit-token): only once setup is complete. */
export function savedSettingsForSession(): ParentSettings | null {
  const s = loadParentState();
  return s?.setupComplete ? completeSettings(s.settings) : null;
}
