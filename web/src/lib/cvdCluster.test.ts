import { describe, expect, it } from "vitest"
import { clusterCvd, clusterTiles, runningEma } from "./cvdCluster"
import type { CvdCluster } from "./types"

describe("clusterCvd", () => {
  it("runs on over midnight and 8 AM ET, and starts again at 6 PM ET", () => {
    const t = ["2024-03-04T17:59:00", "2024-03-04T18:00:00", "2024-03-05T00:00:00", "2024-03-05T08:00:00", "2024-03-05T18:00:00"]
    expect(clusterCvd(t, [5, 10, 20, -5, 7])).toEqual([5, 10, 30, 25, 7])
  })
  it("follows the chart's zone: 5 PM on a Central chart", () => {
    expect(clusterCvd(["2024-03-04T16:59:00", "2024-03-04T17:00:00"], [5, 10], -60)).toEqual([5, 10])
  })
  it("a candle labelled 17:40 that holds 6 PM opens the new day", () => {
    expect(clusterCvd(["2024-03-04T16:50:00", "2024-03-04T17:15:00", "2024-03-04T17:40:00", "2024-03-04T18:05:00"], [1, 1, 10, 10])).toEqual([1, 2, 10, 20])
  })
  it("no Delta on a candle leaves the count standing", () => {
    expect(clusterCvd(["2024-03-04T18:00:00", "2024-03-04T18:01:00"], [10, null])).toEqual([10, 10])
  })
})

const end = (t: string, price: number, cvd: number) => ({ t, price, cvd_t: t, cvd })
const buy: CvdCluster = { side: "Buy", t: "2024-03-05T09:24:00", price: 95, score: 8, tfs: ["30m", "15m", "5m", "1m"],
  closed: "2024-03-05T09:30:00", enter: "2024-03-05T09:31:00", stop: 89, checks: [], structure: null, trade: null, waiting: null,
  divergences: ["30m", "15m", "5m", "1m"].map((tf) => ({ tf, from: end("2024-03-05T09:00:00", 100, -50), to: end("2024-03-05T09:24:00", 95, 70) })) }

describe("clusterTiles", () => {
  it("always five timeframes, biggest first, with the one that does not agree empty", () => {
    const tiles = clusterTiles(buy)
    expect(tiles.map((x) => [x.tf, x.weight, !!x.div])).toEqual([["1h", 4, false], ["30m", 3, true], ["15m", 2.5, true], ["5m", 1.5, true], ["1m", 1, true]])
  })
})

describe("runningEma", () => {
  it("averages, and starts again with the day", () => expect(runningEma([0, 9, 9, 100, 100], 2, (i) => i === 3)).toEqual([0, 6, 8, 100, 100]))
})

