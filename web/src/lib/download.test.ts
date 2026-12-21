// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest"
import { download } from "./download"

afterEach(() => vi.unstubAllGlobals())

it("a refused export says why, instead of saving the error as export.json", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ detail: "No bars found for ES between 2026-12-21 and 2026-12-21" }), { status: 400 })))
  expect(await download("/api/data/export?x=1")).toBe("No bars found for ES between 2026-12-21 and 2026-12-21")
})

it("a file is saved under the server's own name", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("a,b", { headers: { "Content-Disposition": 'attachment; filename="ES_1h_2016-05-10_2016-05-10.csv"' } })))
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn()
  const names: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download) })
  expect(await download("/api/data/export?x=1")).toBeNull()
  expect(names).toEqual(["ES_1h_2016-05-10_2016-05-10.csv"])
})

it("no answer at all is said too", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))
  expect(await download("/x")).toMatch(/could not reach the server/i)
})
