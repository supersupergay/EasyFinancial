import { seq, sum } from './amounts.js'
// Signed item numbers. Check each printed subtotal against its immediate inputs,
// so a typo in one subtotal does not rewrite every downstream balance.
const minus = (a, b) => seq(a, b).map((i) => -i)
export const rules = {
  general: {
    b: {
      14: seq(1, 13),
      33: seq(15, 32),
      34: [14, 33],
      48: seq(35, 47),
      59: [49, 50, ...seq(53, 58)],
      60: [48, 59],
      71: [61, 62, 65, -66, ...seq(67, 70)],
      72: [60, 71],
    },
    p: {
      19: [1, ...minus(2, 7), 10, 11, ...seq(14, 18)],
      22: [19, 20, -21],
      24: [22, -23],
      25: [24, -26],
      27: [28, 33],
      28: seq(29, 32),
      33: seq(34, 39),
      40: [24, 27],
    },
    c: {
      4: seq(1, 3),
      9: seq(5, 8),
      10: [4, -9],
      16: seq(11, 15),
      21: seq(17, 20),
      22: [16, -21],
      26: seq(23, 25),
      30: seq(27, 29),
      31: [26, -30],
      33: [10, 22, 31, 32],
      35: [33, 34],
    },
  },
  small: {
    b: {
      15: [...seq(1, 9), 14],
      20: [18, -19],
      29: [16, 17, ...seq(20, 28)],
      30: [15, 29],
      41: seq(31, 40),
      46: seq(42, 45),
      47: [41, 46],
      52: seq(48, 51),
      53: [47, 52],
    },
    p: { 21: [1, -2, -3, -11, -14, -18, 20], 30: [21, 22, -24], 32: [30, -31] },
    c: {
      7: [1, 2, ...minus(3, 6)],
      13: [8, 9, 10, -11, -12],
      19: [14, 15, ...minus(16, 18)],
      20: [7, 13, 19],
      22: [20, 21],
    },
  },
}

// Evaluate dependencies once, including OCI subtotals whose children come later.
export function totalsFor(id) {
  return Object.fromEntries(
    Object.entries(rules[id]).map(([kind, rows]) => [kind, Object.keys(rows).map(Number)]),
  )
}
export function fill(id, kind, names, values) {
  const row = names[kind].map((_, i) => values[i] ?? 0)
  const formulas = rules[id][kind === 'y' ? 'b' : kind.slice(-1)]
  const done = new Set()
  function read(i) {
    if (formulas[i] && !done.has(i)) {
      row[i] = sum(...formulas[i].map((n) => Math.sign(n) * read(Math.abs(n))))
      done.add(i)
    }
    return row[i]
  }
  Object.keys(formulas).map(Number).forEach(read)
  return row
}
