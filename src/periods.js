import { sum } from './amounts.js'
import { quarterEnd } from './model.js'

export function periodEnd(month, mode) {
  if (mode === 'year') return month.slice(0, 4) + '-12'
  if (mode === 'quarter') return quarterEnd(month)
  return month
}

// Only booked months have a transaction breakdown. Imported opening balances
// are already reflected in the closing balance and must not become transactions.
export function activity(result, mode) {
  const size = mode === 'year' ? 12 : mode === 'quarter' ? 3 : 1
  const months = result.history.slice(-size)
  const previous = result.history.slice(-2 * size, -size)
  const totals = (rows) => ({
    income: sum(...rows.map((r) => r.income)),
    out: sum(...rows.map((r) => r.out)),
    net: sum(...rows.map((r) => r.net)),
    b: rows.at(-1).b,
  })
  return {
    ...totals(months),
    mode,
    standard: result.standard,
    from: months[0].m,
    to: result.m,
    partial: months.length < size,
    previous: previous.length === size ? totals(previous) : null,
    history: mode === 'month' ? result.history : months,
    rows: months.flatMap((r) => r.rows),
  }
}
