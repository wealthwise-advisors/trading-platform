/**
 * Which wheel events zoom the chart (user, 2026-12-14: "sometimes it zooms by itself" -- a light
 * brush on a laptop touchpad sent a few 4 px wheel events and each one zoomed). A mouse wheel
 * notch (~100 px) or a touchpad pinch (ctrlKey) zooms at once; touchpad scrolls zoom once they add
 * up past DEAD_PX within one gesture; a sideways swipe never zooms.
 */
export const DEAD_PX = 40
export const GESTURE_GAP_MS = 300

export type WheelGate = { acc: number; lastT: number; open: boolean }

export const newWheelGate = (): WheelGate => ({ acc: 0, lastT: -Infinity, open: false })

export function passesWheel(g: WheelGate, now: number, dx: number, dy: number, ctrl: boolean): boolean {
  if (now - g.lastT > GESTURE_GAP_MS) { g.acc = 0; g.open = false }   // a new gesture
  g.lastT = now
  if (ctrl) return true                                              // pinch zoom
  if (Math.abs(dx) > Math.abs(dy)) return false                      // a sideways swipe
  g.acc += dy
  if (!g.open && Math.abs(g.acc) >= DEAD_PX) g.open = true
  return g.open
}
