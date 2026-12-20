export function check(ok, msg) {
  if (!ok) throw Error(msg)
}
export const LIMIT = 999999999999999
export function cents(v) {
  let s = String(v ?? '').trim()
  if (!s) return 0
  check(/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s), '金额请填写数字，最多两位小数')
  const [i, f = ''] = s.replace(/[,+-]/g, '').split('.')
  const n = Number(i + f.padEnd(2, '0'))
  check(n <= LIMIT, '金额超出范围')
  return s.startsWith('-') ? -n : n
}
export function money(n, group = true) {
  const v = Math.abs(n)
  let i = String(Math.floor(v / 100))
  if (group) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (n < 0 ? '-' : '') + i + '.' + String(v % 100).padStart(2, '0')
}
export function add(a, b) {
  const result = a + b
  check(Number.isSafeInteger(result) && Math.abs(result) <= LIMIT, '金额合计超出可精确导出的范围')
  return result
}
export const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => i + a)
export const sum = (...v) => v.reduce(add, 0)
export const range = (r, i, j) => sum(...r.slice(i, j + 1))
