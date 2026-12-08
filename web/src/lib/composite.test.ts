import { describe, expect, it } from "vitest"

import { computeComposite, TIERS, type TfLevels } from "./composite"

/** Every timeframe of a tier at the same levels, POC volume 100. */
function at(levels: Record<string, [number, number, number, number?]>): Record<string, TfLevels> {
  return Object.fromEntries(Object.entries(levels).map(([tf, [poc, vah, val, v]]) =>
    [tf, { poc, vah, val, pocVolume: v ?? 100 }]))
}

const ALL = [...TIERS.macro, ...TIERS.meso, ...TIERS.micro]

function flat(poc: number, vah: number, val: number) {
  return at(Object.fromEntries(ALL.map((tf) => [tf, [poc, vah, val]])))
}

describe("tiers (sir 2026-12-08: 3m in Micro, 25m in Meso)", () => {
  it("Macro 60/45/30, Meso 25/20/15/10, Micro 5/3/1", () => {
    expect(TIERS.macro).toEqual(["1h", "45m", "30m"])
    expect(TIERS.meso).toEqual(["25m", "20m", "15m", "10m"])
    expect(TIERS.micro).toEqual(["5m", "3m", "1m"])
  })
})

describe("Option A, equal-weighted tier composite", () => {
  it("is the plain mean of POC, VAH and VAL over the tier's timeframes", () => {
    const r = computeComposite(at({ "1h": [100, 110, 90], "45m": [103, 112, 94], "30m": [106, 114, 95] }), 10)
    expect(r.tiers.macro!.poc).toBeCloseTo(103)
    expect(r.tiers.macro!.vah).toBeCloseTo(112)
    expect(r.tiers.macro!.val).toBeCloseTo(93)
    expect(r.tiers.macro!.tfs).toEqual(["1h", "45m", "30m"])
  })

  it("uses the timeframes it has and reports which; a tier with none is null", () => {
    const r = computeComposite(at({ "1h": [100, 110, 90] }), 10)
    expect(r.tiers.macro!.tfs).toEqual(["1h"])
    expect(r.tiers.meso).toBeNull()
  })
})

describe("Option B, volume-weighted POC", () => {
  it("weights each POC by the volume traded at it", () => {
    // (100*300 + 110*100) / 400 = 102.5
    const r = computeComposite(at({ "1h": [100, 105, 95, 300], "45m": [110, 115, 105, 100] }), 10)
    expect(r.tiers.macro!.pocVolume).toBeCloseTo(102.5)
  })

  it("feeds the rest of the calculation when chosen", () => {
    const lv = { ...flat(100, 110, 90), ...at({ "1h": [100, 110, 90, 300], "45m": [110, 115, 105, 100], "30m": [110, 115, 105, 0] }) }
    expect(computeComposite(lv, 10, { tierWeighting: "volume" }).tiers.macro!.used).toBeCloseTo(102.5)
    expect(computeComposite(lv, 10).tiers.macro!.used).toBeCloseTo(320 / 3)
  })
})

describe("Global composite", () => {
  it("is the mean over every timeframe present", () => {
    const lv = { ...flat(100, 110, 90), "1m": { poc: 111, vah: 121, val: 101, pocVolume: 1 } }
    const g = computeComposite(lv, 10).global!
    expect(g.poc).toBeCloseTo(100 + 11 / 10)
    expect(g.tfs).toHaveLength(10)
  })

  it("tier-balanced: 0.50 Macro + 0.35 Meso + 0.15 Micro", () => {
    const lv = at({
      ...Object.fromEntries(TIERS.macro.map((t) => [t, [100, 110, 90]])),
      ...Object.fromEntries(TIERS.meso.map((t) => [t, [120, 130, 110]])),
      ...Object.fromEntries(TIERS.micro.map((t) => [t, [140, 150, 130]])),
    })
    const r = computeComposite(lv, 10, { globalWeighting: "tier" })
    expect(r.global!.poc).toBeCloseTo(0.5 * 100 + 0.35 * 120 + 0.15 * 140)
  })
})

describe("convergence and the Institutional Anchor Zone", () => {
  it("epsilon = c x ATR(14) of 15m, c 0.20 by default", () => {
    expect(computeComposite(flat(100, 110, 90), 10).epsilon).toBeCloseTo(2)
    expect(computeComposite(flat(100, 110, 90), 10, { c: 0.25 }).epsilon).toBeCloseTo(2.5)
  })

  it("Macro and Meso POCs within epsilon give an anchor: midpoint and min/max bounds", () => {
    const lv = at({
      ...Object.fromEntries(TIERS.macro.map((t) => [t, [100, 110, 90]])),
      ...Object.fromEntries(TIERS.meso.map((t) => [t, [101.5, 110, 90]])),
    })
    const a = computeComposite(lv, 10).anchor!
    expect(a.deltaPoc).toBeCloseTo(1.5)
    expect(a.converged).toBe(true)
    expect(a.core).toBeCloseTo(100.75)
    expect([a.low, a.high]).toEqual([100, 101.5])
    expect(a.tight).toBe(true)
  })

  it("no anchor when the POCs are further apart than epsilon", () => {
    const lv = at({
      ...Object.fromEntries(TIERS.macro.map((t) => [t, [100, 110, 90]])),
      ...Object.fromEntries(TIERS.meso.map((t) => [t, [105, 110, 90]])),
    })
    expect(computeComposite(lv, 10).anchor!.converged).toBe(false)
  })

  it("tightness fails when a tier's own POCs spread more than epsilon (population sigma)", () => {
    const lv = { ...flat(100, 110, 90), ...at({ "1h": [96, 110, 90], "45m": [100, 110, 90], "30m": [104, 110, 90] }) }
    const r = computeComposite(lv, 10)
    expect(r.tiers.macro!.sigma).toBeCloseTo(Math.sqrt(32 / 3))
    expect(r.anchor!.tight).toBe(false)
  })
})

describe("Metric A: multi-tier POC convergence", () => {
  it("spread of the three tier POCs and the mean absolute deviation of every POC from Global", () => {
    const lv = at({
      ...Object.fromEntries(TIERS.macro.map((t) => [t, [100, 110, 90]])),
      ...Object.fromEntries(TIERS.meso.map((t) => [t, [101, 110, 90]])),
      ...Object.fromEntries(TIERS.micro.map((t) => [t, [102, 110, 90]])),
    })
    const s = computeComposite(lv, 10).spread!
    expect(s.deltaPocTiers).toBeCloseTo(2)
    const g = (3 * 100 + 4 * 101 + 3 * 102) / 10
    expect(s.mad).toBeCloseTo((3 * Math.abs(100 - g) + 4 * Math.abs(101 - g) + 3 * Math.abs(102 - g)) / 10)
    expect(s.aligned).toBe(true)           // 2 <= 2 and MAD 0.6 <= 1
  })
})

describe("Metric B: value area overlap", () => {
  it("overlap = min of the VAHs to max of the VALs; ratio over the Global value area", () => {
    const lv = at({
      ...Object.fromEntries(TIERS.macro.map((t) => [t, [100, 110, 90]])),
      ...Object.fromEntries(TIERS.meso.map((t) => [t, [100, 106, 94]])),
      ...Object.fromEntries(TIERS.micro.map((t) => [t, [100, 104, 98]])),
    })
    const o = computeComposite(lv, 10).overlap!
    const gVah = (3 * 110 + 4 * 106 + 3 * 104) / 10, gVal = (3 * 90 + 4 * 94 + 3 * 98) / 10
    expect(o.vah).toBeCloseTo(Math.min(110, 106, gVah))
    expect(o.val).toBeCloseTo(Math.max(90, 94, gVal))
    expect(o.valid).toBe(true)
    expect(o.ratio).toBeCloseTo((o.vah - o.val) / (gVah - gVal))
  })

  it("no overlap gives ratio 0 and valid false", () => {
    const lv = at({
      ...Object.fromEntries(TIERS.macro.map((t) => [t, [100, 105, 95]])),
      ...Object.fromEntries(TIERS.meso.map((t) => [t, [120, 125, 115]])),
      ...Object.fromEntries(TIERS.micro.map((t) => [t, [110, 115, 105]])),
    })
    const o = computeComposite(lv, 10).overlap!
    expect(o.valid).toBe(false)
    expect(o.ratio).toBe(0)
  })
})

describe("skew and market regime", () => {
  const tiers = (macro: number[], meso: number[], micro: number[]) => at({
    ...Object.fromEntries(TIERS.macro.map((t) => [t, macro])),
    ...Object.fromEntries(TIERS.meso.map((t) => [t, meso])),
    ...Object.fromEntries(TIERS.micro.map((t) => [t, micro])),
  } as Record<string, [number, number, number]>)

  it("skew = (POC Micro - POC Macro) / ATR 15m", () => {
    expect(computeComposite(tiers([100, 110, 90], [102, 112, 92], [105, 115, 95]), 10).skew).toBeCloseTo(0.5)
  })

  it("Institutional Anchor: tier spread <= epsilon and overlap >= 0.65", () => {
    expect(computeComposite(flat(100, 110, 90), 10).regime).toBe("anchor")
  })

  it("Bullish migration: Micro > Meso > Macro and VAL Micro above Global POC", () => {
    expect(computeComposite(tiers([100, 104, 96], [106, 110, 102], [114, 118, 112]), 10).regime).toBe("bullish")
  })

  it("Bearish migration: Micro < Meso < Macro and VAH Micro below Global POC", () => {
    expect(computeComposite(tiers([114, 118, 112], [106, 110, 102], [96, 98, 94]), 10).regime).toBe("bearish")
  })

  it("Divergent / choppy: tier spread > epsilon and overlap < 0.30", () => {
    expect(computeComposite(tiers([100, 102, 98], [120, 122, 118], [110, 112, 108]), 10).regime).toBe("choppy")
  })

  it("anything else is a transition", () => {
    expect(computeComposite(tiers([100, 110, 90], [104, 110, 90], [102, 110, 90]), 10).regime).toBe("transition")
  })

  it("incomplete without a tier or without the 15m ATR", () => {
    expect(computeComposite(at({ "1h": [100, 110, 90] }), 10).regime).toBe("incomplete")
    expect(computeComposite(flat(100, 110, 90), null).regime).toBe("incomplete")
  })
})
