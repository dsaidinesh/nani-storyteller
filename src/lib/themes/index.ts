import type { Theme } from "@/lib/types";
import elephantRiver from "./elephant-river.json";
import cleverCrow from "./clever-crow.json";
import monkeyCrocodile from "./monkey-crocodile.json";
import lostKite from "./lost-kite.json";
import sweetsThief from "./sweets-thief.json";

const THEMES = [
  elephantRiver,
  cleverCrow,
  monkeyCrocodile,
  lostKite,
  sweetsThief,
] as Theme[];

export function listThemes(): Theme[] {
  return THEMES;
}

export function getTheme(id: string): Theme | undefined {
  return THEMES.find((t) => t.id === id);
}

/** Case-insensitive substring match of theme keywords against the transcript. */
export function matchTheme(transcript: string): Theme | undefined {
  const text = transcript.toLowerCase();
  return THEMES.find((t) =>
    t.keywords.some((k) => text.includes(k.toLowerCase())),
  );
}
