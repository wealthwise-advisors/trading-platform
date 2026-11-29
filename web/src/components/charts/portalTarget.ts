/** Where a floating window mounts. In full screen the browser shows only the full-screen
 *  element, so a window on the page's body opens unseen (user, 2026-11-29: "the studies
 *  pull-down is not opening" in the chart's full screen). */
export function portalTarget(): Element {
  return document.fullscreenElement ?? document.body
}
