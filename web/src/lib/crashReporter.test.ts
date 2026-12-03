import { describe, expect, it } from "vitest"
import { crashEvent, storeUrl } from "./crashReporter"

describe("crash reports in GlitchTip's format (Sentry's store API, 2026-12-03)", () => {
  it("turns a DSN into the store URL, key in the query", () => {
    expect(storeUrl("https://abc123@app.glitchtip.com/42"))
      .toBe("https://app.glitchtip.com/api/42/store/?sentry_key=abc123&sentry_version=7")
    expect(storeUrl("https://k@errors.example.com/sub/7")).toBe("https://errors.example.com/sub/api/7/store/?sentry_key=k&sentry_version=7")
  })
  it("refuses what is not a DSN, so nothing is sent to a wrong address", () => {
    expect(storeUrl("")).toBeNull()
    expect(storeUrl("https://errors.example.com/7")).toBeNull()   // no key
    expect(storeUrl("not a url")).toBeNull()
    expect(storeUrl("https://k@errors.example.com/")).toBeNull()  // no project
  })
  it("carries only the listed fields: message, stack, path, user-agent, release, time", () => {
    const err = new TypeError("x is undefined")
    const ev = crashEvent(err, { source: "render", componentStack: "at Chart" },
                          { release: "r1", path: "/", userAgent: "UA", at: new Date("2026-12-03T10:00:00Z"), eventId: "e".repeat(32) })
    expect(ev).toMatchObject({
      event_id: "e".repeat(32), timestamp: "2026-12-03T10:00:00.000Z", platform: "javascript", level: "error",
      release: "r1", environment: "production", tags: { source: "render" },
      exception: { values: [{ type: "TypeError", value: "x is undefined" }] },
      request: { url: "/", headers: { "User-Agent": "UA" } },
      extra: { component_stack: "at Chart" },
    })
    expect(Object.keys(ev).sort()).toEqual(["environment", "event_id", "exception", "extra", "level", "platform",
                                            "release", "request", "tags", "timestamp"])
    expect(JSON.stringify(ev)).not.toMatch(/cookie|user"|email/i)
  })
})
