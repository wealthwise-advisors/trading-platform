// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { expect, it } from "vitest"
import type { TradeRecord } from "@/lib/types"
import { TradeLogTable } from "./TradeLogTable"

it("writes a loss as -$80, not $-80", () => {
  const t = { id: 1, direction: "SHORT", entry_time: "2016-05-09T03:48:00", entry_price: 2341.25, exit_time: "2016-05-09T04:14:00",
              exit_price: 2342.75, duration_min: 26, pnl: -80, quality_score: 49, quality_grade: "Fair" } as unknown as TradeRecord
  const text = render(<TradeLogTable trades={[t]} />).container.textContent
  expect(text).toContain("-$80")
  expect(text).not.toContain("$-")
})
