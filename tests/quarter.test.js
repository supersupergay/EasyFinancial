import { pastReports } from '../src/history.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, entry, opening, periodData, reports, validateBook, schema, custom } from '../src/model.js'
import { createBook } from '../src/demo.js'
import { general } from '../src/general.js'
import { importPeriods, missingReports, parseStatements } from '../src/tables.js'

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
  const parse = (s) => parseStatements(s, '2025-07', opening(), { period: 'prior' }, general)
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

function annualProfit(net, continuing, discontinued) {
  const rows = [
    [1, net],
    [19, net],
    [22, net],
    [24, net],
    [25, continuing],
    [26, discontinued],
    [40, net],
  ]
  return [
    ['利润表', '会企02表', '2025年度'],
    ['项目', '本期金额', '上期金额'],
    ...rows.map(([id, v]) => [general.names.p[id], v, id === 26 ? 0 : 8000]),
  ]
}

test('上年年报分类为零、空白或横线时提示确认，不重复计入净利润', () => {
  for (const [net, cont, disc] of [
    [100.01, 0, 0],
    [-100.01, '', ''],
    [100.01, '—', '-'],
    [-100.01, '0.00', ''],
  ]) {
    const book = createBook('示例甲', '2026-04', 'general')
    const input = annualProfit(net, cont, disc)
    input[0].push('编制单位：示例甲', '编制单位：示例甲')
    const original = structuredClone(input)
    const result = parseStatements([input], book.start, book.open, { period: 'year' }, general)
    assert.equal(result.company, '示例甲')
    assert.deepEqual(result.found, ['lp'])
    assert.equal(result.adjustments.length, 1)
    assert.match(result.adjustments[0], /2025-12 利润表「本期金额」.*拟将持续经营净利润填为/)
    assert.deepEqual(input, original)
    assert.deepEqual(result.open.p, book.open.p)
    const r = calculate({ ...book, open: result.open }, '2026-12')
    const expected = net > 0 ? 10001 : -10001
    assert.equal(r.lp[24], expected)
    assert.equal(r.lp[25], expected)
    assert.equal(r.lp[26], 0)
    assert.equal(r.lp[40], expected)
    assert.equal(r.p[24], 0)
    assert.equal(reports(r, 'year')[1].rows[24][2], expected)
  }
})
test('净利润分类一致时直接接受，允许已列示的终止经营亏损，保留非零冲突校验', () => {
  const parse = (sheet) => parseStatements([sheet], '2026-01', opening(), {}, general)
  for (const [net, cont, disc] of [
    [0, 0, 0],
    [20, 20, 0],
    [20, 25, -5],
    [0, 5, -5],
    [20, 0, 20],
  ]) {
    const r = parse(annualProfit(net, cont, disc))
    assert.deepEqual(r.adjustments, [])
    assert.equal(r.open.lp[26], disc * 100)
    assert.equal(general.full('p', r.open.lp)[25], cont * 100)
  }
  const partial = parse(annualProfit(20, '', -5))
  assert.match(partial.adjustments[0], /拟将持续经营净利润填为 25.00 元/)
  assert.equal(partial.open.lp[26], -500)
  assert.throws(() => parse(annualProfit(20, 19.99, 0)), /本期金额.*相差 0.01 元/)
  assert.throws(() => parse(annualProfit(20, 0, 19)), /相差 1.00 元/)
  assert.throws(() => parse(annualProfit(20, 22, -1)), /相差 1.00 元/)
  const wrong = annualProfit(20, 0, 0)
  wrong[5][1] = 19
  assert.throws(() => parse(wrong), /四、净利润.*明细合计不符/)
  wrong[5][1] = 20
  wrong[8][1] = 0
  assert.match(parse(wrong).adjustments[1], /综合收益总额.*20.00 元/)
  wrong[8][1] = 19
  assert.throws(() => parse(wrong), /综合收益总额.*明细合计不符/)
})

for (const id of ['general', 'small']) {
  const generalBook = id === 'general'
  const amountCol = generalBook ? 1 : 2
  function annual(book) {
    const standard = schema(book)
    const tables = sheets({ ...book, period: '2025-12' }, 'year')
    function replace(table, row, value) {
      const name = standard.names[['b', 'p', 'c'][table]][row]
      const line = tables[table].find((r) => r.includes(name))
      line[line.indexOf(name) + amountCol] = value
    }
    const parse = () => parseStatements(tables, '2026-01', opening(), {}, standard)
    return { standard, replace, parse }
  }
  test(id + ' 三表保留全零、收支抵销、零利润和零现金净额', () => {
    const b = createBook('示例甲', '2025-01', id)
    const { standard } = annual(b)
    assert.deepEqual(annual(b).parse().adjustments, [])
    b.entries = [
      entry('销售收款', '2025-01-10', '', 12345, standard),
      entry('办公费用', '2025-11-01', '', 12345, standard),
    ]
    const { open, adjustments } = annual(b).parse()
    assert.deepEqual(adjustments, [])
    assert.equal(open.lp[1], 12345)
    assert.equal(standard.full('p', open.lp)[standard.profit], 0)
    assert.equal(open.lc[1], 12345)
    assert.equal(standard.full('c', open.lc)[standard.end], 0)
    assert.equal(standard.full('b', open.b)[standard.assets], 0)
  })
  test(id + ' 三表小计为零或空白时，须由独立总额核实，保留非零矛盾及关键总额校验', () => {
    const book = example(id)
    const { replace, parse, standard } = annual(book)
    const original = parse()
    assert.deepEqual(original.adjustments, [])
    replace(0, generalBook ? 14 : 15, 0)
    replace(1, generalBook ? 19 : 21, '—')
    replace(2, generalBook ? 4 : 7, '')
    const result = parse()
    assert.deepEqual(result.open, original.open)
    assert.equal(result.adjustments.length, 3)
    assert.match(result.adjustments[0], /资产负债表.*流动资产合计.*1,545.00 元/)
    assert.match(result.adjustments[1], /利润表.*营业利润.*545.00 元/)
    assert.match(
      result.adjustments[2],
      generalBook
        ? /现金流量表.*经营活动现金流入小计.*550.00 元/
        : /现金流量表.*经营活动产生的现金流量净额.*530.00 元/,
    )
    for (const [table, key] of [
      [0, standard.assets],
      [0, standard.total],
      [1, standard.profit],
      [2, standard.end],
    ]) {
      const testCase = annual(book)
      testCase.replace(table, key, 0)
      assert.throws(testCase.parse, /明细合计不符/)
    }
    replace(2, generalBook ? 4 : 7, 0.01)
    assert.throws(parse, /现金流量表.*明细合计不符/)
  })
}

test('会企现金流量表兼容六项其他收付的不同写法，按活动类别和方向分别取数', () => {
  const cash = [
    ['现金流量表', '2025年度'],
    ['项目', '本期金额', '上期金额'],
    ['收到的其他与经营活动有关的现金', '40.56', 99],
    ['支付的其他与经营活动有关的现金', 6, 99],
    ['经营活动产生的现金流量净额', '34.56', 0],
    ['收到的其它与投资活动有关的现金', 12, 0],
    ['支付的其他与投资活动相关的现金', 17, 0],
    ['投资活动产生的现金流量净额', -5, 0],
    ['收到的其他与筹资活动有关的现金', 30, 0],
    ['支付的其他与筹资活动有关的现金', 10, 0],
    ['筹资活动产生的现金流量净额', 20, 0],
    ['现金及现金等价物净增加额', '49.56', 0],
    ['期初现金及现金等价物余额', 100, 0],
    ['期末现金及现金等价物余额', '149.56', 0],
  ]
  const parse = () => parseStatements([cash], '2026-04', opening(), { period: 'year' }, general)
  const { open, adjustments } = parse()
  assert.deepEqual(adjustments, [])
  assert.deepEqual(
    [3, 8, 15, 20, 25, 29].map((i) => open.lc[i]),
    [4056, 600, 1200, 1700, 3000, 1000],
  )
  assert.equal(general.full('c', open.lc)[35], 14956)
  cash.push(['收到其他与经营活动有关的现金', '40.56', 0])
  assert.throws(parse, /报表项目重复/)
  cash.pop()
  cash[2][0] = '收到的其他与经营活动无关的现金'
  assert.throws(parse, /无法识别带金额的项目/)
})

test('小企业现金流量表兼容其他收付的别名并保留行次检查', () => {
  const b = createBook('示例甲', '2025-01', 'small')
  b.period = '2025-12'
  b.entries = [entry('政府补助', '2025-02-01', '', 2500), entry('办公费用', '2025-03-01', '', 1000)]
  const cash = sheets(b, 'year')[2]
  const incoming = cash.find((r) => r[1] === 2)
  incoming[0] = '收到的其他与经营活动有关的现金'
  cash.find((r) => r[1] === 6)[0] = '支付的其他与经营活动有关的现金'
  const parse = () => parseStatements([cash], '2026-01', opening())
  const { open } = parse()
  assert.equal(open.lc[2], 2500)
  assert.equal(open.lc[6], 1000)
  incoming[1] = 6
  assert.throws(parse, /行次不符/)
})

test('导入期间直接按账套启用月显示年报、季报和必要的月报', () => {
  const list = (start, s = general) => importPeriods(start, s).map(([, name]) => name)
  assert.deepEqual(list('2026-01'), [
    '2025年报',
    '2025年四季报',
    '2025年三季报',
    '2025年二季报',
    '2025年一季报',
  ])
  assert.equal(list('2026-07')[0], '2026年二季报')
  assert.equal(list('2026-05')[0], '2026年4月报')
  assert.deepEqual(list('2026-04', schema(example('small'))), ['2026年一季报', '2025年报'])
})
test('上年全年、四季单季和累计自动分栏，年中启用取上年末作年初', () => {
  const b = { ...example(), period: '2025-12' }
  const annual = sheets(b, 'year'),
    q4 = sheets(b)
  const parse = (tables, period, start = '2026-01', open = opening()) =>
    parseStatements(tables, start, open, { period }, general)
  const full = parse(annual, 'year')
  assert.equal(full.open.b[1], 153000)
  assert.equal(full.open.lp[1], 56500)
  assert.equal(full.open.lc[34], 0)
  const next = parse(annual, 'year', '2026-07', { ...opening(), b: { 1: 1000 } })
  assert.equal(next.open.b[1], 1000)
  assert.equal(next.open.y[1], 153000)
  assert.throws(() => parse(annual, 'compare4'), /季报/)
  const quarterly = parse(q4, 'compare4')
  assert.equal(quarterly.open.comparisons['2025-Q4'].p[1], 0)
  assert.equal(quarterly.open.comparisons['2025-Q4'].yp[1], 56500)
  assert.equal(quarterly.open.lp[1], 56500)
  assert.equal(quarterly.open.b[1], 153000)
  assert.deepEqual(quarterly.found, ['b', 'compare', 'lp', 'lc'])
  for (const table of q4.slice(1)) for (const row of table.slice(2)) row.splice(3)
  const prior = parse(q4, 'compare4', '2026-01', full.open)
  assert.deepEqual(prior.open.lp, full.open.lp)
  assert.throws(() => parse(q4, 'year'), /2025年四季报/)
})
test('自动汇总时每张表独立判断累计列，允许前季累计与后季发生额衔接', () => {
  const b = example()
  const second = sheets(b)
  const third = sheets({ ...b, period: '2025-09' })
  for (const row of third[2].slice(3)) row[3] = ''
  const parsed = parseStatements([...third, ...second], '2025-10', opening(), { period: 'prior' }, general)
  assert.equal(parsed.open.p[1], 56500)
  assert.equal(parsed.open.c[1], 55000)
  assert.equal(parsed.open.c[34], 0)
  assert.equal(parsed.open.b[1], 153000)
  second[1][3][3] += 1
  assert.throws(() => parseStatements([...third, ...second], '2025-10', opening(), {}, general), /合计不符/)
})

test('启用季度前的当年季报完整列出，期中启用额外保留上月', () => {
  for (const standard of [general, schema(example('small'))]) {
    for (let m = 1; m <= 12; m++) {
      const start = '2025-' + String(m).padStart(2, '0')
      const opts = importPeriods(start, standard)
      assert.deepEqual(
        opts.filter(([key]) => key.startsWith('quarter')).map(([key]) => key),
        ['quarter3', 'quarter2', 'quarter1'].slice(3 - Math.floor((m - 1) / 3)),
      )
      assert.equal(
        opts.some(([, name]) => name.endsWith('月报')),
        m % 3 !== 1,
      )
    }
  }
})

function singleQuarter(b, month) {
  const tables = sheets({ ...b, period: '2025-' + month })
  for (const rows of tables.slice(1)) {
    if (b.standard === 'general') {
      for (const row of rows.slice(2)) row.splice(3)
      rows[2][1] = '本期金额'
    } else {
      rows[2] = rows[2].slice()
      for (const row of rows.slice(2)) row.splice(2, 1)
    }
  }
  return tables
}
for (const standard of ['small', 'general']) {
  test(standard + ' 三个单季文件单独导入、倒序补录、重复替换均得到同一期初', () => {
    const b = example(standard),
      s = schema(b)
    const tables = [null, ...['03', '06', '09'].map((m) => singleQuarter(b, m))]
    const parse = (q, open, start = '2025-10') =>
      parseStatements(tables[q], start, open, { period: 'quarter' + q }, s)
    for (const order of [
      [1, 2, 3],
      [3, 1, 2],
    ]) {
      const book = createBook('示例甲', '2025-10', standard)
      for (const [n, q] of order.entries()) {
        const old = structuredClone(book.open)
        const result = parse(q, book.open)
        assert.deepEqual(book.open, old)
        if (n < 2) assert.deepEqual(result.open.b, {})
        book.open = JSON.parse(JSON.stringify(result.open))
        validateBook(book)
        assert.deepEqual(calculate(book).issues, [])
      }
      assert.equal(book.open.b[1], 153000)
      assert.equal(book.open.p[1], 56500)
      assert.equal(book.open.c[1], 55000)
      assert.equal(book.open.c[s.begin], 0)
      assert.deepEqual(parse(1, book.open).open, book.open)
      assert.equal(Object.keys(book.open.quarters).length, 3)
    }
    const mid = parse(1, opening(), '2025-08')
    assert.deepEqual(parse(2, mid.open, '2025-08').open.b, {})
    assert.throws(() => parse(3, mid.open, '2025-08'), /启用季度/)
    assert.throws(() => parseStatements(tables[1], '2025-10', opening(), { period: 'quarter2' }, s), /截止/)
  })
}
test('分次导入校验上季末现金、累计数和编制单位，保留历史数据以便修改后重试', () => {
  const b = example(),
    first = singleQuarter(b, '03'),
    second = singleQuarter(b, '06')
  const parse = (file, q, open) => parseStatements(file, '2025-07', open, { period: 'quarter' + q }, general)
  const old = parse(first, 1, opening()).open,
    copy = structuredClone(old)
  second[2].at(-2)[1] += 1
  second[2].at(-1)[1] += 1
  assert.throws(() => parse(second, 2, old), /期初现金.*上季末/)
  assert.deepEqual(old, copy)
  const changed = sheets(b)
  changed[1][3][1] += 1
  for (const i of [19, 22, 24, 25, 40]) changed[1][i + 2][1] += 1
  assert.throws(() => parse(changed, 2, old), /按季汇总/)
  const another = sheets({ ...b, name: '示例乙' })
  assert.throws(() => parse(another, 2, old), /编制单位不一致/)
  const corrected = parse(sheets(b), 2, old)
  assert.equal(corrected.open.b[1], 148000)
  const invalid = structuredClone(corrected.open)
  invalid.quarters['2025-Q1'].p[19] += 1
  assert.throws(
    () => validateBook({ ...createBook('示例甲', '2025-07', 'general'), open: invalid }),
    /历史报表/,
  )
})

test('分次导入上年四个单季文件后自动补齐全年数，替换时提示原值和新值', () => {
  const b = example(),
    book = createBook('示例甲', '2026-01', 'general')
  const parse = (q, source = b) =>
    parseStatements(
      singleQuarter(source, String(q * 3).padStart(2, '0')),
      book.start,
      book.open,
      { period: 'compare' + q },
      general,
    )
  for (const q of [4, 2, 1, 3]) {
    book.open = parse(q).open
    validateBook(book)
    if (q !== 3) assert.deepEqual(book.open.lp, {})
  }
  assert.equal(book.open.lp[1], 56500)
  assert.equal(book.open.lc[1], 55000)
  assert.equal(book.open.b[1], 153000)
  assert.deepEqual(parse(3).differences, [])
  const modified = example()
  modified.entries.push(entry('赊销商品', '2025-07-01', '', 100, general))
  const correction = parse(3, modified)
  assert.equal(correction.open.lp[1], 56600)
  assert.ok(correction.differences.some(([, , old, v]) => old === 5000 && v === 5100))
  assert.equal(book.open.lp[1], 56500)
})

test('按表追溯单季缺口，有累计列时不要求此前季报，期中启用提示月报', () => {
  const b = example()
  const parse = (q, sheets, open = opening(), start = '2025-10') =>
    parseStatements(sheets, start, open, { period: 'quarter' + q }, general).open
  const third = singleQuarter(b, '09')
  const open = parse(3, third)
  const gaps = (data) => missingReports('2025-10', data)
  assert.deepEqual(gaps(opening()), [])
  assert.deepEqual(gaps(open), ['2025年二季报（利润表、现金流量表）', '2025年一季报（利润表、现金流量表）'])
  const withProfit = parse(2, [sheets(b)[1]], open)
  assert.deepEqual(gaps(withProfit), ['2025年二季报（现金流量表）', '2025年一季报（现金流量表）'])
  const complete = parse(2, [sheets(b)[2]], withProfit)
  assert.deepEqual(gaps(complete), [])
  assert.deepEqual(missingReports('2025-08', parse(2, sheets(b), opening(), '2025-08')), ['2025年7月报'])
})

for (const id of ['general', 'small']) {
  test(id + ' 缺少一张表时不报虚假差额，全零列与非零余额冲突时同时提示缺表和数据不符', () => {
    const book = createBook('示例甲', '2025-07', id)
    const prior = example(id)
    const zero = createBook('示例甲', '2025-01', id)
    zero.period = '2025-06'
    const parse = (file, open = opening()) =>
      parseStatements(file, book.start, open, { period: 'quarter2' }, schema(book)).open
    const [bs, profit, cash] = sheets(prior)
    for (const [file, name] of [
      [bs, '现金流量表'],
      [cash, '资产负债表'],
    ]) {
      const open = parse([file])
      assert.match(missingReports(book.start, open).join(''), new RegExp(name))
      const result = calculate({ ...book, open })
      assert.deepEqual(result.openingCheck, { missingCash: true, mismatches: [] })
      assert.doesNotMatch(result.issues.join(''), /不符|相差/)
    }
    const partial = parse([sheets(zero)[2]], parse([bs]))
    assert.deepEqual(missingReports(book.start, partial), ['2025年二季报（利润表）'])
    const status = calculate({ ...book, open: partial }).openingCheck
    assert.equal(status.missingCash, false)
    assert.match(status.mismatches[0], /1,480.00 元/)
    const complete = parse([profit, cash], partial)
    assert.deepEqual(missingReports(book.start, complete), [])
    assert.deepEqual(calculate({ ...book, open: complete }).issues, [])
    assert.deepEqual(missingReports(book.start, parse(sheets(zero))), [])
  })
}

test('上年四季报只有单季数时列出缺口，补入年报后清除，独立同期比较不要求全年', () => {
  const b = example()
  const parse = (file, period, open = opening()) =>
    parseStatements(file, '2026-01', open, { period }, general).open
  const gaps = (open) => missingReports('2026-01', open)
  const compare = parse(sheets(b), 'compare2')
  assert.deepEqual(gaps(compare), [])
  const fourth = parse(singleQuarter(b, '12'), 'compare4', compare)
  assert.deepEqual(gaps(fourth), ['2025年三季报（利润表、现金流量表）'])
  assert.deepEqual(gaps(parse(sheets({ ...b, period: '2025-12' }, 'year'), 'year', fourth)), [])
})

for (const id of ['general', 'small']) {
  test(id + ' 核对后的年报按表保存，手工修改期初不改变报表，旧备份区分期初留存', () => {
    const source = { ...example(id), period: '2025-12' }
    const annual = sheets(source, 'year')
    const b = createBook('示例甲', '2026-07', id)
    const s = schema(b)
    const parse = (data) => parseStatements(data, b.start, b.open, { period: 'year' }, s).open
    b.open = parse([annual[1]])
    assert.deepEqual(Object.keys(b.open.filings.year), ['p'])
    b.open = parse([annual[0], annual[2]])
    assert.ok(b.open.filings.year.b && b.open.filings.year.c)
    assert.equal(b.open.filings.year.p[1], 56500)
    assert.equal(b.open.filings.year.b[1], 153000)
    assert.equal(b.open.filings.year.y[1], 0)
    b.open.lp[1] = 100
    const restored = JSON.parse(JSON.stringify(b))
    validateBook(restored)
    const view = () => pastReports(restored.open, b.start, s).find((item) => item.key === 'year')
    assert.equal(view().columns.p[0][1][1], 56500)
    assert.equal(view().retained, false)
    restored.open.filings.year.p[s.profit] += 1
    assert.throws(() => validateBook(restored), /往期报表/)
    delete restored.open.filings
    validateBook(restored)
    assert.equal(view().retained, true)
    assert.equal(view().columns.p[0][1][1], 100)
    source.entries.push(entry('销售收款', '2025-12-01', '', 22, s))
    b.open = parse([sheets(source, 'year')[1]])
    assert.equal(b.open.filings.year.p[1], 56522)
    assert.equal(b.open.filings.year.b[1], 153000)
  })
}
test('当年季报与上年同期独立，校验未通过的辅助比较列不冒充已核对数据', () => {
  const source = example()
  const b = createBook('示例甲', '2026-07', 'general')
  const data = sheets(source)
  const bs = data[0]
  bs.find((row) => row[0] === '资产总计')[1] += 1
  b.open = parseStatements(data, b.start, b.open, { period: 'compare2' }, general).open
  assert.equal(b.open.filings?.compare2?.b, undefined)
  assert.equal(b.open.comparisons['2025-Q2'].p[1], 31500)
  assert.deepEqual(b.open.b, {})
  b.open = parseStatements(sheets(source), b.start, b.open, { period: 'compare2' }, general).open
  assert.equal(b.open.filings.compare2.b[1], 148000)
  assert.deepEqual(b.open.b, {})
  validateBook(b)
})
test('年中启用后次年同期季报可从 open.quarters 读取上年同期比较栏', () => {
  const b = createBook('示例甲', '2026-04', 'general')
  const s = schema(b)
  const q1Profit = s.full('p', { 1: 12000 })
  const q1Cash = s.full('c', { 1: 12000, 34: 10000 })
  b.open.b = { 1: 22000, 61: 10000, 70: 12000 }
  b.open.y = { 1: 10000, 61: 10000 }
  b.open.p = { 1: 12000 }
  b.open.c = { 1: 12000, 34: 10000 }
  b.open.quarters = { '2026-Q1': { p: q1Profit, yp: q1Profit, c: q1Cash, yc: q1Cash } }
  b.entries = [entry('销售收款', '2027-01-15', '新年度收款', 5000, s)]
  validateBook(b)
  const r = calculate(b, '2027-03')
  const { comparative } = periodData(r, 'quarter')
  assert.equal(comparative.p[1], 12000)
  assert.equal(comparative.yp[1], 12000)
  assert.equal(comparative.c[1], 12000)
  const [, profit] = reports(r, 'quarter')
  assert.equal(profit.rows[0][1], 5000)
  assert.equal(profit.rows[0][2], 12000)
  assert.equal(profit.rows[0][4], 12000)
})
test('小企业导入往期报表时允许省略零值明细行，保留关键总额校验', () => {
  const b = createBook('示例丙', '2026-02', 'small')
  const s = schema(b)
  const data = [
    [
      ['资产负债表', '会小企 01 表', '2026年1月31日', '编制单位：示例丙'],
      ['资产', '行次', '期末余额', '年初余额', '负债和所有者权益', '行次', '期末余额', '年初余额'],
      ['货币资金', 1, '100.00', '80.00', '流动负债合计', 41, '0.00', '0.00'],
      ['流动资产合计', 15, '100.00', '80.00', '负债合计', 47, '0.00', '0.00'],
      ['非流动资产合计', 29, '0.00', '0.00', '实收资本（或股本）', 48, '80.00', '80.00'],
      ['资产总计', 30, '100.00', '80.00', '未分配利润', 51, '20.00', '0.00'],
      ['', '', '', '', '所有者权益（或股东权益）合计', 52, '100.00', '80.00'],
      ['', '', '', '', '负债和所有者权益（或股东权益）总计', 53, '100.00', '80.00'],
    ],
    [
      ['利润表', '会小企 02 表', '2026年1月', '编制单位：示例丙'],
      ['项目', '行次', '本年累计金额', '本月金额'],
      ['一、营业收入', 1, '20.00', '20.00'],
      ['二、营业利润（亏损以“-”号填列）', 21, '20.00', '20.00'],
      ['三、利润总额（亏损总额以“-”号填列）', 30, '20.00', '20.00'],
      ['四、净利润（净亏损以“-”号填列）', 32, '20.00', '20.00'],
    ],
    [
      ['现金流量表', '会小企 03 表', '2026年1月', '编制单位：示例丙'],
      ['项目', '行次', '本年累计金额', '本月金额'],
      ['销售产成品、商品、提供劳务收到的现金', 1, '20.00', '20.00'],
      ['经营活动产生的现金流量净额', 7, '20.00', '20.00'],
      ['投资活动产生的现金流量净额', 13, '0.00', '0.00'],
      ['筹资活动产生的现金流量净额', 19, '0.00', '0.00'],
      ['四、现金净增加额', 20, '20.00', '20.00'],
      ['加：期初现金余额', 21, '80.00', '80.00'],
      ['五、期末现金余额', 22, '100.00', '100.00'],
    ],
  ]
  const parsed = parseStatements(data, b.start, b.open, { period: 'prior' }, s)
  assert.equal(parsed.open.b[1], 10000)
  assert.equal(parsed.open.p[1], 2000)
  assert.equal(parsed.open.c[1], 2000)
  assert.equal(parsed.open.c[21], 8000)
  assert.equal(s.full('c', parsed.open.c)[22], 10000)
})

for (const id of ['general', 'small']) {
  test(id + ' 累计季报改为单季前须补齐前季，重导成功后按新金额汇总', () => {
    const source = example(id)
    const book = createBook('示例甲', '2025-07', id)
    const s = schema(book)
    const load = (q, rows) => parseStatements(rows, book.start, book.open, { period: 'quarter' + q }, s).open
    book.open = load(2, sheets(source))
    const old = structuredClone(book.open)
    assert.equal(calculate(book).p[s.profit], 49500)
    source.entries[4].amount += 10000
    const replacement = singleQuarter(source, '06')
    assert.throws(() => load(2, replacement), /缺少导入.*本年累计/)
    assert.deepEqual(book.open, old)
    book.open = load(1, singleQuarter(source, '03'))
    book.open = load(2, replacement)
    validateBook(book)
    assert.equal(calculate(book).p[s.profit], 59500)
    assert.deepEqual(missingReports(book.start, book.open), [])
  })
}

test('上年同期分次导入拒绝混合企业，备份还原后仍核对编制单位', () => {
  const book = createBook('示例甲', '2026-01', 'general')
  const load = (q, name) =>
    parseStatements(
      singleQuarter({ ...example(), name }, String(q * 3).padStart(2, '0')),
      book.start,
      book.open,
      { period: 'compare' + q },
      general,
    ).open
  book.open = JSON.parse(JSON.stringify(load(1, '示例甲')))
  validateBook(book)
  const old = structuredClone(book.open)
  assert.throws(() => load(2, '示例乙'), /编制单位不一致/)
  assert.throws(() => load(1, '示例乙'), /编制单位不一致/)
  assert.deepEqual(book.open, old)
  for (const q of [2, 3, 4]) book.open = load(q, '示例甲')
  validateBook(book)
  assert.equal(calculate(book).lp[general.profit], 54500)
})

test('重导上年四季报不可在缺少前三季时沿用旧全年数', () => {
  const source = { ...example(), period: '2025-12' }
  const load = (data, open) => parseStatements(data, '2026-01', open, { period: 'compare4' }, general).open
  const old = load(sheets(source), opening())
  assert.throws(() => load(singleQuarter(source, '12'), old), /缺少导入.*本年累计/)
})

test('未汇总的单季不能按零导出，补齐后放行，新设企业不受影响', async () => {
  const { requiredGaps } = await import('../src/integrity.js')
  const b = createBook('示例甲', '2025-07', 'general')
  const load = (q) =>
    parseStatements(
      singleQuarter(example(), q === 1 ? '03' : '06'),
      b.start,
      b.open,
      { period: 'quarter' + q },
      general,
    ).open
  assert.deepEqual(requiredGaps(b, '2025-12', 'year'), [])
  b.open = load(2)
  for (const mode of ['month', 'quarter', 'year'])
    assert.match(requiredGaps(b, '2025-12', mode).join(''), /一季报/)
  b.open = load(1)
  assert.deepEqual(requiredGaps(b, '2025-12', 'year'), [])
  assert.equal(calculate(b).p[24], 49500)
})
test('同期重导仅含累计列清除旧单季，避免误用旧比较数', () => {
  const source = example(),
    book = createBook('示例甲', '2026-01', 'general')
  const load = (ss) => parseStatements(ss, book.start, book.open, { period: 'compare2' }, general).open
  book.open = load(sheets(source))
  source.entries[4].amount += 10000
  const replacement = sheets(source)
  for (const t of replacement.slice(1)) for (const row of t.slice(2)) row.splice(1, 2)
  book.open = load(replacement)
  const row = reports(calculate(book, '2026-06'), 'quarter')[1].rows[23]
  assert.equal(row[2], '')
  assert.equal(row[4], 59500)
})
test('年报分次核对税号、名称与曾用名', () => {
  const source = { ...example(), period: '2025-12' }
  const data = sheets(source, 'year')
  const load = (sheet, open = opening(), aliases = []) =>
    parseStatements([sheet], '2026-01', open, { period: 'year', company: '示例甲', aliases }, general).open
  data[0][1].push('纳税人识别号：TEST00000000000001')
  const old = load(data[0])
  data[1][1][0] = '编制单位：示例乙'
  assert.throws(() => load(data[1], old), /编制单位/)
  assert.equal(load(data[1], old, ['示例乙']).lp[1], 56500)
  data[1][1].push('纳税人识别号：TEST00000000000002')
  assert.throws(() => load(data[1], old, ['示例乙']), /识别号/)
})
test('拒绝日期不完整、跨年或缺月的单季文件', () => {
  for (const span of ['2025-04-16至2025-06-15', '2024-04-01至2025-06-30', '2025-05-01至2025-06-30']) {
    const file = singleQuarter(example(), '06')
    for (const t of file) t[1][1] = '税款所属期起止：' + span
    assert.throws(
      () => parseStatements(file, '2025-07', opening(), { period: 'quarter2' }, general),
      /所属期/,
    )
  }
})
test('债券中的优先股行被省略时，仍归入正确的其他权益工具明细', () => {
  const source = example(),
    bs = sheets(source)[0]
  bs.find((row) => row[3]?.includes('其他权益工具'))[4] = 100
  bs.find((row) => row[3]?.includes('实收资本'))[4] -= 100
  const prefs = bs.filter((row) => row[3]?.includes('优先股'))
  prefs[0].splice(3, 3, '', '', '')
  prefs[1][4] = 100
  const b = parseStatements([bs], '2025-07', opening(), { period: 'quarter2' }, general).open.b
  assert.equal(b[51], 0)
  assert.equal(b[63], 10000)
})

test('上年同期比较栏与独立季报不符时提示复核，保留各自原值', async () => {
  const { reconcile } = await import('../src/integrity.js')
  const prior = example()
  const b = createBook('示例甲', '2026-07', 'general')
  const current = { ...prior, period: '2026-06' }
  const file = sheets(current)
  // These are the comparative figures printed in the 2026 filing.
  assert.equal(file[1][3][2], 315)
  b.open = parseStatements(file, b.start, b.open, { period: 'quarter2' }, general).open
  prior.entries[4].amount += 10000
  b.open = parseStatements(sheets(prior), b.start, b.open, { period: 'compare2' }, general).open
  validateBook(b)
  assert.match(reconcile(b).join(''), /同期比较栏与上年季报/)
  assert.equal(b.open.references['2026-Q2'].p[1], 31500)
  assert.equal(b.open.comparisons['2025-Q2'].p[1], 41500)
})
