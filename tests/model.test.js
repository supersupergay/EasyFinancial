import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  calculate,
  entry,
  cents,
  money,
  reports,
  validateBook,
  custom,
  templates,
  validateEntry,
  full,
  keys,
  opening,
} from '../src/model.js'
import { createBook, demo } from '../src/demo.js'

test('整数分计算，千位分隔、负数、精度、金额边界', () => {
  assert.equal(cents('0.1') + cents('0.20'), 30)
  assert.equal(cents('-23,400.25'), -2340025)
  assert.equal(money(-5), '-0.05')
  assert.equal(cents(money(999999999999999)), 999999999999999)
  for (const v of ['.', '0.001', '2e3', '1,23', '1.215', '10000000000000']) assert.throws(() => cents(v))
  assert.throws(() => full('b', { 1: 999999999999999, 2: 1 }))
})
test('空账和闰年', () => {
  const b = createBook('测试', '2024-02')
  const r = calculate(b)
  assert.equal(r.b[30], 0)
  assert.equal(r.p[32], 0)
  assert.equal(r.c[22], 0)
  assert.deepEqual(r.issues, [])
  assert.equal(reports(r)[0].date, '2024年2月29日')
  assert.throws(() => reports(r, true))
})
test('年中启用，往期本年累计与本期、库存、应收、利润不重计', () => {
  const b = createBook('虚构商店', '2026-05')
  b.open.b = { 1: 150000, 4: 20000, 9: 10000, 12: 10000, 48: 100000, 51: 80000 }
  b.open.y = { 1: 100000, 48: 100000 }
  b.open.p = { 1: 80000 }
  b.open.c = { 1: 50000, 21: 100000 }
  for (const [t, a] of [
    ['应收回款', 200],
    ['销售收款', 120],
    ['结转成本', 70],
    ['计提工资', 20],
    ['发放工资', 20],
    ['广告宣传', 10],
    ['取得借款', 300],
    ['购置设备', 200],
    ['计提折旧', 5],
    ['计提所得税', 3],
  ]) {
    b.entries.push(entry(t, '2026-05-01', '', a * 100))
  }
  const r = calculate(b)
  assert.deepEqual(r.issues, [])
  assert.equal(r.b[4], 0)
  assert.equal(r.b[9], 3000)
  assert.equal(r.b[12], 3000)
  assert.equal(r.b[20], 19500)
  assert.equal(r.b[51], 81200)
  assert.equal(r.b[30], 211500)
  assert.equal(r.monthP[32], 1200)
  assert.equal(r.monthP[11], 1000)
  assert.equal(r.monthP[13], 1000)
  assert.equal(r.p[32], 81200)
  assert.equal(r.monthC[7], 29000)
  assert.equal(r.monthC[13], -20000)
  assert.equal(r.monthC[19], 30000)
  assert.equal(r.monthC[22], 189000)
  assert.equal(r.c[21], 100000)
  assert.equal(r.c[22], r.b[1])
  assert.equal(r.y[1], 100000)
})
test('跨年及负数红字，期末结转、比较栏、非现金分录', () => {
  const b = createBook('测试', '2025-01')
  b.entries = [
    entry('赊销商品', '2025-12-31', '', 15000),
    entry('应收回款', '2026-01-01', '', 15000),
    entry('销售收款', '2026-02-01', '', 300),
    entry('销售收款', '2026-02-02', '', -90),
  ]
  const r = calculate(b, '2026-12')
  assert.equal(r.lp[32], 15000)
  assert.equal(r.p[32], 210)
  assert.equal(r.b[51], 15210)
  assert.equal(r.y[4], 15000)
  assert.equal(r.c[22], 15210)
  assert.equal(r.monthC[21], 15210)
  assert.equal(r.history.at(-11).out, 90)
  const f = reports(r, true)
  assert.equal(f[1].headers[3], '上年金额')
  assert.equal(f[1].rows.at(-1)[3], 15000)
  assert.equal(f[2].rows.at(-1)[3], 0)
})
test('所有业务模板均保持资产负债及现金平衡', () => {
  for (const t of Object.keys(templates)) {
    const b = createBook('测试', '2026-01')
    b.entries.push(entry(t, '2026-01-01', '', 239))
    validateBook(b)
    const r = calculate(b)
    assert.equal(r.b[30], r.b[53], t)
    assert.equal(r.c[22], r.b[1], t)
  }
})
test('不平衡及无效录入可识别', () => {
  const b = createBook('测试', '2026-04')
  b.open.b = { 1: 303 }
  assert.ok(calculate(b).issues.length > 0)
  const e = entry('办公费用', '2026-04-05', '', 20)
  for (const x of [
    { amount: 0 },
    { date: '2026-04-31' },
    { date: '2026-03-31' },
    { type: custom, cf: 1 },
    { type: custom, k: e.d },
  ]) {
    assert.throws(() => validateEntry({ ...e, ...x }, b.start))
  }
})
test('自定义分录，分拆增值税和利息收入', () => {
  const b = createBook('测试', '2026-01')
  b.entries = [
    entry('销售收款', '2026-01-01', '', 10000),
    { ...entry('销售收款', '2026-01-01', '', 1300), type: custom, k: 'b36' },
    entry('利息收入', '2026-01-01', '', 10),
  ]
  validateBook(b)
  const r = calculate(b)
  assert.equal(r.p[18], -10)
  assert.equal(r.p[19], -10)
  assert.equal(r.p[32], 10010)
  assert.equal(r.c[1], 11300)
  assert.equal(r.b[36], 1300)
})
test('示例每期平衡，主表行次完整且不重复', () => {
  const d = demo()
  validateBook(d)
  const r = calculate(d)
  for (const h of r.history) {
    assert.equal(h.b[30], h.b[53])
    assert.equal(h.b[1], h.c[22])
    assert.equal(h.b[1], h.monthC[22])
    assert.equal(h.y[1], h.c[21])
  }
  reports(r).forEach((f, i) => {
    const ns = f.rows
      .flatMap((r) => [r[1], r[5]])
      .filter(Boolean)
      .sort((a, b) => a - b)
    assert.deepEqual(
      ns,
      Array.from({ length: [53, 32, 22][i] }, (_, n) => n + 1),
    )
  })
})
test('往期 12 月报表跨年接续，年报比较列沿用上年累计', () => {
  const book = createBook('测试商店', '2026-01')
  book.open.b = { 1: 36000, 48: 30000, 51: 6000 }
  book.open.lp = { 1: 10000, 2: 4000 }
  book.open.lc = { 21: 30000, 1: 10000, 3: 4000 }
  const r = calculate(book, '2026-12')
  const forms = reports(r, true)
  assert.equal(r.y[1], 36000)
  assert.equal(r.b[51], 6000)
  assert.equal(r.p[32], 0)
  assert.equal(forms[1].rows.at(-1)[3], 6000)
  assert.equal(forms[2].rows.at(-1)[3], 36000)
})
