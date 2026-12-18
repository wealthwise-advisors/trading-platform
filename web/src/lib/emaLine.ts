/** An EMA line as its Inputs tab sets it (2026-12-18): length, source and offset. At the default length
 *  on closes the server's own series is drawn, so nothing moves until a setting is changed. */
import { runningEma } from "./cvdCluster"
import type { LineSet, Source } from "@/store/studySettingsStore"

interface Bar { o: number; h: number; l: number; c: number }

const PICK: Record<Source, (b: Bar) => number> = {
  close: (b) => b.c, open: (b) => b.o, high: (b) => b.h, low: (b) => b.l,
  hl2: (b) => (b.h + b.l) / 2, hlc3: (b) => (b.h + b.l + b.c) / 3, ohlc4: (b) => (b.o + b.h + b.l + b.c) / 4,
}

export function emaLine(bars: readonly Bar[], set: LineSet, server: readonly (number | null)[] | undefined, defaultLength: number): (number | null)[] {
  const pick = PICK[set.source] ?? PICK.close   // an imported settings file may name no real source
  const own = set.length === defaultLength && pick === PICK.close && server?.length === bars.length
  const base: (number | null)[] = own ? [...server] : runningEma(bars.map(pick), Math.max(1, set.length), () => false)
  // Offset moves the line right by that many candles (left when negative), as TradingView does.
  const k = Math.trunc(set.offset)
  return base.map((_, i) => base[i - k] ?? null)
}
