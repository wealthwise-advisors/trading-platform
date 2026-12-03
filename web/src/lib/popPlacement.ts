/** Where a small pop-up opens: the ⓘ panels (components/ui/info-dot.tsx). */

const GAP = 7   // px between the dot and its panel, as .info-pop's top / bottom

/** Open above the dot when the panel would run past what is visible below it (a card that clips
 *  its overflow, or the window) and fits above (2026-12-03: on the start console only 10 px of
 *  the panel showed, an empty-looking box). Cut off both ways it stays below. */
export function opensUp(a: { dotTop: number; dotBottom: number; panelHeight: number },
                        clip: { top: number; bottom: number }): boolean {
  const fitsBelow = a.dotBottom + GAP + a.panelHeight <= clip.bottom
  const fitsAbove = a.dotTop - GAP - a.panelHeight >= clip.top
  return !fitsBelow && fitsAbove
}
