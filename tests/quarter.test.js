import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, entry, opening, periodData, reports, validateBook, schema, custom } from '../src/model.js'
import { createBook } from '../src/demo.js'
import { general } from '../src/general.js'
import { parseStatements } from '../src/tables.js'

function example(standard = 'general') {
  const b = createBook('示例甲', '2025-01', standard)
  const s = schema(b)
  b.entries = [
    ['股东出资', '01', 100000],
    ['销售收款', '02', 20000],
    ['销售收款', '04', 30000],
    ['办公费用', '05', 2000],
    ['赊销商品', '06', 1500],
    ['销售收款', '07', 5000],
  ].map(([t, m, v]) => entry(t, '2025-' + m + '-01', '', v, s))
  b.period = '2025-06'
  validateBook(b)
  return b
}
function sheets(b, mode = 'quarter') {
  return reports(calculate(b), mode).map(({ title, code, date, headers, rows }) => [
    [title, code],
    ['编制单位：' + b.name, date, '单位：元'],
    headers,
    ...rows.map((r) =>
      r.map((v, i) => (typeof v === 'number' && (b.standard === 'general' || i % 4 >= 2) ? v / 100 : v)),
    ),
  ])
}
for (const id of ['general', 'small']) {
  test(id + ' 第二季度单季、年初至今与期末时点分别计算，跨季导入继续记账', () => {
    const b = example(id),
      s = schema(b),
      r = calculate(b)
    const { flows } = periodData(r, 'quarter')
    assert.equal(flows.p[s.profit], 29500)
    assert.equal(r.p[s.profit], 49500)
    assert.equal(flows.c[s.begin], 120000)
    assert.equal(flows.c[s.end], 148000)
    assert.equal(r.c[s.begin], 0)
    assert.equal(r.b[s.assets], 149500)
    const next = createBook('示例甲', '2025-07', id)
    next.open = parseStatements(sheets(b), next.start, next.open, {}, s).open
    next.entries = b.entries.slice(-1)
    next.period = '2025-09'
    validateBook(next)
    const rr = calculate(next)
    assert.deepEqual(rr.issues, [])
    assert.equal(rr.p[s.profit], 54500)
    assert.equal(periodData(rr, 'quarter').flows.c[s.begin], 148000)
    assert.equal(rr.b[1], 153000)
    assert.throws(() => reports(calculate(b, '2025-04'), 'quarter'), /完整自然季度/)
    assert.throws(
      () => reports(calculate({ ...b, start: '2025-05', entries: [] }), 'quarter'),
      /完整自然季度/,
    )
  })
}
test('金融资产、合同、信用损失与使用权资产分别过账', () => {
  const b = example()
  b.entries = []
  for (const [t, a] of [
    ['股东出资', 500],
    ['买入交易性金融资产', 100],
    ['交易性金融资产升值', 5],
    ['预收货款', 50],
    ['合同负债转收入', 30],
    ['确认合同资产', 60],
    ['合同资产转应收', 25],
    ['计提应收信用减值', 4],
    ['确认使用权资产', 90],
    ['使用权资产折旧', 15],
    ['计提租赁利息', 3],
    ['支付租赁款', 13],
    ['利息收入', 2],
  ]) {
    b.entries.push(entry(t, '2025-04-01', '', a * 100, general))
  }
  b.entries.push({ ...entry(custom, '2025-04-02', '', 700), d: 'b19', k: 'p31', cf: 0 })
  validateBook(b)
  const r = calculate(b)
  assert.deepEqual(r.issues, [])
  for (const [i, num] of Object.entries({
    1: 439,
    2: 105,
    5: 21,
    10: 35,
    19: 7,
    26: 75,
    41: 20,
    53: 80,
    67: 7,
    70: 75,
  }))
    assert.equal(r.b[i], num * 100, 'B' + i)
  for (const [i, num] of Object.entries({
    1: 90,
    5: 15,
    7: 1,
    8: 3,
    9: 2,
    15: 5,
    16: -4,
    24: 75,
    27: 7,
    40: 82,
  }))
    assert.equal(r.p[i], num * 100, 'P' + i)
  for (const [i, num] of Object.entries({ 10: 52, 22: -100, 31: 487, 35: 439 }))
    assert.equal(r.c[i], num * 100, 'C' + i)
  assert.equal(r.b[34], 68200)
})
test('一般企业各模板、明细和抵减项不重计', () => {
  for (const type of Object.keys(general.templates)) {
    const b = example()
    b.entries = [entry(type, '2025-04-01', '', 100, general)]
    validateBook(b)
    b.open.b = { 1: 500, 2: 500, 73: 100, 74: 100, 61: 1000 }
    assert.deepEqual(calculate(b).issues, [], type)
  }
  const b = general.full('b', { 50: 500, 51: 100, 52: 200, 62: 300, 63: 50, 64: 50, 66: 20 })
  assert.equal(b[60], 500)
  assert.equal(b[71], 280)
})
test('同期比较从历史月份或独立导入取值，缺失留空', () => {
  const b = example()
  const r = calculate(b)
  assert.equal(reports(r, 'quarter')[1].rows[0][2], '')
  const history = reports(calculate(b, '2026-06'), 'quarter')
  const next = createBook('示例甲', '2026-01', 'general')
  next.open = parseStatements(sheets(b), next.start, next.open, { period: 'compare2' }, general).open
  assert.deepEqual(next.open.p, {})
  validateBook(next)
  const imported = reports(calculate(next, '2026-06'), 'quarter')
  for (const f of [history, imported]) {
    assert.equal(f[1].rows[0][2], 31500)
    assert.equal(f[1].rows[0][4], 51500)
    assert.equal(f[2].rows.at(-2)[2], 120000)
  }
})
test('无累计列时可按季汇总，拒绝漏季、重复和现金不连续', () => {
  const b = example()
  function onlyQuarter(m) {
    const s = sheets({ ...b, period: m })
    for (const rows of s.slice(1)) {
      for (const row of rows.slice(2)) row.splice(3)
      rows[2][1] = '本期金额'
    }
    return s
  }
  const q1 = onlyQuarter('2025-03'),
    q2 = onlyQuarter('2025-06')
  const parse = (s, chain = true) => parseStatements(s, '2025-07', opening(), { chain }, general)
  assert.throws(() => parse(q2, false), /累计/)
  assert.throws(() => parse(q2), /缺少第 1/)
  const { open } = parse([...q2, ...q1])
  assert.equal(open.p[1], 51500)
  assert.equal(open.c[34], 0)
  assert.throws(() => parse([...q1, ...q1, ...q2]), /重复/)
  q2[2].at(-2)[1] += 1
  q2[2].at(-1)[1] += 1
  assert.throws(() => parse([...q2, ...q1]), /期初现金/)
})
test('拒绝跨制度、非元、错期、错误合计或损坏的比较数据', () => {
  const b = example(),
    ss = sheets(b)
  const parse = () => parseStatements(ss, '2025-07', opening(), {}, general)
  assert.throws(() => parseStatements(ss, '2025-07', opening()), /会计制度/)
  assert.throws(() => parseStatements(ss, '2025-10', opening(), {}, general), /截止/)
  ss[0][1][2] = '单位：万元'
  assert.throws(parse, /人民币元/)
  ss[0][1][2] = '单位：元'
  ss[1][3][3] += 1
  assert.throws(parse, /合计/)
  b.open.comparisons = { '2024-Q1': { p: [0] } }
  assert.throws(() => validateBook(b), /比较/)
})
test('第四季度与年报、下一年度期初区分', () => {
  const b = example()
  b.period = '2025-12'
  const r = calculate(b)
  assert.equal(reports(r, 'quarter')[1].rows[0][1], 0)
  assert.equal(reports(r, 'year')[1].rows[0][1], 56500)
  const { open } = parseStatements(sheets(b), '2026-01', opening(), {}, general)
  const rr = calculate({ ...createBook('示例甲', '2026-01', 'general'), open })
  assert.equal(rr.p[1], 0)
  assert.equal(rr.lp[1], 56500)
  assert.equal(rr.lc[35], 153000)
  assert.equal(rr.c[34], 153000)
})
test('受限资金与现金等价物不重复计入现金流', () => {
  const b = createBook('示例甲', '2025-01', 'general')
  b.open.b = { 1: 10000, 73: 1000, 2: 3000, 74: 1000, 61: 13000 }
  b.entries = [
    entry('转入经营保证金', '2025-02-01', '', 500, general),
    entry('购入现金等价物', '2025-03-01', '', 1000, general),
  ]
  const r = calculate(b, '2025-03')
  assert.deepEqual(r.issues, [])
  assert.equal(r.b[1], 9000)
  assert.equal(r.b[2], 4000)
  assert.equal(r.b[73], 1500)
  assert.equal(r.b[74], 2000)
  assert.equal(r.c[34], 10000)
  assert.equal(r.c[35], 9500)
  assert.equal(r.c[8], 500)
  assert.equal(r.c[18], 0)
  assert.equal(r.b[34], 13000)
})
test('简写的自然季度、含行次的一般企业表、括号负数和旧备份兼容', () => {
  const b = example()
  b.entries.push(entry('销售收款', '2025-05-10', '退货', -35000, general))
  const ss = sheets(b)
  for (const rows of ss.slice(1)) {
    rows[1][1] = '2025年4-6月'
    for (const [i, row] of rows.entries()) {
      if (i < 2) continue
      row.splice(1, 0, i === 2 ? '行次' : i - 2)
      for (let j = 2; j < row.length; j++) if (row[j] < 0) row[j] = '(' + String(-row[j]) + ')'
    }
  }
  const comp = parseStatements(ss, '2026-01', opening(), { period: 'compare2' }, general)
  assert.equal(comp.open.comparisons['2025-Q2'].p[1], -3500)
  const legacy = example('small')
  delete legacy.standard
  validateBook(legacy)
  assert.equal(calculate(legacy).p[32], 49500)
})
