import test from 'node:test'
import assert from 'node:assert/strict'
import { createBook } from '../src/demo.js'
import { entry, calculate, schema, validateBook } from '../src/model.js'
import { activity, periodEnd } from '../src/periods.js'
import { pastReports } from '../src/history.js'
import { parseStatements } from '../src/tables.js'

for (const standard of ['general', 'small']) {
  test(standard + ' 概览按自然季度和年度统计，正确处理正负流水、非现金及跨年比较', () => {
    const b = createBook('示例甲', '2024-01', standard)
    const s = schema(b)
    b.entries = [
      ['销售收款', '2024-12-31', 1201],
      ['销售收款', '2025-01-01', 3322],
      ['销售收款', '2025-03-31', -100],
      ['办公费用', '2025-04-01', 500],
      ['赊销商品', '2025-06-30', 700],
      ['取得借款', '2025-12-31', 10000],
      ['销售收款', '2026-01-01', 999],
    ].map(([type, date, value]) => entry(type, date, '', value, s))
    validateBook(b)
    const view = (mode) => activity(calculate(b, periodEnd('2025-05', mode)), mode)
    const m = view('month'),
      q = view('quarter'),
      y = view('year')
    assert.equal(m.rows.length, 0)
    assert.equal(m.previous.out, 500)
    assert.deepEqual(q.rows, b.entries.slice(3, 5))
    assert.deepEqual(
      [q.from, q.to, q.income, q.out, q.net, q.b[1]],
      ['2025-04', '2025-06', 0, 500, 200, 3923],
    )
    assert.equal(q.previous.net, 3222)
    assert.equal(q.history.length, 3)
    assert.deepEqual(y.rows, b.entries.slice(1, 6))
    assert.deepEqual(
      [y.from, y.to, y.income, y.out, y.net, y.b[1]],
      ['2025-01', '2025-12', 13322, 600, 3422, 13923],
    )
    assert.equal(y.previous.net, 1201)
    assert.equal(y.history.length, 12)
  })
  test(standard + ' 年中启用仅统计启用后流水，货币资金承接期初，缺少可比期间时不计算环比', () => {
    const b = createBook('示例乙', '2025-05', standard)
    const s = schema(b)
    b.open.b = { 1: 10000, [s.liabilities]: 10000 }
    b.open.p = { 1: 501 }
    b.entries = [entry('销售收款', '2025-05-01', '', 99, s)]
    for (const mode of ['quarter', 'year']) {
      const v = activity(calculate(b, periodEnd('2025-05', mode)), mode)
      assert.deepEqual(
        [v.from, v.partial, v.previous, v.net, v.income, v.b[1]],
        ['2025-05', true, null, 99, 99, 10099],
      )
    }
  })
}
