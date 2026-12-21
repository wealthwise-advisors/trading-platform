/** Dollars with the sign BEFORE the symbol: -$18.60, not $-18.60. */
export function money(n: number, dp = 2) {
  return `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: dp, maximumFractionDigits: dp,
  })}`
}

/** The same with a plus on a gain: +$18.60. */
export function signedMoney(n: number, dp = 2) {
  return `${n >= 0 ? "+" : ""}${money(n, dp)}`
}
