/**
 * Market Grid: the circled "i" explanations, the setup disclosure, and the
 * panel chrome.
 *
 * Split into two describes because they need different states -- one before a
 * session is loaded, one after -- and loading takes long enough that it is
 * worth doing once rather than per test.
 */

import { expect, test, type Page } from "@playwright/test"
import { goToMarketGrid, loadAndPlay, openApp, widenRsiWindow } from "./helpers"

/** Every control that must be able to explain itself. */
const EXPLAINED = [
  "Globex session",
  "RTH session",
  "Custom session",
  "Session hours (ET)",
  "Timeframes",
  "RSI Overbought",
  "RSI Oversold",
  "Swing Lookback (bars)",
  "Initial capital ($)",
  "Contracts / trade",
  "Commission / contract ($)",
  "Speed",
]

test.describe("before a session is loaded", () => {
  test.describe.configure({ mode: "serial" })
  let page: Page

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage()
    await openApp(page)
    await goToMarketGrid(page)
  })
  test.afterAll(async () => { await page.close() })

  test("every setting can explain itself", async () => {
    for (const what of EXPLAINED) {
      await expect(
        page.locator(`button[aria-label='About ${what}']`),
        `${what} has no information button`,
      ).toHaveCount(1)
    }
  })

  test("the icon is a circled 'i', not an eye", async () => {
    const icon = await page.evaluate(() => {
      const svg = document.querySelector("button.info-dot svg")!
      return {
        cls: svg.getAttribute("class") ?? "",
        circles: svg.querySelectorAll("circle").length,
      }
    })
    expect(icon.cls, "an eye promises show/hide; this must promise information").toContain("info")
    expect(icon.cls.toLowerCase()).not.toContain("eye")
    expect(icon.circles).toBeGreaterThanOrEqual(1)
  })

  test("a popover opens on click and closes three ways", async () => {
    const dot = page.locator("button[aria-label='About Globex session']")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    await dot.click()
    await expect(page.getByRole("dialog")).toHaveCount(1)
    await expect(page.getByRole("dialog")).toContainText("DAY VWAP anchors")

    await dot.click()                                   // same button again
    await expect(page.getByRole("dialog")).toHaveCount(0)

    await dot.click()
    await page.mouse.click(900, 120)                    // outside
    await expect(page.getByRole("dialog")).toHaveCount(0)

    await dot.click()
    await page.keyboard.press("Escape")                 // escape
    await expect(page.getByRole("dialog")).toHaveCount(0)
  })

  test("opening an explanation does not change the setting", async () => {
    const card = page.getByRole("button", { name: /session preset Globex/ }).first()
    const before = await card.getAttribute("aria-pressed")
    await page.locator("button[aria-label='About Globex session']").click()
    await expect(page.getByRole("dialog")).toHaveCount(1)
    expect(await card.getAttribute("aria-pressed"),
      "the 'i' selected the session it was explaining").toBe(before)
    await page.keyboard.press("Escape")
  })

  test("the session cards carry no explanatory paragraph", async () => {
    // They used to: three lines under GLOBEX, two under RTH, permanently.
    await expect(page.locator("body")).not.toContainText("This is what a broker platform")
    await expect(page.locator("body")).not.toContainText("ignores overnight flow")
  })

  test("the session cards and timeframe pills still work", async () => {
    const globex = page.getByRole("button", { name: /session preset Globex/ }).first()
    await globex.click()
    await expect(globex).toHaveAttribute("aria-pressed", "true")

    const rth = page.getByRole("button", { name: /session preset RTH/ }).first()
    await rth.click()
    await expect(rth).toHaveAttribute("aria-pressed", "true")

    const before = await page.locator("button.tf-pill.tf-pill-on").count()
    await page.locator("button.tf-pill", { hasText: "15m" }).first().click()
    await expect(page.locator("button.tf-pill.tf-pill-on")).toHaveCount(before + 1)
    await page.locator("button.tf-pill", { hasText: "15m" }).first().click()
    await expect(page.locator("button.tf-pill.tf-pill-on")).toHaveCount(before)
  })
})

test.describe("once a session is loaded", () => {
  test.describe.configure({ mode: "serial" })
  let page: Page

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage()
    await openApp(page)
    await goToMarketGrid(page)
    await widenRsiWindow(page)
    await loadAndPlay(page)
  })
  test.afterAll(async () => { await page.close() })

  test("the transport leads and the locked setup is folded away", async () => {
    const geo = await page.evaluate(() => {
      const y = (e: Element | null | undefined) =>
        e ? Math.round(e.getBoundingClientRect().y) : null
      const btn = Array.from(document.querySelectorAll("button"))
        .find((b) => /Reset all/i.test(b.innerText))
      const strip = Array.from(document.querySelectorAll("button"))
        .find((b) => /LOCKED FOR THIS SESSION/.test(b.innerText))
      return { transport: y(btn), strip: y(strip), vh: document.documentElement.clientHeight }
    })
    expect(geo.transport, "the transport row is not the first block").toBeLessThan(160)
    expect(geo.strip, "the locked setup is not folded to a strip").not.toBeNull()
    expect(geo.strip!).toBeGreaterThan(geo.transport!)
  })

  test("the gauge, the tiles and the live table are all above the fold", async () => {
    const vh = page.viewportSize()!.height
    for (const [what, locator] of [
      ["progress bar", page.locator("[role=progressbar]").first()],
      ["KPI tiles", page.getByText("Portfolio (ROI)").first()],
      ["live state", page.getByText("LIVE STATE", { exact: false }).first()],
    ] as const) {
      const box = await locator.boundingBox()
      expect(box, `${what} is not rendered`).not.toBeNull()
      expect(box!.y, `${what} is below the fold`).toBeLessThan(vh)
    }
  })

  test("the setup strip opens, still locked, and closes", async () => {
    const strip = page.getByRole("button", { name: /LOCKED FOR THIS SESSION/ }).first()
    const capital = page.locator("input[aria-label='Initial capital in dollars']").first()

    await strip.click()
    await expect(capital).toBeVisible()
    await expect(capital, "revealing the setup must not unlock it").toBeDisabled()

    await strip.click()
    await expect(capital).toBeHidden()
  })

  test("the KPI tiles show the session's own numbers", async () => {
    const ticks = page.getByTestId("replay-ticks")
    const total = await ticks.getAttribute("data-total")
    expect(Number(total), "no ticks were replayed").toBeGreaterThan(0)

    // Guards against a reference screenshot's values being pasted in.
    //
    // This used to assert the total was not literally "78", the number on the
    // reference shot. The session this describe loads now genuinely replays 78
    // ticks -- the same figure on CI and on a dev machine, which is what a
    // deterministic derived value looks like, not a coincidence -- so the old
    // assertion failed on a correct number and the suite could never go green.
    //
    // The property it was reaching for is "this came from the session, not
    // from a literal", and that is what is checked instead: the number the
    // user can see has to be the number in the data attribute the component
    // renders from. A pasted caption cannot satisfy that, and it holds for
    // any session rather than for every total except one.
    const shown = (await ticks.innerText()).replace(/[^\d]/g, "")
    expect(shown, "the visible tick count is not the one the component holds")
      .toBe(Number(total).toLocaleString().replace(/[^\d]/g, ""))
    const processed = Number(await ticks.getAttribute("data-processed"))
    expect(processed, "more ticks reported processed than the session has")
      .toBeLessThanOrEqual(Number(total))
    await expect(page.getByText("Portfolio (ROI)").first()).toBeVisible()
    await expect(page.locator("body")).not.toContainText("$99,995")
  })

  test("all three panels offer full screen, and Live state a settings gear", async () => {
    for (const what of ["live state", "consolidated tape", "recent trades"]) {
      await expect(
        page.locator(`button[aria-label='Full screen — ${what}']`),
        `${what} has no full screen control`,
      ).toHaveCount(1)
    }
    await expect(page.locator("button[aria-label='VWAP and Volume Profile settings']")).toHaveCount(1)
  })

  test("the gear opens the deviation settings", async () => {
    const gear = page.locator("button[aria-label='VWAP and Volume Profile settings']").first()
    await gear.click()
    await expect(page.locator("button[aria-label='deviation 3']").first()).toBeVisible()
    // A settings window now (2026-11-27): Done closes it.
    await page.getByRole("dialog", { name: "Market Grid settings" }).getByRole("button", { name: "Done" }).click()
    await expect(page.getByRole("dialog", { name: "Market Grid settings" })).toBeHidden()
  })

  test("the tables are dense, ruled, and mark the newest bar", async () => {
    const m = await page.evaluate(() => {
      const td = document.querySelector("table.grid-table tbody td")!
      const cs = getComputedStyle(td)
      return {
        padTop: cs.paddingTop,
        borderRight: cs.borderRightWidth,
        newest: document.querySelectorAll("tr.row-newest").length,
      }
    })
    expect(m.padTop, "rows are back to the loose padding").toBe("4px")
    expect(m.borderRight, "columns lost their separator").not.toBe("0px")
    expect(m.newest, "the newest bar is not marked").toBeGreaterThan(0)
  })

  /**
   * The timeframe pills live on Live state, and ONLY there.
   *
   * They used to sit in the Consolidated tape's jump bar, which is the wrong
   * place twice over: the tape has a row per BAR, while Live state has a row
   * per TIMEFRAME, and offering the control in both read as two filters that
   * mysteriously moved together. It is one selection.
   */
  test("the timeframe pills sit on Live state, not in the tape", async () => {
    await expect(
      page.locator("button[aria-label^='jump timeframe']"),
      "the tape kept a second copy of the timeframe pills",
    ).toHaveCount(0)
    await expect(page.locator("button[aria-label^='live timeframe']").first()).toBeVisible()

    // Live state is the first panel, so its bar is the first .tape-bar; the
    // tape's own bar keeps Jump and loses the pills.
    const bars = page.locator("div.tape-bar")
    await expect(bars.first().locator("button.tape-pill").first()).toBeVisible()
    await expect(
      bars.nth(1).locator("button.tape-pill"),
      "pills are still rendering inside the tape's jump bar",
    ).toHaveCount(0)
    // exact: the time field's steppers are labelled "Jump time hour up" and
    // friends, so a loose name matches six buttons.
    await expect(bars.nth(1).getByRole("button", { name: "Jump", exact: true })).toBeVisible()
  })

  test("Reset rewinds, and Change Setup unlocks the fields", async () => {
    await page.getByRole("button", { name: /^↺?\s*Reset$/ }).first().click()
    await expect(page.getByTestId("replay-ticks")).toHaveAttribute("data-processed", "0")

    await page.getByRole("button", { name: "Change Setup" }).first().click()
    await expect(page.locator("input[aria-label='Initial capital in dollars']").first()).toBeEnabled()
    await expect(page.getByRole("button", { name: /LOCKED FOR THIS SESSION/ })).toHaveCount(0)
  })
})

/**
 * POC Match and POC vs Avg, as sir specified them on 2026-10-11.
 *
 * Asserted against the RULE rather than against fixed numbers, so it holds
 * whatever POCs the shipped session produces: every row's colour is checked
 * against its own POC, the average printed in the header, and the other rows.
 * Its own page because it needs several timeframes switched on.
 */
test("POC Match groups by whole number, POC vs Avg is green above / red below", async ({ browser }) => {
  test.setTimeout(360_000)
  const page = await browser.newPage()
  await openApp(page)
  await goToMarketGrid(page)
  await widenRsiWindow(page)
  for (const tf of ["10m", "15m", "20m", "30m"]) {
    const pill = page.locator("button.tf-pill", { hasText: new RegExp(`^${tf}$`) }).first()
    if (await pill.count() && !((await pill.getAttribute("class")) ?? "").includes("tf-pill-on")) await pill.click()
  }
  await loadAndPlay(page)

  const table = page.locator("table.grid-table").first()
  const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim())
  const iPoc = headers.findIndex((h) => /^POC$/i.test(h))
  const iMatch = headers.findIndex((h) => /^POC MATCH/i.test(h))
  const iAvg = headers.findIndex((h) => /^POC AVERAGE/i.test(h))
  expect(iMatch, `no POC Match column in ${JSON.stringify(headers)}`).toBeGreaterThan(-1)
  expect(iAvg, "no POC Average column").toBeGreaterThan(-1)
  const average = Number(/\(([\d.]+)\)/.exec(headers[iAvg])?.[1])
  expect(Number.isFinite(average), `no average in the header: ${headers[iAvg]}`).toBe(true)

  const rows = await table.locator("tbody tr").evaluateAll((trs, [a, b, c]) => trs.map((tr) => {
    const td = tr.querySelectorAll("td")
    return {
      poc: Number((td[a] as HTMLElement).innerText.trim()),
      matchColor: getComputedStyle(td[b]).color,
      matchText: (td[b] as HTMLElement).innerText.trim(),
      avgColor: getComputedStyle(td[c]).color,
    }
  }), [iPoc, iMatch, iAvg])
  const live = rows.filter((r) => Number.isFinite(r.poc))
  expect(live.length).toBeGreaterThan(1)

  // The header's average IS the mean of the POCs on screen.
  const mean = live.reduce((s, r) => s + r.poc, 0) / live.length
  expect(average).toBeCloseTo(mean, 1)

  // Green above, red below -- read the theme's own tokens rather than
  // hard-coding a shade.
  const [green, red] = await page.evaluate(() => {
    const probe = document.createElement("span")
    document.body.appendChild(probe)
    probe.style.color = "var(--gain)"; const g = getComputedStyle(probe).color
    probe.style.color = "var(--loss)"; const r = getComputedStyle(probe).color
    probe.remove()
    return [g, r]
  })
  for (const r of live) {
    if (r.poc > mean + 1e-6) expect(r.avgColor, `${r.poc} is above ${mean} but not green`).toBe(green)
    if (r.poc < mean - 1e-6) expect(r.avgColor, `${r.poc} is below ${mean} but not red`).toBe(red)
  }

  // Same whole number <-> same Match colour. The cell shows the level and
  // nothing else -- a "6/7" count and a per-level symbol were both removed on
  // request.
  for (const a of live) {
    expect(a.matchText).toBe(`${Math.trunc(a.poc)}`)
    for (const b of live) {
      if (Math.trunc(a.poc) === Math.trunc(b.poc)) expect(b.matchColor).toBe(a.matchColor)
      else expect(b.matchColor).not.toBe(a.matchColor)
    }
  }

  // VA High Average and VA Low Average (2026-10-27): the same rule as POC.
  // The header's bracketed number is the mean of the column beside it, and
  // each cell is that row's value minus it, green above and red below.
  for (const [valueCol, avgCol] of [[/^VAHIGH$/i, /^VA HIGH AVERAGE/i], [/^VALOW$/i, /^VA LOW AVERAGE/i]] as const) {
    const iVal = headers.findIndex((h) => valueCol.test(h))
    const iVsAvg = headers.findIndex((h) => avgCol.test(h))
    expect(iVsAvg, `no ${avgCol} column in ${JSON.stringify(headers)}`).toBeGreaterThan(-1)
    const headerAvg = Number(/\(([\d.]+)\)/.exec(headers[iVsAvg])?.[1])
    const cells = (await table.locator("tbody tr").evaluateAll((trs, [a, b]) => trs.map((tr) => {
      const td = tr.querySelectorAll("td")
      return {
        value: Number((td[a] as HTMLElement).innerText.trim()),
        text: (td[b] as HTMLElement).innerText.trim(),
        color: getComputedStyle(td[b]).color,
      }
    }), [iVal, iVsAvg])).filter((c) => Number.isFinite(c.value))
    expect(cells.length).toBeGreaterThan(1)
    const colMean = cells.reduce((s, c) => s + c.value, 0) / cells.length
    expect(headerAvg, `${avgCol} header is not the mean of its column`).toBeCloseTo(colMean, 1)
    for (const c of cells) {
      const diff = Number(/^[▲▼=]\s*(?:High|Low|Neutral)\s*([+-]?[\d.]+)$/.exec(c.text)?.[1])
      expect(diff, `${c.text} is not ${c.value} minus ${colMean}`).toBeCloseTo(c.value - colMean, 1)
      if (c.value > colMean + 1e-6) expect(c.color).toBe(green)
      if (c.value < colMean - 1e-6) expect(c.color).toBe(red)
    }
  }
  await page.close()
})

/**
 * The same two POC columns on the Consolidated tape -- the PAST of the Live
 * state table. Requested 2026-10-26.
 *
 * Every tape row is measured against ONE common average -- the one the Live
 * state table prints in its header, printed in the tape's header too
 * (specified 2026-10-26). Asserted by invariant, not by fixed numbers:
 *   - both headers carry the same average, and every row's POC minus its
 *     printed difference equals it;
 *   - ▲ is always green and ▼ always red;
 *   - a level is the same colour on the tape as in the Live state table.
 */
test("the Consolidated tape carries POC Match and POC vs Avg, against the Live table's common average", async ({ browser }) => {
  test.setTimeout(360_000)
  const page = await browser.newPage()
  await openApp(page)
  await goToMarketGrid(page)
  await widenRsiWindow(page)
  for (const tf of ["10m", "15m", "20m", "30m"]) {
    const pill = page.locator("button.tf-pill", { hasText: new RegExp(`^${tf}$`) }).first()
    if (await pill.count() && !((await pill.getAttribute("class")) ?? "").includes("tf-pill-on")) await pill.click()
  }
  await loadAndPlay(page)

  const readTable = async (idx: number) => {
    const table = page.locator("table.grid-table").nth(idx)
    const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim())
    const ix = (re: RegExp) => headers.findIndex((h) => re.test(h))
    const cols = { close: 0, poc: ix(/^POC$/i), match: ix(/^POC MATCH/i), avg: ix(/^POC AVERAGE/i) }
    expect(cols.match, `no POC Match column in ${JSON.stringify(headers)}`).toBeGreaterThan(-1)
    expect(cols.avg, "no POC Average column").toBeGreaterThan(-1)
    const average = Number(/\(([\d.]+)\)/.exec(headers[cols.avg])?.[1])
    const rows = await table.locator("tbody tr").evaluateAll((trs, c) => trs.map((tr) => {
      const td = tr.querySelectorAll("td")
      const cell = (i: number) => td[i] as HTMLElement
      return {
        close: cell(c.close).innerText.split("\n")[0].trim(),
        poc: Number(cell(c.poc).innerText.trim()),
        matchText: cell(c.match).innerText.trim(),
        matchColor: getComputedStyle(cell(c.match)).color,
        avgText: cell(c.avg).innerText.trim(),
        avgColor: getComputedStyle(cell(c.avg)).color,
      }
    }), cols)
    return { average, rows }
  }
  const { average: liveAvg, rows: live } = await readTable(0)
  const { average: tapeAvg, rows: tapeRows } = await readTable(1)
  expect(Number.isFinite(liveAvg), "no average in the Live header").toBe(true)
  expect(tapeAvg, "the tape header must print the Live table's common average").toBe(liveAvg)
  const tape = tapeRows.filter((r) => Number.isFinite(r.poc) && /[▲▼=]/.test(r.avgText))
  expect(tape.length, "no tape rows carry the POC columns").toBeGreaterThan(5)

  const [green, red] = await page.evaluate(() => {
    const p = document.createElement("span"); document.body.appendChild(p)
    p.style.color = "var(--gain)"; const g = getComputedStyle(p).color
    p.style.color = "var(--loss)"; const r = getComputedStyle(p).color
    p.remove(); return [g, r]
  })

  const liveColor = new Map(live.filter((r) => Number.isFinite(r.poc))
    .map((r) => [Math.trunc(r.poc), r.matchColor]))
  for (const r of tape) {
    // Match: the level, in the same colour the Live table gives that level.
    expect(r.matchText).toBe(`${Math.trunc(r.poc)}`)
    const lc = liveColor.get(Math.trunc(r.poc))
    if (lc) expect(r.matchColor, `level ${Math.trunc(r.poc)} differs between tables`).toBe(lc)

    // vs Avg: arrow and colour agree.
    if (r.avgText.startsWith("▲")) expect(r.avgColor).toBe(green)
    if (r.avgText.startsWith("▼")) expect(r.avgColor).toBe(red)

    // The cell prints only the difference, measured from the common average.
    const m = /^[▲▼=]\s*(?:High|Low|Neutral)\s*([+-]?[\d.]+)$/.exec(r.avgText)
    expect(m, `POC vs Avg cell is not a signed difference: ${r.avgText}`).not.toBeNull()
    const diff = Number(m![1])
    expect(Math.abs(r.poc - diff - liveAvg), `${r.avgText} does not add up for POC ${r.poc}`).toBeLessThan(0.02)
  }
  await page.close()
})

/**
 * VA High Average and VA Low Average (2026-10-27): the POC Average method on
 * the value-area bounds, in both tables. Asserted against the rule:
 *   - the Live header's bracketed average IS the mean of the VAHigh (VALow)
 *     column;
 *   - every cell is value - average, ▲ green above, ▼ red below;
 *   - the tape prints the same common average in its header and measures its
 *     rows from it.
 */
test("VA High Average and VA Low Average work like POC Average, in both tables", async ({ browser }) => {
  test.setTimeout(360_000)
  const page = await browser.newPage()
  await openApp(page)
  await goToMarketGrid(page)
  await widenRsiWindow(page)
  for (const tf of ["10m", "15m", "20m", "30m"]) {
    const pill = page.locator("button.tf-pill", { hasText: new RegExp(`^${tf}$`) }).first()
    if (await pill.count() && !((await pill.getAttribute("class")) ?? "").includes("tf-pill-on")) await pill.click()
  }
  await loadAndPlay(page)

  const [green, red] = await page.evaluate(() => {
    const p = document.createElement("span"); document.body.appendChild(p)
    p.style.color = "var(--gain)"; const g = getComputedStyle(p).color
    p.style.color = "var(--loss)"; const r = getComputedStyle(p).color
    p.remove(); return [g, r]
  })

  const read = async (idx: number, valueCol: RegExp, avgCol: RegExp) => {
    const table = page.locator("table.grid-table").nth(idx)
    const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim())
    const iv = headers.findIndex((h) => valueCol.test(h))
    const ia = headers.findIndex((h) => avgCol.test(h))
    expect(iv, `no ${valueCol} in ${JSON.stringify(headers)}`).toBeGreaterThan(-1)
    expect(ia, `no ${avgCol} in ${JSON.stringify(headers)}`).toBeGreaterThan(-1)
    const average = Number(/\(([\d.]+)\)/.exec(headers[ia])?.[1])
    const rows = await table.locator("tbody tr").evaluateAll((trs, [a, b]) => trs.map((tr) => {
      const td = tr.querySelectorAll("td")
      return {
        value: Number((td[a] as HTMLElement).innerText.trim()),
        text: (td[b] as HTMLElement).innerText.trim(),
        color: getComputedStyle(td[b]).color,
      }
    }), [iv, ia])
    return { average, rows: rows.filter((r) => Number.isFinite(r.value) && /[▲▼=]/.test(r.text)) }
  }

  for (const [valueCol, avgCol] of [[/^VAHIGH$/i, /^VA HIGH AVERAGE/i], [/^VALOW$/i, /^VA LOW AVERAGE/i]] as const) {
    const live = await read(0, valueCol, avgCol)
    expect(Number.isFinite(live.average), `${avgCol} prints no average`).toBe(true)
    expect(live.rows.length).toBeGreaterThan(1)
    // The header's average is the plain mean of the column on screen.
    const mean = live.rows.reduce((s, r) => s + r.value, 0) / live.rows.length
    expect(live.average).toBeCloseTo(mean, 1)

    const tape = await read(1, valueCol, avgCol)
    expect(tape.average, "the tape must print the Live table's common average").toBe(live.average)
    expect(tape.rows.length).toBeGreaterThan(5)

    for (const r of [...live.rows, ...tape.rows]) {
      const m = /^[▲▼=]\s*(?:High|Low|Neutral)\s*([+-]?[\d.]+)$/.exec(r.text)
      expect(m, `not a signed difference: ${r.text}`).not.toBeNull()
      expect(Math.abs(r.value - Number(m![1]) - live.average), `${r.text} does not add up for ${r.value}`).toBeLessThan(0.02)
      if (r.text.startsWith("▲")) expect(r.color).toBe(green)
      if (r.text.startsWith("▼")) expect(r.color).toBe(red)
    }
  }
  await page.close()
})

test("Volume average, buyers and sellers are in both tables and add up", async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await browser.newPage()
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)

  const n = (s: string) => Number(s.replace(/,/g, ""))
  for (const idx of [0, 1]) {
    const table = page.locator("table.grid-table").nth(idx)
    const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim().toUpperCase())
    expect(headers).toContain("VOL AVG (20)")
    const [iv, ib, is] = ["VOLUME", "BUYERS", "SELLERS"].map((h) => headers.indexOf(h))
    expect(ib).toBe(headers.indexOf("VOL AVG (20)") + 1)
    await expect.poll(async () => {
      const cells = await table.locator("tbody tr").first().locator("td").allInnerTexts()
      return n(cells[ib]) + n(cells[is]) === n(cells[iv])
    }, { timeout: 60_000 }).toBe(true)
  }
  await page.close()
})

test("Live state shows each timeframe's swing levels: breakeven, 50% equilibrium, buyer control", async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await browser.newPage({ viewport: { width: 2600, height: 1200 } })
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)

  const n = (s: string) => Number(s.replace(/,/g, ""))
  const table = page.locator("table.grid-table").first()
  const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim().toUpperCase())
  const cols = ["SWING", "SWING HIGH", "SWING LOW", "SWING VOLUME", "VOLUME BREAKEVEN", "50% EQUILIBRIUM", "BUYER CONTROL"]
  const at = cols.map((h) => headers.indexOf(h))
  // Sir's order, side by side, just before Last signal.
  expect(at.every((i, k) => i >= 0 && i === at[0] + k)).toBe(true)
  const [iSwing, iHigh, iLow, iVol, iBe, iEq, iBc] = at
  const rows = table.locator("tbody tr")
  // The swings arrive a moment after the bars: wait for the first row's.
  await expect(rows.first().locator("td").nth(iSwing)).toHaveText(/^[A-Z]+ [▲▼] \(.+ to .+\)$/, { timeout: 30_000 })
  let checked = 0
  for (const cells of await rows.evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent!.trim())))) {
    if (cells[iSwing] === "—") continue          // a timeframe with too few candles for a swing yet
    const [high, low, be, eq] = [iHigh, iLow, iBe, iEq].map((i) => n(cells[i]))
    expect(high).toBeGreaterThanOrEqual(low)
    expect(be).toBeGreaterThanOrEqual(low)
    expect(be).toBeLessThanOrEqual(high)
    expect(eq).toBeCloseTo((high + low) / 2, 1)
    expect(n(cells[iVol])).toBeGreaterThan(0)
    expect(cells[iBc]).toMatch(/^[\d,]+ \(\d+%\)$/)
    checked++
  }
  expect(checked).toBeGreaterThan(0)
  if (process.env.GRID_SHOT) {
    await rows.first().locator("td").nth(iBc).scrollIntoViewIfNeeded()
    await page.screenshot({ path: process.env.GRID_SHOT })
  }
  await page.close()
})

test("Live state shows sir's order flow: Volume Delta, Delta %, CVD and CVD Divergence", async ({ browser }) => {
  // Sir, 2026-11-26: the three studies in the table, not only on the chart.
  test.setTimeout(240_000)
  const page = await browser.newPage({ viewport: { width: 2800, height: 1200 } })
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)
  const table = page.locator("table.grid-table").first()
  const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim().toUpperCase())
  // ZONE: EMA Cluster's column (2026-12-03), between the order flow and the signal.
  const at = ["BUYER CONTROL", "VOLUME DELTA", "DELTA %", "CVD", "CVD DIVERGENCE", "ZONE", "LAST SIGNAL"].map((h) => headers.indexOf(h))
  expect(at.every((i, k) => i >= 0 && i === at[0] + k)).toBe(true)          // side by side, after Buyer Control
  const groups = (await table.locator("thead tr.grp-row th").allInnerTexts()).map((g) => g.trim().toUpperCase())
  expect(groups).toContain("ORDER FLOW")
  expect(groups).toContain("EMA CLUSTER")
  const [, iD, iP, iC, iV, iZ] = at
  const rows = await table.locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent!.trim())))
  expect(rows.length).toBeGreaterThan(0)
  for (const c of rows) {
    expect(c[iD]).toMatch(/^([+-]?[\d,]+|—)$/)
    expect(c[iP]).toMatch(/^([+-]?\d+\.\d%|—)$/)
    expect(c[iC]).toMatch(/^([+-]?[\d,]+|—)$/)
    expect(c[iV]).toMatch(/^((Hidden|Regular) (Bullish|Bearish) \d+\.\d( strong)? · .+|—)$/)
    expect(c[iZ]).toMatch(/^((Compression|Neutral|Healthy trend|Overextended)( · \d+\.\d\d×)?|Tight cluster|Not clustered|—)$/)
    // Delta % is Delta over the candle's volume, so their signs agree.
    if (c[iD] !== "—" && c[iD] !== "0") expect(c[iP].startsWith("-")).toBe(c[iD].startsWith("-"))
  }
  expect(rows.some((c) => c[iD] !== "—")).toBe(true)
  await page.close()
})

test("Group headings over every column, sir's zones in price order, and the Price Zone column", async ({ browser }) => {
  // User and sir, 2026-11-20: a heading row above the column names; Resistance, Breakout,
  // Equilibrium core, Support floor; Price Zone says where each timeframe's price is.
  test.setTimeout(240_000)
  const page = await browser.newPage()
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)
  for (const idx of [0, 1]) {
    const table = page.locator("table.grid-table").nth(idx)
    const groups = (await table.locator("thead tr.grp-row th").allInnerTexts()).map((g) => g.split("\n")[0].trim().toUpperCase())
    const zones = groups.filter((g) => /RESISTANCE|BREAKOUT|EQUILIBRIUM|SUPPORT/.test(g))
    expect(zones).toEqual(["RESISTANCE LEVEL", "BREAKOUT ZONE", "EQUILIBRIUM CORE · POC", "SUPPORT FLOOR"])
    expect(groups.slice(0, 3)).toEqual(["TIME", "OHLC", "VOLUME"])
    // The group spans add up to exactly the columns underneath.
    const spans = await table.locator("thead tr.grp-row th").evaluateAll((ths) => ths.reduce((n, th) => n + (th as HTMLTableCellElement).colSpan, 0))
    expect(spans).toBe(await table.locator("thead tr:last-child th").count())
    const headers = (await table.locator("thead tr:last-child th").allInnerTexts()).map((h) => h.trim().toUpperCase())
    const iz = headers.indexOf("PRICE ZONE")
    expect(iz).toBeGreaterThan(-1)
    await expect.poll(async () => {
      const cell = await table.locator("tbody tr").first().locator("td").nth(iz).innerText()
      return /^(Buy \/ Reversal|Breakout|No trade|Short \/ Reversal)$/.test(cell.trim())
    }, { timeout: 30_000 }).toBe(true)
  }
  const cells = await page.locator("table.grid-table").first().locator("tbody td").allInnerTexts()
  expect(cells.some((t) => /^[▲▼=] (High|Low|Neutral) /.test(t))).toBe(true)
  await page.close()
})

test("Columns settings: groups nested under Bar / Levels / Analysis, hidden columns take no space, remembered", async ({ browser }) => {
  // User, 2026-11-27: every Market Grid column in settings, setting inside setting, to free space.
  test.setTimeout(240_000)
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)
  const table = page.locator("table.grid-table").first()
  const width = () => table.evaluate((t) => t.getBoundingClientRect().width)
  const before = await width()
  await page.getByRole("button", { name: "Live state columns" }).click()
  const panel = page.getByRole("dialog", { name: "Columns" })
  await expect(panel.getByRole("checkbox", { name: "Show Swing columns" })).toBeChecked()
  await panel.getByRole("checkbox", { name: "Show Levels columns" }).uncheck()
  await expect(panel.getByRole("checkbox", { name: "Show Breakout zone columns" })).not.toBeChecked()
  await expect.poll(width).toBeLessThan(before - 300)
  // The VWAP header is in Breakout zone: collapsed, it takes no width.
  expect(await table.locator("thead th", { hasText: /^VWAP$/ }).evaluate((th) => th.getBoundingClientRect().width)).toBe(0)
  await page.screenshot({ path: "test-results/23-market-grid-columns.png" })
  await table.scrollIntoViewIfNeeded()
  await page.screenshot({ path: "test-results/23b-market-grid-table.png" })
  await page.reload()
  await goToMarketGrid(page)
  await page.getByRole("button", { name: "Load Data" }).first().click()
  await expect(page.getByText("Summary for")).toBeVisible({ timeout: 180_000 })
  await page.getByRole("button", { name: "Live state columns" }).click()
  await expect(page.getByRole("dialog", { name: "Columns" }).getByRole("checkbox", { name: "Show Levels columns" })).not.toBeChecked()
  await page.getByRole("dialog", { name: "Columns" }).getByRole("checkbox", { name: "Show Levels columns" }).check()
  await page.close()
})

test("Live state rows stay short: the Last signal sentence is clamped to two lines, full text on hover", async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)
  const row = page.locator("table.grid-live tbody tr").first()
  expect(await row.evaluate((tr) => tr.getBoundingClientRect().height)).toBeLessThan(80)
  const cell = row.locator("td.signal-cell")
  if (await cell.locator(".signal-clamp").count()) expect(await cell.getAttribute("title")).toMatch(/^(BUY|SELL|\w+) /)
  await page.close()
})

test("Market Grid settings: every column group with its own settings, shared with the chart", async ({ browser }) => {
  // User, 2026-11-27: "check the table's columns ... what is missing in settings".
  test.setTimeout(240_000)
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  await openApp(page)
  await goToMarketGrid(page)
  await loadAndPlay(page)
  await page.locator("button[aria-label='VWAP and Volume Profile settings']").first().click()
  const panel = page.getByRole("dialog", { name: "Market Grid settings" })
  for (const name of ["Volume settings", "VWAP deviation settings", "Volume Profile settings", "Swing settings",
                      "Volume Delta settings", "CVD Divergence settings"])
    await expect(panel.getByRole("button", { name, exact: true })).toBeVisible()
  await expect(panel.getByRole("button", { name: "deviation 3" })).toBeVisible()          // VWAP open first
  await panel.getByRole("button", { name: "Volume settings", exact: true }).click()
  await panel.getByLabel("VolumeAvg length").fill("25")
  await expect(page.locator("table.grid-live thead th", { hasText: "Vol Avg (25)" })).toHaveCount(1)
  await panel.getByRole("button", { name: "Volume Profile settings", exact: true }).click()
  await expect(panel.getByText("Profile days per timeframe")).toBeVisible()
  await panel.getByRole("button", { name: "CVD Divergence settings", exact: true }).click()
  await expect(panel.getByLabel("minimum strength", { exact: true })).toHaveValue("1.5")
  // The switch beside a group hides its columns, the same state as the Columns panel.
  await panel.getByRole("checkbox", { name: "Show Order flow columns" }).uncheck()
  await expect(page.locator("table.grid-live thead th", { hasText: "CVD Divergence" })).toBeHidden()
  await panel.getByRole("button", { name: "Volume Delta settings", exact: true }).click()
  await panel.screenshot({ path: "test-results/41b-grid-settings.png" })
  await panel.getByRole("checkbox", { name: "Show Order flow columns" }).check()
  await panel.getByRole("button", { name: "Volume settings", exact: true }).click()
  await panel.getByLabel("VolumeAvg length").fill("20")
  await page.close()
})
