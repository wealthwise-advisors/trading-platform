import { describe, expect, it } from "vitest"
import { money, signedMoney } from "./money"

describe("money", () => {
  it("puts the minus before the dollar sign", () => {
    expect(money(-758, 0)).toBe("-$758")
    expect(money(-1234.5)).toBe("-$1,234.50")
    expect(money(66.67)).toBe("$66.67")
  })
  it("signs a gain", () => {
    expect(signedMoney(12, 0)).toBe("+$12")
    expect(signedMoney(-12, 0)).toBe("-$12")
  })
})
