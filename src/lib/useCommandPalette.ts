import { useCallback, useState } from "react";
import type { PaletteMode } from "./actions.ts";
import { paletteOpenQuery } from "./paletteSeed.ts";

export function useCommandPalette() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteMode, setPaletteMode] = useState<PaletteMode>("all");
  // herdr's keys hand an event as the first argument, which is no query (paletteOpenQuery) and no mode
  const openPalette = useCallback((query?: unknown, mode?: unknown) => { setPaletteQuery(paletteOpenQuery(query)); setPaletteMode(mode === "sessions" ? "sessions" : "all"); setPaletteOpen(true); }, []);
  return { paletteOpen, paletteQuery, paletteMode, openPalette, setPaletteOpen };
}
