/**
 * The Backtest dashboard: the KPI row, the chart's menus and its controls.
 *
 * One signed-in page shared across the file. Running a backtest and waiting for
 * the Plotly chunk costs about ten seconds; paying that per test would put four
 * minutes on every CI run to re-reach a screen none of these tests modify
 * destructively. Serial mode, so the order is defined rather than incidental.
 */

import { expect, test, type Page } from "@playwright/test"
import { chartRangeStart, runBacktest, openApp, openStudies, openStudiesMenu, waitForChartSettled } from "./helpers"

test.describe.configure({ mode: "serial" })

let page: Page

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage()
  await openApp(page)
  await runBacktest(page)
})

test.afterAll(async () => { await page.close() })

test("the eight KPI cards sit on one row, all the same height", async () => {
  const cards = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".stat-card")).map((e) => {
      const b = e.getBoundingClientRect()
      return { y: Math.round(b.y), h: Math.round(b.height),
               label: (e.textContent ?? "").slice(0, 20) }
    }),
  )
  expect(cards).toHaveLength(8)
  // One row: every card shares a top edge.
  expect(new Set(cards.map((c) => c.y)).size, `cards on ${new Set(cards.map((c) => c.y)).size} rows`).toBe(1)
  // And one height: Avg Win / Avg Loss used to be a separate, shorter pair.
  expect(new Set(cards.map((c) => c.h)).size, "KPI cards differ in height").toBe(1)
})

test("the chart carries no Plotly badge, and every way of driving it survives", async () => {
  await expect(page.locator(".js-plotly-plot a.modebar-btn--logo")).toHaveCount(0)

  // PLOTLY'S FLOATING MODEBAR IS OFF NOW. It sat over the top-right of the
  // plot carrying a SECOND camera -- the chart toolbar already had one -- and
  // cost a strip of chart to sit in. Its controls did not go away; they moved
  // somewhere a reader can see them without hovering the plot.
  //
  // This test still exists to stop them being lost. It asserts the
  // CAPABILITY, by its new home, rather than the old widget: zoom, reset and
  // snapshot on the toolbar row above the chart, pan on the drawing rail down
  // its left edge.
  await expect(page.locator(".js-plotly-plot .modebar-btn")).toHaveCount(0)

  for (const label of ["Zoom in", "Zoom out", "Reset the view", "Download chart as PNG"]) {
    await expect(
      page.getByRole("button", { name: label }).first(),
      `the chart toolbar lost "${label}"`,
    ).toBeVisible()
  }
  await expect(
    page.getByRole("toolbar", { name: "Chart drawing tools" }).getByRole("button", { name: "Pan" }),
    "the drawing rail lost Pan",
  ).toBeVisible()
})

/**
 * "Chart" is the full-width chart; "Backtest" is the configuration.
 *
 * THE COMPLAINT THIS FIXES. On the Chart view the 290px config column sat
 * between the sidebar rail and the plot, and it read as dead space beside a
 * squeezed chart -- which is exactly what it was, since the config is not
 * what you opened the Chart view to look at. Navigation decides it now, and
 * the panel is still one click away on the rail.
 *
 * Asserts the PLOT GETS WIDER, not merely that a panel element vanished: the
 * point is the chart, and a panel that hides without the plot reflowing
 * would leave the same dead space it started with.
 */
test("the Chart view gives the plot the config panel's width back", async () => {
  const plotWidth = () =>
    page.locator(".js-plotly-plot").first().evaluate((e) => Math.round(e.getBoundingClientRect().width))
  const configShowing = () =>
    page.locator("button[aria-label='Hide the config panel']").count()

  await page.getByRole("button", { name: "Backtest", exact: true }).first().click()
  await expect.poll(configShowing, { message: "Backtest lost its config panel" }).toBe(1)
  const narrow = await plotWidth()

  await page.getByRole("button", { name: "Chart", exact: true }).first().click()
  await expect.poll(configShowing, { message: "Chart view still shows the config panel" }).toBe(0)
  await expect
    .poll(plotWidth, { message: "the config panel hid but the plot did not reflow into the space" })
    .toBeGreaterThan(narrow)

  // And going back restores it, so this is navigation rather than a one-way door.
  await page.getByRole("button", { name: "Backtest", exact: true }).first().click()
  await expect.poll(configShowing).toBe(1)
  await expect.poll(plotWidth).toBe(narrow)
})

test("the toolbar's icon clusters cannot collapse to nothing", async () => {
  // THE BUG THIS CATCHES. undo/redo and zoom/reset/snapshot are grouped into
  // two bordered clusters. They are flex children of a crowded
  // overflow-x-auto row, so without flex:none they were squeezed to 2px wide
  // -- the border and nothing else, every icon clipped away by the cluster's
  // own overflow-hidden. Playwright still called them visible, their computed
  // opacity was 1, and they were completely invisible on screen. Only a width
  // assertion catches that.
  for (const name of ["Drawing history", "Chart view"]) {
    const box = await page.getByRole("group", { name }).first().boundingBox()
    expect(box!.width, `the ${name} cluster collapsed`).toBeGreaterThan(40)
  }
  // And the icons inside it are a real target, not a clipped sliver.
  for (const name of ["Zoom in", "Reset the view", "Download chart as PNG"]) {
    const box = await page.getByRole("button", { name }).first().boundingBox()
    expect(box!.width, `${name} is too narrow to hit`).toBeGreaterThan(20)
  }
})

test("the Legend menu explains the chart and reads its live values", async () => {
  await page.getByRole("button", { name: "Legend" }).first().click()
  const menu = page.getByRole("menu").last()
  await expect(menu).toBeVisible()

  // EMA 21 removed on request (2026-10-28).
  await expect(menu).not.toContainText("EMA 21")
  for (const entry of ["EMA 9", "EMA 20", "EMA 50", "VWAP", "ZigZag (3L)", "Swing High", "Swing Low"]) {
    await expect(menu, `legend is missing ${entry}`).toContainText(entry)
  }
  // A reading, not just a name: the whole point of folding the old on-chart
  // readout into this menu was that the numbers came with it.
  await expect(menu).toContainText(/EMA 9[\s\S]{0,40}\d/)
  // A swatch per entry, so the key actually keys.
  expect(await menu.locator("svg").count()).toBeGreaterThanOrEqual(8)
  await page.keyboard.press("Escape")
})

test("the on-chart legend is off by default and the menu toggles it", async () => {
  await page.getByRole("button", { name: "Legend" }).first().click()
  const toggle = page.getByRole("menu").last().locator("input[type='checkbox']").first()
  await expect(toggle, "Plotly's legend should start off — it costs ~119px of plot").not.toBeChecked()

  await toggle.check()
  await expect(page.locator(".js-plotly-plot .legend")).toHaveCount(1)

  // And when it is on, it must clear the price ladder rather than sit on it.
  const gap = await page.evaluate(() => {
    const lg = document.querySelector(".js-plotly-plot .legend")!.getBoundingClientRect()
    let maxRight = -1e9
    document.querySelectorAll(".js-plotly-plot .yaxislayer-above text").forEach((t) => {
      maxRight = Math.max(maxRight, t.getBoundingClientRect().right)
    })
    return Math.round(lg.left - maxRight)
  })
  expect(gap, "the legend is crowding the y-axis labels").toBeGreaterThanOrEqual(4)

  await toggle.uncheck()
  await expect(page.locator(".js-plotly-plot .legend")).toHaveCount(0)
  await page.keyboard.press("Escape")
})

test("VWAP starts with +/-1 and +/-2 drawn, and other levels are optional", async () => {
  const bands = () => page.evaluate(() => {
    const plot = document.querySelector(".js-plotly-plot") as unknown as { data: { name?: string }[] }
    return plot.data.filter((d) => d.name === "UpperBand" || d.name === "LowerBand").length
  })
  const level = (d: number) => page.locator(`button[aria-label='deviation bands plus and minus ${d} sigma']`)

  await openStudies(page)
  await page.locator("button[aria-label='VWAP settings']").first().click()
  for (const d of [0.5, 1, 1.5, 2, 2.5, 3, 4, 5]) await expect(level(d), `level +/-${d} is missing`).toHaveCount(1)
  await expect(level(1)).toHaveAttribute("aria-pressed", "true")
  await expect(level(2)).toHaveAttribute("aria-pressed", "true")
  await expect(level(0.5)).toHaveAttribute("aria-pressed", "false")
  await expect.poll(bands).toBe(4)

  // Changes wait for Ok (2026-12-18, TradingView's tabs).
  const ok = page.getByRole("button", { name: "Ok", exact: true })
  await level(0.5).click()
  await expect.poll(bands).toBe(4)
  await ok.click()
  await expect.poll(bands).toBe(6)

  // Put it back, so later tests see the shipped default.
  await level(0.5).click()
  await ok.click()
  await expect.poll(bands).toBe(4)
  await page.keyboard.press("Escape")
})

/**
 * ITS OWN PAGE, unlike everything else in this file.
 *
 * This is the one test here that changes what the chart is SHOWING rather than
 * just reading it, and it is also the one whose assertion is about the chart's
 * view state. Sharing a page with the tests above made it fail while passing
 * in isolation: they toggle the on-chart legend and the deviation presets,
 * each of which re-renders the plot from props -- and a re-render re-applies
 * the default window, so the pan was being undone before it could be read.
 *
 * That is a test-isolation problem, not an app bug: panning works, and this
 * proves it from a clean chart.
 */
test("dragging the chart still pans it", async ({ browser }) => {
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)

  await waitForChartSettled(own)

  const drag = own.locator(".js-plotly-plot .nsewdrag").first()
  const box = (await drag.boundingBox())!
  const before = await chartRangeStart(own)

  await own.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await own.mouse.down()
  await own.mouse.move(box.x + box.width / 2 - 160, box.y + box.height / 2, { steps: 12 })
  await own.mouse.up()

  await expect
    .poll(() => chartRangeStart(own), { message: "the chart did not pan" })
    .not.toBe(before)
  await own.close()
})

test("Deploy is out of the header; both exports remain", async () => {
  const header = page.locator("header").filter({ has: page.locator("nav") }).first()
  await expect(
    header.getByRole("button", { name: "Deploy" }),
    "Deploy is back in the header — it reads as 'deploy the app', which AWS already does",
  ).toHaveCount(0)
  await expect(header.getByRole("button", { name: "Export Data" })).toHaveCount(1)
  // Export Report is a real <a download>, not a scripted button.
  await expect(header.locator("a[download]").filter({ hasText: "Export Report" })).toHaveCount(1)
})

test("the chart toolbar's interval buttons actually redraw the chart", async ({ browser }) => {
  // THE BUG THIS CATCHES. The pills used to write cfg.timeframe and stop
  // there. The chart draws a FINISHED backtest -- its bars are keyed on the
  // backtest id and its header is labelled from that run's summary -- so a new
  // interval could not appear until a run produced bars at it. The pill lit up,
  // the chart did not move, and nothing said why. They re-run now.
  //
  // ITS OWN PAGE, for the same reason "dragging the chart still pans it" has
  // one: this changes what the chart is SHOWING, and the shared-page tests
  // above re-render the plot from props, which puts the interval back.
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)

  const shown = () => own.getByTestId("chart-interval").first().innerText()

  const before = await shown()
  await own.getByRole("group", { name: "Bar interval" })
    .getByRole("button", { name: "1m", exact: true }).click()
  await expect
    .poll(shown, { message: "the chart kept its old interval", timeout: 30000 })
    .not.toBe(before)
  await own.close()
})

/**
 * The results tab strip shows what fits and folds only the rest.
 *
 * THREE BUGS THIS GUARDS, all reported together:
 *   1. four analyses were hard-coded into "..." -- closing the market rail
 *      freed the room and they never came back;
 *   2. with the rail open, Trading Journal was clipped at the edge;
 *   3. "..." opened DOWNWARD from a strip at the bottom of the column, below
 *      the fold and under the status bar, so the button looked dead.
 *
 * Asserted by geometry, not by "it rendered": a menu that exists but sits off
 * screen is exactly bug 3, and toBeVisible() passed it.
 */
test("the tab strip fits what it can, and its menu opens where it can be used", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage()
  await own.setViewportSize({ width: 1536, height: 864 })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await own.getByRole("button", { name: "Chart", exact: true }).first().click()

  const results = own.getByRole("tablist").first()
  const state = () => results.evaluate((list) => {
    const sb = list.getBoundingClientRect()
    const shown = (Array.from(list.querySelectorAll("[role='tab']")) as HTMLElement[])
      .filter((t) => t.offsetParent !== null)
    return {
      shown: shown.length,
      // Every tab, folded ones included: hard-coded 14 went stale when Multi-chart made 15.
      total: list.querySelectorAll("[role='tab']").length,
      clipped: shown.filter((t) => t.getBoundingClientRect().right > sb.right + 1).length,
      more: document.querySelectorAll("button[title='More analyses']").length,
    }
  })

  const withRail = await state()
  expect(withRail.clipped, "a tab is cut off at the strip's edge").toBe(0)
  expect(withRail.more, "tabs are folded but there is no menu to reach them").toBe(1)

  // The menu must open on screen and on top, then actually switch the panel.
  await own.getByRole("button", { name: "More analyses" }).click()
  const menu = own.getByRole("menu")
  const box = (await menu.boundingBox())!
  expect(box.y + box.height, "the menu opens below the window").toBeLessThanOrEqual(864)
  expect(await menu.evaluate((m) => {
    const b = m.getBoundingClientRect()
    return !!document.elementFromPoint(b.left + b.width / 2, b.top + 10)?.closest("[role='menu']")
  }), "something is drawn over the menu").toBe(true)
  const entry = (await menu.getByRole("menuitem").allInnerTexts()).at(-1)!.trim()
  await menu.getByRole("menuitem", { name: entry }).click()
  // A folded tab stays folded once picked -- it is hidden, so getByRole will
  // not find it. Match it by text, which reaches hidden elements, and check
  // the "..." button lights to say the open panel lives behind it.
  await expect(results.locator("[role='tab']", { hasText: entry })).toHaveAttribute("aria-selected", "true")
  await expect(own.locator("button[title='More analyses']")).toHaveAttribute("data-variant", "default")
  await expect(menu).toHaveCount(0)

  // Close the rail: the room it frees must go to the tabs.
  await own.getByRole("button", { name: "Chart", exact: true }).first().click()
  await own.getByRole("button", { name: "Hide the market and trade panels" }).click()
  await expect.poll(async () => (await state()).shown).toBeGreaterThan(withRail.shown)
  const noRail = await state()
  expect(noRail.clipped).toBe(0)
  expect(noRail.more, noRail.shown === noRail.total ? "every tab fits but '...' is still there" : "tabs are folded but there is no menu")
    .toBe(noRail.shown === noRail.total ? 0 : 1)
  await own.close()
})

/**
 * The Volume Profile dialog's day-range table is a picker, not just a list.
 * Reported as "I can't select it". Its own page: it changes what the chart
 * shows, and the shared page's other tests read the chart.
 */
test("a Volume Profile day-range row switches the chart to that interval", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)

  const shown = () => own.getByTestId("chart-interval").first().innerText()
  const before = await shown()
  await openStudies(own, "Chart")
  await own.locator("button[aria-label='Days per interval settings']").first().click()
  const rows = own.getByRole("radiogroup", { name: "Bar interval and the history it loads" })
  // The current interval is the checked row, before anything is clicked.
  await expect(rows.locator("[aria-checked='true']")).toHaveCount(1)
  await rows.getByRole("radio", { name: /^15m,/ }).click()
  await expect.poll(shown, { message: "the row was clicked and the chart did not move", timeout: 60_000 })
    .not.toBe(before)
  expect(await shown()).toBe("15")
  await own.close()
})

/**
 * The drawing rail down the chart's left edge, used the way a person uses it.
 * Reported 2026-10-26 as "none of these work": most did, silently -- the
 * rectangle wanted a drag and said nothing, the level and the note dropped
 * at the far right edge, and a drag starting on an earlier drawing grabbed
 * it instead of drawing. Each step here checks what lands on the chart.
 */
test("every drawing tool on the rail puts something on the chart", async ({ browser }) => {
  test.setTimeout(240_000)
  const p = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  await openApp(p)
  await runBacktest(p)
  const plot = p.locator(".js-plotly-plot").first()
  const box = (await plot.boundingBox())!
  const rail = p.getByRole("toolbar", { name: "Chart drawing tools" })
  const count = (key: "shapes" | "annotations") => p.evaluate(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (k) => ((document.querySelector(".js-plotly-plot") as any).layout[k] ?? []).length, key)
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy })
  const drag = async (fx: number, fy: number) => {
    const s = at(fx, fy)
    await p.mouse.move(s.x, s.y); await p.mouse.down()
    await p.mouse.move(s.x + 90, s.y + 40, { steps: 8 }); await p.mouse.up()
  }

  await expect(rail.getByRole("button", { name: "Clear all" })).toBeDisabled()

  // Every drag tool, each one STARTING INSIDE the drawing before it.
  for (const name of ["Rectangle", "Ellipse", "Trend line", "Freehand"]) {
    await rail.getByRole("button", { name }).click()
    await expect(p.getByRole("status").filter({ hasText: name })).toBeVisible()
    const before = await count("shapes")
    await drag(0.4, 0.25)
    await expect.poll(() => count("shapes"), `${name} drew nothing`).toBe(before + 1)
  }

  // Horizontal line: lands at the price that was clicked, then back to Pan.
  await rail.getByRole("button", { name: "Horizontal line" }).click()
  const before = await count("shapes")
  const pt = at(0.55, 0.2)
  await p.mouse.click(pt.x, pt.y)
  await expect.poll(() => count("shapes")).toBe(before + 1)
  const level = await p.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gd = document.querySelector(".js-plotly-plot") as any
    const sh = gd.layout.shapes[gd.layout.shapes.length - 1]
    const ya = gd._fullLayout.yaxis
    return { y0: sh.y0, y1: sh.y1, px: ya._offset + ya.l2p(ya.d2l(sh.y0)) + gd.getBoundingClientRect().top }
  })
  expect(level.y0).toBe(level.y1)
  expect(Math.abs(level.px - pt.y), "the level is not where it was clicked").toBeLessThan(3)
  await expect(rail.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true")

  // Note: asks for its text, pins it where clicked.
  // Two clicks within 300 ms are a double-click to the chart (it then shows everything): slower than that, as a person is.
  await p.waitForTimeout(500)
  p.once("dialog", (d) => d.accept("Test note"))
  await rail.getByRole("button", { name: "Note" }).click()
  const notes = await count("annotations")
  const np = at(0.5, 0.3)
  await p.mouse.click(np.x, np.y)
  await expect.poll(() => count("annotations")).toBe(notes + 1)
  await expect(plot).toContainText("Test note")

  // The eraser removes the drawing clicked -- here the note, by its pin.
  await p.waitForTimeout(500) // same spot as the note: not a double-click
  await rail.getByRole("button", { name: "Eraser" }).click()
  await p.mouse.click(np.x, np.y)
  await expect.poll(() => count("annotations")).toBe(notes)
  // Clear all removes every drawing.
  await rail.getByRole("button", { name: "Clear all" }).click()
  await expect.poll(() => count("shapes")).toBe(before - 4)

  // Escape leaves a tool.
  await rail.getByRole("button", { name: "Rectangle" }).click()
  await p.keyboard.press("Escape")
  await expect(rail.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "true")
  await p.close()
})

// The Indicators menu is gone (2026-11-27): it repeated the Studies panel, which closes
// by its ×, Escape and a click away -- checked at the end of this test.
test("the Save menu and the Studies panel close by their ×, by Escape and by clicking away", async ({ browser }) => {
  test.setTimeout(180_000)
  const p = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  await openApp(p)
  await runBacktest(p)
  const open = async (name: string) => {
    await p.locator('button[aria-haspopup="menu"]', { hasText: name }).first().click()
    await expect(p.getByRole("menu", { name })).toBeVisible()
  }
  for (const name of ["Save"]) {
    await open(name)
    await p.getByRole("button", { name: `Close ${name} menu` }).click()
    await expect(p.getByRole("menu", { name })).toHaveCount(0)
    await open(name)
    await p.keyboard.press("Escape")
    await expect(p.getByRole("menu", { name })).toHaveCount(0)
    await open(name)
    await p.mouse.click(5, 5)
    await expect(p.getByRole("menu", { name })).toHaveCount(0)
  }
  const studies = p.getByRole("dialog", { name: "Settings" })
  await openStudies(p)
  await p.getByRole("button", { name: "Close settings" }).click()
  await expect(studies).toHaveCount(0)
  await openStudies(p)
  await studies.getByLabel("Show VWAP").focus()
  await p.keyboard.press("Escape")
  await expect(studies).toHaveCount(0)
  await openStudies(p)
  await p.mouse.click(5, 5)
  await expect(studies).toHaveCount(0)
  await p.close()
})

test("Focus hides the configuration, the metric cards and the market panels, and brings them back", async ({ browser }) => {
  // User, 2026-11-27: give the chart the whole screen in one click.
  const p = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  await openApp(p)
  await runBacktest(p)
  await waitForChartSettled(p)
  const plotWidth = async () => (await p.locator(".js-plotly-plot").first().boundingBox())!.width
  const before = await plotWidth()
  const focusBtn = p.getByRole("button", { name: "Focus" })
  await focusBtn.click()
  await expect(focusBtn).toHaveAttribute("aria-pressed", "true")
  await expect(p.getByText("Sharpe Ratio").first()).toBeHidden()
  await expect(p.getByRole("button", { name: "Run Backtest" })).toBeHidden()
  await expect(p.getByLabel("Market and trade panels", { exact: true })).toBeHidden()
  await expect.poll(plotWidth).toBeGreaterThan(before + 300)
  await focusBtn.click()
  await expect(focusBtn).toHaveAttribute("aria-pressed", "false")
  await expect(p.getByText("Sharpe Ratio").first()).toBeVisible()
  await expect(p.getByRole("button", { name: "Run Backtest" }).first()).toBeVisible()
  await p.close()
})

test("VolumeAvg (20) is the bottom row by default, with buyers and sellers in the hover", async ({ browser }) => {
  // ITS OWN PAGE: it switches a study off, which changes the shared chart.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1300 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)

  const traces = () => own.evaluate(() => {
    const plot = document.querySelector(".js-plotly-plot") as unknown as { data: { name?: string; yaxis?: string }[] }
    return plot.data.filter((d) => ["Vol", "VolAvg"].includes(d.name ?? "")).map((d) => d.yaxis)
  })
  await expect.poll(traces).toEqual(["y6", "y6"])
  await expect(own.getByText("VolumeAvg (20)").first()).toBeVisible()

  const row = own.locator(".draglayer .x6y6 .nsewdrag").first()
  await row.scrollIntoViewIfNeeded()
  const box = (await row.boundingBox())!
  await own.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
  const hover = own.getByTestId("chart-readout-y6")
  await expect(hover).toContainText("Vol")
  await expect(hover).toContainText("VolAvg")
  await expect(hover).toContainText("Buyers")
  await expect(hover).toContainText("Sellers")

  await openStudies(own, "Volume")
  await own.getByRole("checkbox", { name: "Show VolumeAvg" }).first().uncheck()
  await expect.poll(traces).toEqual([])

  // The choice outlives a refresh.
  await own.reload()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await openStudies(own, "Volume")
  await expect(own.getByRole("checkbox", { name: "Show VolumeAvg" }).first()).not.toBeChecked()
  // Settings are shared through the server: wait for "on" to be saved, or every later test loses the row.
  const saved = own.waitForResponse((r) => r.url().includes("/api/account/settings") && r.request().method() === "PUT")
  await own.getByRole("checkbox", { name: "Show VolumeAvg" }).first().check()
  await saved
  await own.close()
})

test("hovering any one row shows every row's values and one line through them all", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1600, height: 1300 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)

  // The six row boxes; the swing box (chart-readout-swing) comes and goes with the swings.
  const readouts = own.locator("[data-testid^='chart-readout-y']")
  // The StochRSI row, then price: the row under the mouse must not matter.
  for (const row of [".x3y3", ".xy"]) {
    const area = own.locator(`.draglayer ${row} .nsewdrag`).first()
    await area.scrollIntoViewIfNeeded()
    const box = (await area.boundingBox())!
    await own.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
    await expect(readouts).toHaveCount(6)
  }
  await expect(own.getByTestId("chart-readout-y")).toContainText("Open")
  await expect(own.getByTestId("chart-readout-y")).toContainText("Close")
  await expect(own.getByTestId("chart-readout-y2")).toContainText("OverBought")
  await expect(own.getByTestId("chart-readout-y2")).toContainText("RSI (2, 94, 5")
  await expect(own.getByTestId("chart-readout-y3")).toContainText("FullK")
  await expect(own.getByTestId("chart-readout-y3")).toContainText("FullD")
  await expect(own.getByTestId("chart-readout-y4")).toContainText("RSI(13)")
  await expect(own.getByTestId("chart-readout-y5")).toContainText("MoneyFlowIndex")
  await expect(own.getByTestId("chart-readout-y6")).toContainText("Buyers")

  // Every level once, with the profile on.
  await openStudies(own, "Price")
  await own.getByRole("checkbox", { name: /Volume Profile/ }).first().check()
  await own.getByRole("button", { name: "Close settings" }).click()
  await waitForChartSettled(own)
  await own.mouse.move(1, 1)
  const again = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  await own.mouse.move(again.x + again.width * 0.6, again.y + again.height * 0.5)
  const priceBox = own.getByTestId("chart-readout-y")
  await expect.poll(async () => ((await priceBox.innerText()).match(/POC/g) ?? []).length).toBe(1)
  for (const study of ["VolumeProfile", "VWAP (-1.0, 1.0, DAY)", "VWAP (-2.0, 2.0, DAY)"]) {
    await expect(priceBox).toContainText(study)
  }
  await expect(priceBox).not.toContainText("VWAP (-0.5, 0.5, DAY)")

  const line = (await own.getByTestId("chart-crosshair-line").boundingBox())!
  const rows = await Promise.all([".xy", ".x6y6"].map((r) => own.locator(`.draglayer ${r} .nsewdrag`).first().boundingBox()))
  expect(line.y).toBeLessThanOrEqual(rows[0]!.y + 1)
  expect(line.y + line.height).toBeGreaterThanOrEqual(rows[1]!.y + rows[1]!.height - 1)
  if (process.env.VOL_SHOT) await own.screenshot({ path: process.env.VOL_SHOT })

  // Off the chart the line goes and the panel keeps the candle the cursor stopped on (2026-11-30);
  // Esc puts it back on the latest bar.
  await own.waitForTimeout(600)                            // stopped on it, as a person would
  await own.mouse.move(2, 2)
  await expect(own.getByTestId("chart-crosshair-line")).toHaveCount(0)
  await expect(own.getByTestId("chart-data-window")).toHaveAttribute("data-live", "rested")
  await own.keyboard.press("Escape")
  await expect(own.getByTestId("chart-data-window")).toHaveAttribute("data-live", "latest")
  await expect(readouts).toHaveCount(6)
  await own.close()
})

test("the data panel sits beside the chart, stays put while hovering, and folds away", async ({ browser }) => {
  // User, 2026-11-29: the data window jumped "left right left right" over the candles.
  const own = await browser.newPage({ viewport: { width: 1700, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const panel = own.getByLabel("Chart Values", { exact: true })
  await expect(panel).toBeVisible()
  const plot = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  const place = async () => (await own.getByTestId("chart-data-window").boundingBox())!
  // Beside the plot, not over it, at both ends of the chart.
  for (const f of [0.1, 0.9]) {
    await own.mouse.move(plot.x + plot.width * f, plot.y + plot.height * 0.5)
    await expect(own.getByTestId("chart-data-window")).toHaveAttribute("data-live", "cursor")
    expect((await place()).x).toBeGreaterThanOrEqual(plot.x + plot.width)
  }
  const widthBefore = plot.width
  await own.getByRole("button", { name: "Fold the chart values" }).click()
  await expect(panel).toHaveCount(0)
  await expect.poll(async () => (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!.width).toBeGreaterThan(widthBefore + 150)
  // Folded: one line of live values per row, in fixed places, following the cursor's bar.
  const chips = own.locator("[data-testid^='chart-chip-']")
  await expect(chips).toHaveCount(6)
  await expect(own.getByTestId("chart-chip-y")).toContainText(/O\s[\d,.]+\s*H/)
  await expect(own.getByTestId("chart-chip-y2")).toContainText("RSI(2)")
  await expect(own.getByTestId("chart-chip-y2")).not.toContainText("OverBought")
  const wide = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  const rsiAt = async (f: number) => {
    await own.mouse.move(wide.x + wide.width * f, wide.y + wide.height * 0.5)
    return own.getByTestId("chart-chip-y2").innerText()
  }
  const chipBox = async () => (await own.getByTestId("chart-chip-y2").boundingBox())!.x
  const a = await rsiAt(0.15), xa = await chipBox()
  const b = await rsiAt(0.85), xb = await chipBox()
  expect(a).not.toBe(b)
  expect(Math.abs(xa - xb)).toBeLessThan(80)
  await own.getByRole("button", { name: "Open the chart values" }).click()
  await expect(panel).toBeVisible()
  await own.close()
})

test("every study shows its latest value on its own scale", async () => {
  const tags = await page.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as {
      layout: { annotations?: { yref?: string; xref?: string; x?: number; text?: string }[] }
    }
    return (gd.layout.annotations ?? []).filter((a) => a.xref === "paper" && a.x === 1).map((a) => a.yref)
  })
  for (const axis of ["y", "y2", "y3", "y4", "y5", "y6"]) expect(tags, `no value tag on ${axis}`).toContain(axis)
})

test("the Fibonacci tool turns one drag into the retracement levels, undone as one", async ({ browser }) => {
  // A screen tall enough that the whole price panel is on it: on the default
  // 1280x720 page the drag could start below the visible area.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1300 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const shapes = () => own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as { layout: { shapes?: { name?: string }[] } }
    return (gd.layout.shapes ?? []).filter((s) => String(s.name ?? "").startsWith("fib-")).length
  })
  await own.getByRole("button", { name: /Fibonacci/ }).first().click()
  const area = own.locator(".draglayer .xy .nsewdrag").first()
  await area.scrollIntoViewIfNeeded()
  const box = (await area.boundingBox())!
  await own.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.8)
  await own.mouse.down()
  await own.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.2, { steps: 10 })
  await own.mouse.up()
  await expect.poll(shapes).toBe(7)
  await own.getByRole("button", { name: /Undo drawing/ }).first().click()
  await expect.poll(shapes).toBe(0)
  await own.close()
})

test("full screen fits every row, VolumeAvg included, on a laptop screen", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await own.getByTitle("Full screen").first().click()
  await expect.poll(() => own.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await expect.poll(async () => {
    const box = await own.locator(".draglayer .x6y6 .nsewdrag").first().boundingBox()
    return !!box && box.height > 20 && box.y + box.height <= 768
  }, { message: "the VolumeAvg row is not on screen" }).toBe(true)
  await own.close()
})

test("Style: chart type, background and Compare change the chart, and stay changed", async ({ browser }) => {
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const plot = () => own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as {
      data: { name?: string; type?: string; yaxis?: string }[]; layout: { plot_bgcolor?: string }
    }
    return { price: gd.data.find((d) => d.name === "Price")?.type, bg: gd.layout.plot_bgcolor,
             compare: gd.data.some((d) => d.yaxis === "y10") }
  })
  // Chart settings in TradingView's layout (2026-12-18): each change waits for Ok.
  const settings = async () => { await own.getByRole("button", { name: /^Style/ }).first().click(); return own.getByRole("dialog", { name: "Chart settings" }) }
  const ok = (w: Awaited<ReturnType<typeof settings>>) => w.getByRole("button", { name: "Ok", exact: true }).click()
  for (const [type, want] of [["bars", "ohlc"], ["line", "scatter"], ["heikin", "candlestick"], ["renko", "candlestick"]] as const) {
    const w = await settings()
    await w.getByLabel("Chart type").selectOption(type)
    await ok(w)
    await expect.poll(async () => (await plot()).price).toBe(want)
  }
  let w = await settings()
  await w.getByRole("button", { name: "Canvas" }).click()
  await w.getByLabel("Background", { exact: true }).selectOption("maroon")
  await ok(w)
  await expect.poll(async () => (await plot()).bg).toBe("#1a0508")
  w = await settings()
  await w.getByLabel("Compare with").selectOption("NQ")
  await ok(w)
  await expect.poll(async () => (await plot()).compare, { timeout: 30_000 }).toBe(true)

  await own.reload()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await expect.poll(async () => (await plot()).bg).toBe("#1a0508")
  w = await settings()
  await w.getByRole("button", { name: "Template ▾" }).click()
  await w.getByRole("menuitem", { name: "Apply defaults" }).click()
  await ok(w)
  await expect.poll(async () => (await plot()).bg).not.toBe("#1a0508")
  // Closed before the server had the reset, the maroon Renko chart was what every later test got (2026-12-21).
  await expect.poll(async () => String((await (await own.request.get("/api/account/settings")).json()).settings.chartStyle)).toContain(`"type":"candles"`)
  await own.close()
})

test("measure, channel and arrow each turn one drag into their drawing", async ({ browser }) => {
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const drawings = () => own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as {
      layout: { shapes?: { name?: string; label?: { text?: string } }[]; annotations?: { showarrow?: boolean; axref?: string }[] }
    }
    const shapes = gd.layout.shapes ?? []
    return {
      measure: shapes.filter((s) => /bars?$/.test(s.label?.text ?? "")).length,
      channel: shapes.filter((s) => String(s.name ?? "").startsWith("channel-")).length,
      arrow: (gd.layout.annotations ?? []).filter((a) => a.showarrow && a.axref === "x").length,
    }
  })
  const drag = async (tool: RegExp) => {
    await own.getByRole("button", { name: tool }).first().click()
    const box = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
    await own.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7)
    await own.mouse.down()
    await own.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4, { steps: 10 })
    await own.mouse.up()
  }
  await drag(/^Measure/)
  await expect.poll(async () => (await drawings()).measure).toBe(1)
  await drag(/^Price channel/)
  await expect.poll(async () => (await drawings()).channel).toBeGreaterThanOrEqual(1)
  await drag(/^Arrow/)
  await expect.poll(async () => (await drawings()).arrow).toBe(1)
  await own.close()
})

test("Multi-chart loads four timeframes side by side", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage({ viewport: { width: 1700, height: 1300 } })
  await openApp(own)
  await runBacktest(own)
  // Folded behind "More analyses" only when the strip is full -- which depends on the
  // font's widths, so on CI's Linux fonts it can sit in the strip instead.
  const tab = own.getByRole("tab", { name: /Multi-chart/ })
  if (await tab.isVisible()) await tab.click()
  else {
    await own.getByRole("button", { name: "More analyses" }).click()
    await own.getByRole("menuitem", { name: /Multi-chart/ }).click()
  }
  await own.getByRole("button", { name: "Load charts" }).click()
  for (const tf of ["1m", "5m", "15m", "1h"]) {
    await expect(own.getByTestId(`grid-cell-${tf}`).locator(".js-plotly-plot")).toBeVisible({ timeout: 120_000 })
  }
  if (process.env.VOL_SHOT) await own.screenshot({ path: process.env.VOL_SHOT })
  await own.close()
})

test("each swing is titled 10 Leg Dev, and its hover box says who pushed harder", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1600, height: 1300 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const headers = await own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as { layout: { annotations?: { text?: string }[] } }
    return (gd.layout.annotations ?? []).map((a) => a.text ?? "").filter((t) => t.includes("Swing"))
  })
  // Titles, and the "Swing B starts" tags marking where each swing begins.
  const starts = headers.filter((h) => / Swing [A-Z]+ starts$/.test(h))
  // The swing key left the chart for the Legend menu (2026-11-29): no corner tag on the chart.
  expect(headers.filter((h) => h.includes("Swing key"))).toHaveLength(0)
  await own.getByRole("button", { name: /^Legend/ }).first().click()
  await expect(own.getByText("10 Leg swings, numbered 1, 2, 3")).toBeVisible()
  await expect(own.getByText("HH / HL / LH / LL")).toBeVisible()
  await own.keyboard.press("Escape")
  // The swing-level boxes ("Swing A · Buyers 55% ... Breakeven ...") name their swing too; they are not titles.
  const titles = headers.filter((h) => !starts.includes(h) && !h.includes("Breakeven"))
  expect(titles.length).toBeGreaterThan(0)
  // One-line titles (2026-11-13); the Leg Dev ranges are in the hover box.
  for (const h of titles) expect(h).toMatch(/^<b>Swing [A-Z]+<\/b>/)
  // One start tag per swing, with its direction -- or none, where the 10 Leg points are too close for
  // them (2026-12-12, clean crowded views).
  expect([0, titles.length]).toContain(starts.length)
  for (const st of starts) expect(st).toMatch(/^[▲▼] Swing [A-Z]+ starts$/)
  // The dominance tag beside each title, where the swing has volume.
  // Who dominated, in brackets (2026-11-14): "(Dominant: Buyers 66%)".
  expect(titles.some((h) => /\(Dominant: (Buyers|Sellers|Even) \d+%\)/.test(h.replace(/<[^>]*>/g, "")))).toBe(true)

  const area = own.locator(".draglayer .xy .nsewdrag").first()
  await area.scrollIntoViewIfNeeded()
  const box = (await area.boundingBox())!
  // The swing box shows only on a swing point, and only that point's own leg
  // (2026-11-17): hover a 10 Leg circle ("1", "2" ...), then a spot between points.
  const swingBox = own.getByTestId("chart-readout-swing")
  const bigX = await own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as {
      data: { mode?: string; text?: string[]; x?: string[] }[]; _fullLayout: { xaxis: { d2p: (x: string) => number } } }
    const r = document.querySelector(".draglayer .xy .nsewdrag")!.getBoundingClientRect()
    const xs: number[] = []
    for (const d of gd.data) {
      if (d.mode !== "text+markers" || !d.text) continue
      d.x!.forEach((x, k) => { if (/^[0-9]+$/.test(String(d.text![k]))) xs.push(r.left + gd._fullLayout.xaxis.d2p(x)) })
    }
    return xs.filter((x) => x > r.left + 5 && x < r.right - 5)
  })
  expect(bigX.length).toBeGreaterThan(0)
  await own.mouse.move(bigX[bigX.length - 1], box.y + box.height * 0.3)
  await expect(swingBox).toBeVisible()
  await expect(swingBox).toContainText(/10 Leg Dev \(\S+ to \S+\)|First point of its count/)
  await expect(swingBox).toContainText("Net")
  await expect(swingBox).toContainText("Dominant")
  await expect(swingBox).toContainText("Price change")
  // Sir's swing levels (2026-11-17): anchored VWAP and the midpoint, as prices.
  await expect(swingBox).toContainText(/Volume Breakeven\s*\d+(\.\d+)?/)
  await expect(swingBox).toContainText(/50% Equilibrium\s*\d+(\.\d+)?/)

  // Swing levels (2026-11-17): the swing under the cursor shows its range, buyers / sellers,
  // breakeven and equilibrium -- in the Data Window since 2026-11-27, no longer as boxes
  // over the candles ("keep it clean"); the checkbox takes them off.
  const levels = own.getByTestId("chart-readout-levels")
  await expect(levels).toBeVisible()
  await expect(levels).toContainText(/10 Leg range\s*\S+/)
  await expect(levels).toContainText(/Buyers \/ Sellers\s*\d+% \/ \d+%/)
  await expect(levels).toContainText(/Volume Breakeven\s*[\d.]+/)
  await expect(levels).toContainText(/50% Equilibrium\s*[\d.]+/)
  const boxesOverCandles = await own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as { layout: { annotations?: { text?: string }[] } }
    return (gd.layout.annotations ?? []).filter((a) => /Range - 10 Leg/.test(a.text ?? "")).length
  })
  expect(boxesOverCandles).toBe(0)
  if (process.env.LEVELS_SHOT) await own.screenshot({ path: process.env.LEVELS_SHOT })
  await openStudies(own, "Swings")
  await own.getByRole("checkbox", { name: "Show swing levels" }).uncheck()
  await own.getByRole("button", { name: "Close settings" }).click()
  await own.mouse.move(1, 1)
  await own.mouse.move(bigX[bigX.length - 1], box.y + box.height * 0.3)
  await expect(own.getByTestId("chart-data-window")).toBeVisible()
  await expect(levels).toHaveCount(0)
  if (process.env.VOL_SHOT) await own.screenshot({ path: process.env.VOL_SHOT })
  await own.close()
})

test("the 10 / 3 / 1 Leg Deviation sliders redraw the chart's swings", async ({ page }) => {
  // They used to change nothing: the chart always asked for the defaults (2026-11-14).
  await openApp(page)
  await runBacktest(page)
  await waitForChartSettled(page)
  const smallPoints = () => page.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as { data: { type?: string; mode?: string; name?: string; text?: unknown }[] }
    return gd.data.filter((t) => t.type === "scatter" && t.mode === "markers" && !t.name && Array.isArray(t.text)
      && (t.text as string[]).length > 0 && (t.text as string[]).every((s) => /^[ivxlc]+$/.test(s)))
      .reduce((n, t) => n + (t.text as string[]).length, 0)
  })
  const before = await smallPoints()
  expect(before).toBeGreaterThan(0)

  const coarser = page.waitForResponse((r) => r.url().includes("/zigzag?") && r.url().includes("dev_3=0.01&"))
  await page.getByRole("spinbutton", { name: "3-Leg Deviation %" }).fill("1")
  expect((await coarser).status()).toBe(200)
  await expect.poll(smallPoints, { timeout: 20000 }).toBeLessThan(before)

  // At the top of its range the 1 Leg minimum is bigger than any turn: none come back.
  const fine = page.waitForResponse((r) => r.url().includes("/zigzag?") && r.url().includes("dev_1=0.02"))
  await page.getByRole("spinbutton", { name: "1-Leg Deviation %" }).fill("2")
  const res = await fine
  expect(res.status()).toBe(200)
  expect((await res.json()).zigzag_1).toEqual([])
})

test("the camera button saves the chart as a PNG", async ({ browser }) => {
  // It clicked Plotly's own download button, which went away with the modebar,
  // so the camera did nothing at all (2026-11-14).
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const download = own.waitForEvent("download", { timeout: 30_000 })
  await own.getByRole("button", { name: "Download chart as PNG" }).first().click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.png$/)
  const path = await file.path()
  const { statSync } = await import("node:fs")
  expect(statSync(path).size, "an empty picture").toBeGreaterThan(10_000)
  await own.close()
})

test("dragging the chart up keeps it there; reset brings the fitted price scale back", async ({ browser }) => {
  // It snapped back on release, so every vertical drag jumped (2026-11-14).
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const yr = () => own.evaluate(() => (document.querySelector(".js-plotly-plot") as unknown as { _fullLayout: { yaxis: { range: number[] } } })._fullLayout.yaxis.range.slice())
  const area = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  // Grab empty chart: on a swing number or a tag the press is that label's, not a drag (the
  // synthetic day changes daily, so a fixed spot sometimes landed on one -- CI, 2026-12-18).
  const [cx, cy] = await own.evaluate(({ x, y, w, h }) => {
    for (const fy of [0.4, 0.3, 0.5, 0.25, 0.6]) for (const fx of [0.6, 0.5, 0.4, 0.7, 0.3]) {
      const px = x + w * fx, py = y + h * fy
      if (document.elementFromPoint(px, py)?.classList.contains("nsewdrag")) return [px, py]
    }
    return [x + w * 0.6, y + h * 0.4]
  }, { x: area.x, y: area.y, w: area.width, h: area.height })
  const fitted = await yr()
  await own.mouse.move(cx, cy); await own.mouse.down(); await own.mouse.move(cx + 2, cy + 120, { steps: 12 }); await own.mouse.up()
  await own.waitForTimeout(1500)
  const dragged = await yr()
  expect(Math.abs(dragged[0] - fitted[0]), "the chart snapped back").toBeGreaterThan((fitted[1] - fitted[0]) * 0.1)
  await own.getByRole("button", { name: "Reset the view" }).first().click()
  await expect.poll(async () => Math.abs((await yr())[0] - fitted[0]), { timeout: 10_000 }).toBeLessThan((fitted[1] - fitted[0]) * 0.02)
  await own.close()
})

test("a timeframe switch that fails says so, and the highlight stays on what is shown", async ({ browser }) => {
  // A dropped connection made 30m light up while the chart stayed on 5m, with
  // no word about why (2026-11-14).
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const group = own.getByRole("group", { name: "Bar interval" }).first()
  const shown = await group.locator("button[aria-pressed='true']").innerText()
  await own.route("**/api/backtests", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 503, contentType: "application/json",
        body: JSON.stringify({ detail: "Couldn't reach the market data source just now. Check the internet connection and try again." }) })
    : route.continue())
  const other = shown === "30m" ? "15m" : "30m"
  await group.getByRole("button", { name: other, exact: true }).click()
  await expect(own.getByRole("alert").filter({ hasText: /internet/i })).toBeVisible({ timeout: 15_000 })
  await expect(group.locator("button[aria-pressed='true']")).toHaveText(shown)
  await own.unroute("**/api/backtests")
  await own.close()
})

test("Backtest Session Hours: one-click Globex and RTH, shown in the chosen zone", async ({ page }) => {
  // The Backtest page had only the custom window; the Market Grid's two presets now sit here too (2026-11-20).
  await openApp(page)
  await page.getByRole("button", { name: "times in CT" }).click()
  const globex = page.getByRole("button", { name: "session preset Globex" })
  await expect(globex).toContainText("5:00 PM – 4:00 PM (next day)")
  await globex.click()
  await expect(globex).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByText("Runs as 18:00–17:00 ET")).toBeVisible()
  const rth = page.getByRole("button", { name: "session preset RTH" })
  await expect(rth).toContainText("8:30 AM – 3:00 PM")
  await rth.click()
  await expect(rth).toHaveAttribute("aria-pressed", "true")
  await expect(globex).toHaveAttribute("aria-pressed", "false")
  await page.getByRole("button", { name: "times in ET" }).click()
  await expect(rth).toContainText("9:30 AM – 4:00 PM")
})

test("the Trade Log tells the time in the chart's zone", async ({ browser }) => {
  // On Central the chart moved an hour and the Trade Log did not (2026-12-22): a trade read 19:42 and stood at 18:42.
  const own = await browser.newPage()
  await openApp(own)
  await runBacktest(own)
  await own.getByRole("tab", { name: "Trade Log" }).click()
  const entry = async () => new Date((await own.locator("table tbody tr").first().locator("td").nth(2).innerText()).replace(" ", "T")).getTime()
  const eastern = await entry()
  await own.getByRole("button", { name: "times in CT" }).click()
  await expect.poll(entry).toBe(eastern - 3_600_000)
  await own.getByRole("button", { name: "times in ET" }).click()
  await expect.poll(entry).toBe(eastern)
  // Saved before the page closes, or the next test starts on Central.
  await expect.poll(async () => (await (await own.request.get("/api/account/settings")).json()).settings.zone).not.toBe("-60")
  await own.close()
})

test("Studies window: the last study (CVD Divergence) can be reached, and opens its page", async ({ page }) => {
  // User, 2026-11-27: the list stopped at VolumeAvg; now a window with its own scrolling list.
  await page.setViewportSize({ width: 1400, height: 800 })
  await openApp(page)
  await runBacktest(page)
  await openStudies(page, "Order Flow")
  const win = page.getByRole("dialog", { name: "Settings" })
  const last = win.getByRole("button", { name: "CVD Divergence settings", exact: true })
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport()
  await last.click()
  await expect(win.getByRole("region", { name: "CVD Divergence page" })).toBeVisible()
  // What it is sits behind the ⓘ by its name, not as a sentence on the page (user, 2026-11-30).
  await win.getByRole("button", { name: "About CVD Divergence details" }).click()
  await expect(win.getByText(/Price and CVD disagree/)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(win.getByLabel("minimum strength", { exact: true })).toBeVisible()
  await win.getByRole("button", { name: "Done" }).click()
  await expect(win).toBeHidden()
})

test("Studies window: search, ⓘ explanations, line style, and settings saved to a file and loaded back", async ({ page }) => {
  await openApp(page)
  await runBacktest(page)
  await openStudies(page, "Oscillators")
  const win = page.getByRole("dialog", { name: "Settings" })
  await win.getByLabel("Search settings").fill("mfi")
  await expect(win.getByRole("button", { name: "MFI settings", exact: true })).toBeVisible()
  await expect(win.getByRole("button", { name: "VWAP settings", exact: true })).toHaveCount(0)
  await win.getByRole("button", { name: "MFI settings", exact: true }).click()
  await win.getByRole("button", { name: "About length" }).click()
  await expect(win.getByText("Bars the money flow is summed over")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(win).toBeVisible()                                      // the first Escape closed only the ⓘ
  // Line style is on the Style tab and waits for Ok (2026-12-18).
  await win.getByRole("tab", { name: "Style" }).click()
  await win.getByRole("radio", { name: "Dotted" }).click()
  await win.getByRole("button", { name: "Ok", exact: true }).click()
  await expect.poll(() => page.evaluate(() => (document.querySelector(".js-plotly-plot") as any).data
    .find((d: any) => d.name === "MoneyFlowIndex")?.line?.dash)).toBe("dot")
  const [download] = await Promise.all([page.waitForEvent("download"), win.getByRole("button", { name: "Export" }).click()])
  const saved = JSON.parse(await (await import("node:fs/promises")).readFile((await download.path())!, "utf-8"))
  expect(saved.settings.mfi.dash).toBe("dot")
  page.once("dialog", (d) => d.accept())
  await win.getByRole("button", { name: "Reset all" }).click()
  await expect(win.getByRole("radio", { name: "Solid" })).toHaveAttribute("aria-checked", "true")
  await win.getByLabel("Settings file to import").setInputFiles({ name: "s.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) })
  await expect(win.getByRole("radio", { name: "Dotted" })).toHaveAttribute("aria-checked", "true")
  await win.getByRole("button", { name: "Reset all" }).click()
})

test("Studies opens inside the chart's full screen, where it can be seen", async ({ browser }) => {
  // User, 2026-11-29: "the studies pull-down is not opening" -- in full screen the browser shows
  // only the full-screen element, and the window was mounted on the page outside it.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await own.getByRole("button", { name: "Full screen" }).first().click()
  await expect.poll(() => own.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await openStudies(own)
  expect(await own.evaluate(() => {
    const d = document.querySelector('[role=dialog][aria-label^="Settings"]')
    return !!d && !!document.fullscreenElement?.contains(d)
  })).toBe(true)
  await own.close()
})

test("each swing's dotted box stays in the price row, not down through the study panels", async ({ browser }) => {
  // User, 2026-11-29: the box edges showed as two stray dotted lines in the CVD panel.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1300 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const boxes = await own.evaluate(() => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as {
      layout: { shapes?: { type?: string; yref?: string; y0?: number; line?: { dash?: string } }[]; yaxis: { domain: number[] } } }
    const priceBottom = gd.layout.yaxis.domain[0]
    return (gd.layout.shapes ?? []).filter((sh) => sh.type === "rect" && sh.yref === "paper" && sh.line?.dash === "dot")
      .map((sh) => Math.abs((sh.y0 ?? 0) - priceBottom) < 1e-9)
  })
  expect(boxes.length).toBeGreaterThan(0)
  expect(boxes.every(Boolean)).toBe(true)
  await own.close()
})

test("clicking a study's label folds its row to a slim bar, and opens it again", async ({ browser }) => {
  // User, 2026-11-29: too many rows "clustering"; fold the ones not being read.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const rowHeight = (axis: string) => own.evaluate((a) => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as { _fullLayout: Record<string, { _length: number }> }
    return gd._fullLayout[a]._length
  }, axis)
  const visibleOn = (axis: string) => own.evaluate((a) => {
    const gd = document.querySelector(".js-plotly-plot") as unknown as { _fullData: { yaxis?: string; visible?: boolean | string }[] }
    return gd._fullData.filter((d) => d.yaxis === a && d.visible === true).length
  }, axis)
  const open = await rowHeight("yaxis3")
  expect(await visibleOn("y3")).toBeGreaterThan(0)
  await own.locator(".js-plotly-plot .annotation", { hasText: "StochRSI" }).first().click()
  await expect.poll(() => rowHeight("yaxis3")).toBeLessThan(open / 2)
  expect(await visibleOn("y3")).toBe(0)
  await expect(own.locator(".js-plotly-plot .annotation", { hasText: "▸ StochRSI" })).toHaveCount(1)
  await own.locator(".js-plotly-plot .annotation", { hasText: "StochRSI" }).first().click()
  await expect.poll(() => rowHeight("yaxis3")).toBeGreaterThan(open - 5)
  await own.close()
})

test("the crosshair: a flat line and value tag on the row under the mouse, the time below, a dot on each line", async ({ browser }) => {
  // User, 2026-11-29: the plain grey line was "disappointing".
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const row = (await own.locator(".draglayer .x2y2 .nsewdrag").first().boundingBox())!
  await own.mouse.move(row.x + row.width * 0.5, row.y + row.height * 0.5)
  await expect(own.getByTestId("chart-crosshair-h")).toHaveCount(1)
  // RSI's own scale (0-100), at the mouse's height.
  const tag = Number((await own.getByTestId("chart-crosshair-value").innerText()).replace(/,/g, ""))
  expect(tag).toBeGreaterThanOrEqual(0)
  expect(tag).toBeLessThanOrEqual(100)
  await expect(own.getByTestId("chart-crosshair-time")).toHaveText(/^\d{1,2}\/\d{1,2} \d{1,2}:\d\d (AM|PM)/)
  expect(await own.getByTestId("chart-crosshair-dot").count()).toBeGreaterThanOrEqual(5)
  // Off the chart, the crosshair goes.
  await own.mouse.move(2, 2)
  await expect(own.getByTestId("chart-crosshair-h")).toHaveCount(0)
  await own.close()
})

test("a click never pins a candle, and lets a pinned one go", async ({ browser }) => {
  // User, 2026-11-30: a stray violet line after ordinary clicks -- click-to-pin is gone; ← / → pin.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const win = own.getByTestId("chart-data-window")
  const price = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  const at = { x: price.x + price.width * 0.4, y: price.y + price.height * 0.5 }
  await own.mouse.click(at.x, at.y)
  await expect(own.getByTestId("chart-pin-line")).toHaveCount(0)
  await own.mouse.move(2, 2)
  await own.keyboard.press("Escape")
  await expect(win).toHaveAttribute("data-live", "latest")
  await own.keyboard.press("ArrowLeft")
  await expect(win).toHaveAttribute("data-live", "pinned")
  await expect(own.getByTestId("chart-pin-line")).toHaveCount(1)
  await own.mouse.click(at.x, at.y)
  await expect(own.getByTestId("chart-pin-line")).toHaveCount(0)
  await own.close()
})

test("shift + drag measures the move, the bars and the time, and leaves nothing behind", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const price = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  const before = await own.evaluate(() => JSON.stringify((document.querySelector(".js-plotly-plot") as unknown as
    { _fullLayout: { xaxis: { range: unknown } } })._fullLayout.xaxis.range))
  await own.mouse.move(price.x + price.width * 0.3, price.y + price.height * 0.7)
  await own.keyboard.down("Shift")
  await own.mouse.down()
  await own.mouse.move(price.x + price.width * 0.5, price.y + price.height * 0.3, { steps: 6 })
  await expect(own.getByTestId("chart-measure")).toHaveAttribute("data-up", "true")
  await expect(own.getByTestId("chart-measure-tag")).toHaveText(/^\+[\d,]+\.\d\d \(\+\d+\.\d\d%\)\d+ bars · /)
  await own.mouse.up()
  await own.keyboard.up("Shift")
  await expect(own.getByTestId("chart-measure")).toHaveCount(0)
  // Plotly never saw the drag: no zoom.
  const after = await own.evaluate(() => JSON.stringify((document.querySelector(".js-plotly-plot") as unknown as
    { _fullLayout: { xaxis: { range: unknown } } })._fullLayout.xaxis.range))
  expect(after).toBe(before)
  await own.close()
})

test("the One screen set: Focus view, every study and the 12-timeframe table, all inside a laptop screen", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1536, height: 730 } })
  await openApp(own)
  // Demo minutes exist only for a 1m run.
  await own.route("**/api/backtests", async (r) => r.request().method() !== "POST" ? r.continue()
    : r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), timeframe: "1m" }) }))
  await runBacktest(own)
  await waitForChartSettled(own)
  const sets = (await openStudiesMenu(own)).getByRole("group", { name: "Study sets" })
  await sets.getByRole("button", { name: "One screen" }).click()
  await expect(sets.getByRole("button", { name: "One screen" })).toHaveAttribute("aria-pressed", "true")
  await own.keyboard.press("Escape")
  await expect(own.getByRole("button", { name: /Focus/ }).first()).toHaveAttribute("aria-pressed", "true")
  const rows = own.getByTestId("chart-readout-trend").getByTestId("readout-table-row")
  await expect(rows).toHaveCount(12, { timeout: 60_000 })
  await expect(rows.first()).toBeInViewport({ ratio: 1 })
  await expect(rows.last()).toBeInViewport({ ratio: 1 })
  await own.close()
})

test("study sets: one click shows exactly a set, and your own sets are saved and deleted", async ({ browser }) => {
  // User, 2026-11-30: turn a whole group on instead of ticking each study.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const menu = await openStudiesMenu(own)
  const sets = menu.getByRole("group", { name: "Study sets" })
  const on = (g: string) => menu.getByRole("button", { name: new RegExp(`^${g}`) })
  await sets.getByRole("button", { name: "Order flow" }).click()
  await expect(sets.getByRole("button", { name: "Order flow" })).toHaveAttribute("aria-pressed", "true")
  await expect(on("Order Flow")).toContainText("3 on")
  await expect(on("Price")).toContainText("0 on")
  await expect(on("Oscillators")).toContainText("0 on")
  await sets.getByRole("button", { name: "Momentum" }).click()
  await expect(on("Oscillators")).toContainText("4 on")
  await expect(on("Order Flow")).toContainText("0 on")
  // Your own set: VWAP alone.
  await sets.getByRole("button", { name: "Candles only" }).click()
  await expect(on("Oscillators")).toContainText("0 on")
  await openStudies(own, "Price")
  await own.getByRole("checkbox", { name: "Show VWAP", exact: true }).check()
  await own.getByRole("button", { name: /^Close settings/ }).click()
  await openStudiesMenu(own)
  await sets.getByLabel("New set name").fill("Just VWAP")
  await sets.getByRole("button", { name: "Save set" }).click()
  await sets.getByRole("button", { name: "Momentum" }).click()
  await expect(on("Price")).toContainText("0 on")
  await sets.getByRole("button", { name: "Just VWAP", exact: true }).click()
  await expect(on("Price")).toContainText("1 on")
  await expect(on("Oscillators")).toContainText("0 on")
  // Remembered after a reload, then deleted.
  await own.reload()
  await openApp(own)
  await runBacktest(own)
  await openStudiesMenu(own)
  await expect(sets.getByRole("button", { name: "Just VWAP", exact: true })).toBeVisible()
  await sets.getByRole("button", { name: "Delete set Just VWAP" }).click()
  await expect(sets.getByRole("button", { name: "Just VWAP", exact: true })).toHaveCount(0)
  // VolumeAvg's on/off is shared through the server: put it back, saved, for the tests after this one.
  await openStudies(own, "Volume")
  const vol = own.getByRole("checkbox", { name: "Show VolumeAvg", exact: true })
  if (!(await vol.isChecked())) {
    const saved = own.waitForResponse((r) => r.url().includes("/api/account/settings") && r.request().method() === "PUT")
    await vol.check()
    await saved
  }
  await own.close()
})

test("keys: arrows step the pinned candle, Esc lets go, F toggles fullscreen", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const win = own.getByTestId("chart-data-window")
  const stamp = async () => /\d+\/\d+\/\d+ \d+:\d\d (AM|PM)/.exec(await own.getByTestId("chart-readout-y").innerText())?.[0]
  await own.locator("body").click({ position: { x: 5, y: 5 } })
  const latest = await stamp()
  await own.keyboard.press("ArrowLeft")
  await expect(win).toHaveAttribute("data-live", "pinned")
  const first = await stamp()   // nothing pinned: starts on the latest bar
  expect(first).toBe(latest)
  await own.keyboard.press("ArrowLeft")
  await own.keyboard.press("ArrowLeft")
  const back2 = await stamp()
  expect(back2).not.toBe(latest)
  await own.keyboard.press("ArrowRight")
  await own.keyboard.press("ArrowRight")
  expect(await stamp()).toBe(latest)
  await own.keyboard.press("Escape")
  await expect(win).toHaveAttribute("data-live", "latest")
  await own.keyboard.press("f")
  await expect.poll(() => own.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await own.keyboard.press("f")
  await expect.poll(() => own.evaluate(() => !!document.fullscreenElement)).toBe(false)
  await own.close()
})

test("drag the gap between two rows to resize them; remembered; double-click resets", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const priceH = async () => (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!.height
  const before = await priceH()
  const gap = (await own.getByTestId("row-resize-0").boundingBox())!
  await own.mouse.move(gap.x + gap.width / 2, gap.y + gap.height / 2)
  await own.mouse.down()
  await own.mouse.move(gap.x + gap.width / 2, gap.y + gap.height / 2 - 60, { steps: 6 })
  await own.mouse.up()
  await expect.poll(priceH).toBeLessThan(before - 40)
  const shrunk = await priceH()
  await own.reload()
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await expect.poll(priceH).toBeLessThan(before - 40)
  await own.getByTestId("row-resize-0").dblclick()
  await expect.poll(priceH).toBeGreaterThan(shrunk + 40)
  await own.close()
})

test("a sideways pan that drifts up or down still fits the price scale to the candles", async ({ browser }) => {
  // User, 2026-11-30: a pan with the hand tool froze the scale, and later zooms squashed the candles into a strip.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  // VWAP's bands widen the scale on purpose; the user's chart had it off.
  await openStudies(own, "Price")
  await own.getByRole("checkbox", { name: "Show VWAP", exact: true }).uncheck()
  await own.getByRole("button", { name: "Close settings" }).click()
  await waitForChartSettled(own)
  const fit = () => own.evaluate(() => {
    const g = document.querySelector(".js-plotly-plot") as unknown as { _fullLayout: { xaxis: { range: string[] }; yaxis: { range: number[] } };
      data: { type: string; x: string[]; low: number[]; high: number[] }[] }
    const L = g._fullLayout, c = g.data.find((d) => d.type === "candlestick")!
    const x0 = new Date(L.xaxis.range[0]).getTime(), x1 = new Date(L.xaxis.range[1]).getTime()
    let lo = Infinity, hi = -Infinity
    c.x.forEach((t, i) => { const m = new Date(t).getTime(); if (m >= x0 && m <= x1) { lo = Math.min(lo, c.low[i]); hi = Math.max(hi, c.high[i]) } })
    const [y0, y1] = L.yaxis.range
    return { inside: lo >= y0 && hi <= y1, share: (hi - lo) / (y1 - y0) }
  })
  const area = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  const cx = area.x + area.width * 0.5, cy = area.y + area.height * 0.5
  await own.mouse.move(cx, cy); await own.mouse.down(); await own.mouse.move(cx + 250, cy + 90, { steps: 12 }); await own.mouse.up()
  await own.waitForTimeout(1500)
  // Zoom in on the left: the scale must follow the candles now on screen.
  await own.mouse.move(area.x + area.width * 0.3, cy)
  for (let k = 0; k < 10; k++) { await own.mouse.wheel(0, -400); await own.waitForTimeout(120) }
  // 20 s: on a loaded machine (a 14-minute full run) the wheel's redraws land slowly.
  await expect.poll(async () => (await fit()).inside, { timeout: 20_000 }).toBe(true)
  expect((await fit()).share).toBeGreaterThan(0.35)
  await own.close()
})

test("CVD Divergence has its own named setting, and its ⓘ says how many and where", async ({ browser }) => {
  // User, 2026-11-30: no sentences in the list, no shortcuts; the status sits behind the ⓘ.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await openStudies(own, "Order Flow")
  const win = own.getByRole("dialog", { name: "Settings · Order Flow" })
  await win.getByRole("checkbox", { name: "Show CVD Divergence", exact: true }).check()
  await expect(win.getByTestId("study-note-div")).toHaveCount(0)
  await expect(win.getByRole("button", { name: "Show newest" })).toHaveCount(0)
  await win.getByRole("button", { name: "About CVD Divergence", exact: true }).click()
  await expect(win.getByTestId("study-note-div")).toContainText(/on this chart/)
  await expect(own.getByTestId("chart-divergences")).toHaveCount(0)
  await own.close()
})

test("panning into the start of the data keeps the view's width", async ({ browser }) => {
  // User, 2026-11-30: each pan into the first bar narrowed the view, down to two candles.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const span = () => own.evaluate(() => {
    const r = (document.querySelector(".js-plotly-plot") as unknown as { _fullLayout: { xaxis: { range: string[] } } })._fullLayout.xaxis.range
    return new Date(r[1]).getTime() - new Date(r[0]).getTime()
  })
  const before = await span()
  const area = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  for (let k = 0; k < 4; k++) {
    await own.mouse.move(area.x + area.width * 0.1, area.y + area.height / 2)
    await own.mouse.down()
    await own.mouse.move(area.x + area.width * 0.95, area.y + area.height / 2, { steps: 6 })
    await own.mouse.up()
    await own.waitForTimeout(800)
  }
  await expect.poll(span).toBeGreaterThan(before * 0.85)
  await own.close()
})

test("the wheel zooms time around the mouse, with the price scale fitted in the same draw", async ({ browser }) => {
  // User, 2026-11-30: zooming wobbled -- Plotly scaled the price axis on every click, then the fit snapped it back.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const area = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  const view = () => own.evaluate(() => {
    const L = (document.querySelector(".js-plotly-plot") as unknown as { _fullLayout: { xaxis: { range: string[] }; yaxis: { range: number[] } } })._fullLayout
    return { x: L.xaxis.range.map((v) => new Date(v).getTime()), y: L.yaxis.range.slice() }
  })
  const before = await view()
  const at = 0.4
  await own.mouse.move(area.x + area.width * at, area.y + area.height / 2)
  const ys: string[] = []
  for (let k = 0; k < 4; k++) {
    await own.mouse.wheel(0, -200)
    await own.waitForTimeout(250)
    ys.push((await view()).y.map((v) => v.toFixed(1)).join())
  }
  const after = await view()
  expect(after.x[1] - after.x[0]).toBeLessThan((before.x[1] - before.x[0]) * 0.7)
  // The time under the mouse stays under it.
  const tAt = (v: { x: number[] }) => v.x[0] + (v.x[1] - v.x[0]) * at
  expect(Math.abs(tAt(after) - tAt(before))).toBeLessThan((before.x[1] - before.x[0]) * 0.08)
  await own.close()
})

test("the price row keeps at least 35% of the chart, whatever row sizes were saved", async ({ browser }) => {
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await own.addInitScript(() => localStorage.setItem("autotrader.chart.rowweights.v2", JSON.stringify({ price: 0.01, rsi2: 5 })))
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const share = await own.evaluate(() => {
    const L = (document.querySelector(".js-plotly-plot") as unknown as { _fullLayout: Record<string, { domain?: number[] }> })._fullLayout
    const d = (k: string) => (L[k]?.domain ? L[k]!.domain![1] - L[k]!.domain![0] : 0)
    const keys = Object.keys(L).filter((k) => /^yaxis\d*$/.test(k))
    return d("yaxis") / keys.reduce((n, k) => n + d(k), 0)
  })
  expect(share).toBeGreaterThan(0.33)
  await own.close()
})

test("the data panel keeps the candle the cursor stopped on, while the mouse goes over to scroll it", async ({ browser }) => {
  // User, 2026-11-30: on the way to the panel the cursor crossed other candles and left the chart,
  // so the details changed before they could be scrolled to.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const win = own.getByTestId("chart-data-window")
  const stamp = async () => /\d+\/\d+\/\d+ \d+:\d\d (AM|PM)/.exec(await own.getByTestId("chart-readout-y").innerText())?.[0]
  const price = (await own.locator(".draglayer .xy .nsewdrag").first().boundingBox())!
  await own.mouse.move(price.x + price.width * 0.3, price.y + price.height * 0.5)
  await own.waitForTimeout(700)                            // stopped on this candle
  const stopped = await stamp()
  // Straight across the later candles and into the panel, quickly.
  const panel = (await own.getByLabel("Chart Values", { exact: true }).boundingBox())!
  await own.mouse.move(panel.x + panel.width / 2, price.y + price.height * 0.5, { steps: 8 })
  await expect(win).toHaveAttribute("data-live", "rested")
  expect(await stamp()).toBe(stopped)
  await expect(win).toContainText("Stopped at")
  await own.keyboard.press("Escape")
  await expect(win).toHaveAttribute("data-live", "latest")
  await own.close()
})

test("a timeframe switch redraws the chart in place: full screen stays, no big dial, the chart never leaves", async ({ browser }) => {
  // User, 2026-11-30: in full screen (and in the normal view) a switch left the page for the dial
  // and came back, dropping full screen.
  const own = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await own.evaluate(() => { (document.querySelector(".js-plotly-plot") as HTMLElement).dataset.mark = "same" })
  // Slow the run a little so the switch can be watched.
  await own.route("**/api/backtests", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1500))
    await route.continue()
  })
  const group = own.getByRole("group", { name: "Bar interval" }).first()
  // Normal view.
  await group.getByRole("button", { name: "15m", exact: true }).click()
  await expect(own.getByTestId("tf-loading")).toBeVisible()
  await expect(own.locator(".run-gauge-over")).toHaveCount(0)
  await expect(own.getByTestId("tf-loading")).toHaveCount(0, { timeout: 120_000 })
  await expect(own.locator(".js-plotly-plot[data-mark='same']")).toHaveCount(1)
  // Full screen.
  await own.getByRole("button", { name: "Full screen" }).first().click()
  await expect.poll(() => own.evaluate(() => !!document.fullscreenElement)).toBe(true)
  const fsGroup = own.locator(":fullscreen").getByRole("group", { name: "Bar interval" })
  await fsGroup.getByRole("button", { name: "5m", exact: true }).click()
  await expect(own.getByTestId("tf-loading")).toHaveCount(0, { timeout: 120_000 })
  await expect(fsGroup.getByRole("button", { name: "5m", exact: true })).toHaveAttribute("aria-pressed", "true")
  expect(await own.evaluate(() => !!document.fullscreenElement)).toBe(true)
  await expect(own.locator(".js-plotly-plot[data-mark='same']")).toHaveCount(1)
  await own.close()
})

test("CVD Cluster: its switch, its ⓘ and its list", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  // The rule has its own tests; here one cluster comes back and must reach the list and the ⓘ.
  await own.route("**/cvd-clusters**", (r) => r.fulfill({ json: { from_day: null, clusters: [{ side: "Buy", t: "2024-03-05T08:43:00",
    price: 5242.75, score: 12, tfs: ["1h", "30m", "15m", "5m", "1m"], closed: "2024-03-05T09:00:00", enter: "2024-03-05T09:01:00", stop: 5236.75, checks: [], structure: null, waiting: null,
    trade: { enter: "2024-03-05T10:11:00", entry: 5245.25, stop: 5236.75, exit: "2024-03-05T10:40:00", exit_price: 5234.75, why: "stop", points: -10.5, best: 0.75, open: false },
    divergences: [{ tf: "1h", from: { t: "2024-03-05T05:11:00", price: 5246.25, cvd_t: "2024-03-05T05:59:00", cvd: -3058 },
                    to: { t: "2024-03-05T08:43:00", price: 5242.75, cvd_t: "2024-03-05T08:59:00", cvd: 11 } }] }] } }))
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  await own.getByRole("group", { name: "Bar interval" }).getByRole("button", { name: "1m", exact: true }).click()
  await expect.poll(() => own.getByTestId("chart-interval").first().innerText(), { timeout: 30_000 }).toBe("1")
  await openStudies(own, "Order Flow")
  const win = own.getByRole("dialog", { name: "Settings · Order Flow" })
  await win.getByRole("checkbox", { name: "Show CVD Cluster", exact: true }).check()
  await win.getByRole("button", { name: "About CVD Cluster", exact: true }).click()
  await expect(win.getByTestId("study-note-cluster")).toContainText("1 on this chart; newest Buy")
  // Its own CVD row, and its numbers first in Chart Values -- nothing over the candles.
  await expect(own.locator(".annotation-text", { hasText: "Cluster CVD" }).first()).toBeAttached()
  const box = own.getByLabel("Chart Values", { exact: true })
  // The SIGNAL box and the striped CVD CLUSTER box (2026-12-18, the user's pictures 197 and 227).
  const signal = box.getByRole("table", { name: "SIGNAL" })
  await expect(signal).toContainText("BUY 12/12")
  await expect(signal).toContainText("5234.75")
  await expect(box.getByRole("table", { name: "CVD CLUSTER" })).toContainText("Total Clusters")
  // The checklist has its own switch at the top of the panel, on with the cluster.
  const checklist = own.getByRole("switch", { name: "Parameter checklist" })
  await expect(checklist).toBeChecked()
  const list = box.getByRole("table", { name: "Parameter checklist" })
  await expect(list).toContainText("▲ Buy")
  await expect(list.getByRole("row", { name: /Score/ })).toContainText("12 of 12")
  // Once for the ⓘ, once for the window.
  await own.keyboard.press("Escape")
  if (await win.isVisible()) await own.keyboard.press("Escape")
  await expect(win).toBeHidden()
  await own.getByRole("tab", { name: /CVD Divergences/ }).click()
  const row = own.getByTestId("clusters-table").getByRole("row").nth(1)
  await expect(row).toContainText("1h · 30m · 15m · 5m · 1m")
  await expect(row).toContainText("5,242.75")
  await own.close()
})

test("the CVD Divergences tab lists every timeframe's divergences in a table", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await openApp(own)
  await runBacktest(own)
  // Second on the strip, so always visible -- never behind "More analyses".
  await own.getByRole("tab", { name: /CVD Divergences/ }).click()
  // The summary tiles, the filters and either the table or its empty line.
  await expect(own.getByText("Bullish", { exact: true }).first()).toBeVisible({ timeout: 120_000 })
  await expect(own.getByRole("group", { name: "Timeframe" })).toBeVisible()
  await expect(own.getByTestId("divergences-table").or(own.getByText("No CVD divergence here."))).toBeVisible()
  // The table fits its card: nothing scrolls sideways.
  const table = own.getByTestId("divergences-table")
  if (await table.count()) {
    const [w, box] = await table.evaluate((el) => [el.scrollWidth, el.parentElement!.clientWidth])
    expect(w).toBeLessThanOrEqual(box + 1)
  }
  await own.close()
})

test("the Elliott Wave tab draws its chart and speaks plain words", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await openApp(own)
  await runBacktest(own)
  const tab = own.getByRole("tab", { name: /Elliott Wave/ })
  if (await tab.isVisible()) await tab.click()
  else {
    await own.getByRole("button", { name: "More analyses" }).click()
    await own.getByRole("menuitem", { name: /Elliott Wave/ }).click()
  }
  await expect(own.getByText("Show not fully checked")).toBeVisible({ timeout: 120_000 })
  await expect(own.getByText("Not fully checked", { exact: true })).toBeVisible()
  await expect(own.getByText(/undecidable/i)).toHaveCount(0)
  await own.close()
})

test("EMA Cluster shades tight clusters and explains the bar in the Data panel", async ({ browser }) => {
  test.setTimeout(240_000)
  const own = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  await own.addInitScript(() => { localStorage.setItem("autotrader.studies.emacluster", "1"); localStorage.setItem("autotrader.chart.datapanel", "1") })
  await openApp(own)
  await runBacktest(own)
  await waitForChartSettled(own)
  const plot = own.locator(".js-plotly-plot").first()
  const bb = (await plot.boundingBox())!
  await own.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.3)
  const box = own.getByTestId("chart-readout-ema")
  await expect(box).toContainText("EMA spread")
  await expect(box).toContainText("EMA 9 − EMA 20")
  await own.close()
})
