import test from 'node:test'
import assert from 'node:assert/strict'
import { opening } from '../src/model.js'
import { general } from '../src/general.js'
import { pdfTables, parseStatements } from '../src/tables.js'

function line(y, ...cells) {
  const parts = cells.map(([mid, t]) => {
    const w = t.length * 8
    return { x: mid - w / 2, w, t, y, height: 8 }
  })
  return { y, parts, text: parts.map((p) => p.t).join('') }
}
function profit(q, value, company = '示例甲') {
  const start = String(q * 3 - 2).padStart(2, '0')
  const end = String(q * 3).padStart(2, '0')
  return [
    line(10, [150, '利润表（一般企业）'], [380, '会企02表']),
    line(
      24,
      [100, '税款所属期起止：'],
      [250, '2025-' + start + '-01 至 2025-' + end + '-' + (q === 1 || q === 4 ? '31' : '30')],
    ),
    line(40, [160, '编制单位：' + company + '报送日期：2026-03-24单位：元']),
    line(52, [240, '本期'], [340, '上期']),
    line(58, [60, '项　目']),
    line(64, [240, '发生额'], [340, '发生额']),
    ...['一、营业收入', '二、营业利润', '三、利润总额', '四、净利润'].map((k, i) =>
      line(80 + i * 16, [80, k], [245, value], [345, '99.00']),
    ),
  ]
}
test('会企报表跨行表头、所属期、报送日和上期金额分别处理', () => {
  const quarterly = ['10.00', '20.01', '30.00', '(5.00)'].map((v, i) => pdfTables([profit(i + 1, v)])[0])
  const parse = (sheets, source = {}) => parseStatements(sheets, '2026-01', opening(), source, general)
  assert.throws(() => parse([quarterly[3]]), /未列本年累计/)
  const comparison = parse([quarterly[3]], { period: 'compare4' })
  assert.equal(comparison.open.comparisons['2025-Q4'].p[1], -500)
  const annual = parse(quarterly, { period: 'year' })
  assert.equal(annual.open.lp[1], 5501)
  assert.equal(annual.company, '示例甲')
  assert.equal(annual.target, '2025-12')
  assert.throws(() => parse(quarterly.slice(1), { period: 'year' }), /缺少第 1/)
  assert.throws(
    () => parse([...quarterly.slice(0, 3), ...pdfTables([profit(4, '0', '示例乙')])], { period: 'year' }),
    /编制单位不一致/,
  )
})
test('资产表合并文字块与上下两行列名按坐标还原，左右金额互不串列', () => {
  const first = [
    line(10, [230, '资 产 负 债 表']),
    line(20, [200, '2025年12月31日']),
    line(
      30,
      [92, '资产期末'],
      [172, '上年年末'],
      [334, '负债和所有者权益（或股东权益）期末'],
      [470, '上年年末'],
    ),
    line(40, [100, '余额'], [172, '余额'], [394, '余额'], [470, '余额']),
    line(60, [35, '货币资金'], [111, '3,210.15'], [190, '0'], [265, '短期借款'], [406, '12.34'], [492, '0']),
  ]
  const [sheet] = pdfTables([first])
  assert.deepEqual(sheet[1], [
    '资产',
    '期末余额',
    '上年年末余额',
    '负债和所有者权益',
    '期末余额',
    '上年年末余额',
  ])
  assert.deepEqual(sheet[2], ['货币资金', '3,210.15', '0'])
  assert.deepEqual(sheet[3], ['', '', '', '短期借款', '12.34', '0'])
})
test('识别封面与无表头续页，拒绝陌生页、单位变化和错误入口', () => {
  const page = profit(1, '10.00')
  const skipped = []
  const sheets = pdfTables([[line(10, [200, '财务报表封面'])], page.slice(0, 8), page.slice(8)], { skipped })
  assert.deepEqual(skipped, [1])
  assert.equal(parseStatements(sheets, '2025-04', opening(), {}, general).open.p[1], 1000)
  assert.throws(() => pdfTables([page, [line(10, [100, '未知项目'], [240, '78.00'])]]), /第 2 页.*表头/)
  assert.throws(() => pdfTables([page, [line(10, [90, '单位：万元']), ...page.slice(8)]]), /人民币元/)
  assert.throws(() => pdfTables([page, profit(2, '10.00')]), /期间或单位/)
  assert.throws(() => pdfTables([page], { type: 'ledger' }), /期初数据/)
  assert.throws(() => pdfTables([page, []]), /第 2 页.*无可识别文字/)
})

function numberedProfit(headers) {
  return [
    ...profit(1, '0').slice(0, 3),
    ...headers,
    ...['一、营业收入', '二、营业利润', '三、利润总额', '四、净利润'].map((name, i) =>
      line(80 + i * 16, [65, name], [175, String(i + 1)], [245, '(15.27)'], [345, '99.00']),
    ),
  ]
}
test('利润表项目后的行次或栏次只用于编号，保留本期和上期原列序', () => {
  for (const num of ['行次', '栏次']) {
    for (const header of [
      [line(50, [60, '项 目'], [175, num], [245, '本期金额'], [345, '上期金额'])],
      [line(50, [60, '项目'], [175, num], [245, '本期金额（元）'], [345, '上期金额（元）'])],
      [line(50, [60, '项目'], [175, num], [245, '本期金额\u200b'], [345, '上期金额'], [450, '单位：元'])],
      [
        line(50, [60, '项'], [175, num[0]], [245, '本期'], [345, '上期']),
        line(61, [60, '目'], [175, '次'], [245, '金额'], [345, '金额']),
      ],
      [line(50, [200, '项目' + num + '本期金额上期金额'])],
    ]) {
      const page = numberedProfit(header)
      const [sheet] = pdfTables([page])
      assert.deepEqual(sheet[1], ['项目', num, '本期金额', '上期金额'])
      assert.deepEqual(sheet[2], ['一、营业收入', '1', '(15.27)', '99.00'])
      assert.equal(
        parseStatements([sheet], '2025-04', opening(), { period: 'quarter1' }, general).open.p[1],
        -1527,
      )
    }
  }
})

test('表头不清时按页确认列名，保留反序、空白及原金额，禁止按金额大小猜测', () => {
  const page = numberedProfit([line(52, [60, '项目'], [175, '栏次'], [245, '列甲'], [345, '列乙'])])
  page.at(-1).parts.splice(2, 1)
  const pages = [[line(20, [120, '财务报表封面'])], page]
  assert.throws(
    () => pdfTables(pages),
    (err) =>
      err.columnRequest?.page === 2 && err.columnRequest.samples[0].values.join('|') === '1|(15.27)|99.00',
  )
  const parse = (names) => pdfTables(pages, { columns: { 2: names } })
  assert.throws(() => parse(['栏次', '本期金额', '本期金额']), /不同的列名/)
  const [sheet] = parse(['栏次', '上期金额', '本期金额'])
  assert.deepEqual(sheet.at(-1), ['四、净利润', '4', '', '99.00'])
  assert.equal(
    parseStatements([sheet], '2025-04', opening(), { period: 'quarter1' }, general).open.p[1],
    9900,
  )
})

test('所有者权益变动表不拼入利润表，真正的续页仍校验金额列', () => {
  const page = profit(4, '10.00')
  const header = line(30, [60, '项目'], [150, '行次'], [240, '本期金额'], [340, '上期金额'])
  const equity = [
    line(10, [180, '所有者权益变动表（适用执行企业会计准则的一般企业）']),
    header,
    line(50, [60, '一、上年年末余额'], [150, '1'], [240, '987.65'], [340, '0']),
  ]
  const skipped = [],
    equityPages = []
  const sheets = pdfTables([[line(10, [100, '财务报表封面'])], page, equity], { skipped, equityPages })
  assert.deepEqual(sheets, pdfTables([page]))
  assert.deepEqual(skipped, [1])
  assert.deepEqual(equityPages, [3])
  assert.throws(() => pdfTables([page, [header, ...page.slice(-1)]]), /第 2 页.*续页表头与上一页不一致/)
  assert.throws(() => pdfTables([equity]), /已跳过.*所有者权益变动表.*未找到/)
  assert.throws(() => pdfTables([equity, [line(10, [90, '陌生附件'])], page]), /第 2 页.*表头/)
  const same = [
    line(10, [160, '所有者权益（或股东权益）']),
    line(20, [120, '变 动 表（续）']),
    ...page.slice(3),
  ]
  assert.deepEqual(pdfTables([same, page, same]), pdfTables([page]))
  const last = [line(10, [100, '四、本年年末余额'], [240, '0'])]
  assert.deepEqual(pdfTables([equity, last, page]), pdfTables([page]))
  assert.throws(() => pdfTables([page, last]), /第 2 页.*表头/)
})

test('资产负债表右侧总计跨行，按金额所在行对齐并保留两列原值', () => {
  const top = [
    line(10, [180, '资产负债表']),
    line(
      30,
      [42, '资产'],
      [120, '期末余额'],
      [200, '上年年末余额'],
      [325, '负债和所有者权益'],
      [440, '期末余额'],
      [525, '上年年末余额'],
    ),
    line(50, [320, '所有者权益（或股东权益）合计'], [440, '80.01'], [525, '70.02']),
  ]
  const amounts = [
    [40, '资产总计'],
    [120, '98.76'],
    [200, '0'],
    [440, '98.76'],
    [525, '0'],
  ]
  const total = '负债和所有者权益（或股东权益）总计'
  for (const fragments of [
    ['负债和所有者权益（或股东权益）', '总计'],
    ['负债和所有者', '权益（或股', '东权益）总计'],
    ['负债和', '所有者权益', '（或股东权益）', '总计'],
  ]) {
    for (let i = 0; i < fragments.length; i++) {
      const rows = fragments.map((name, j) => line(70 + 13 * j, [320, name], ...(i === j ? amounts : [])))
      const [sheet] = pdfTables([[...top, ...rows]], { layout: [] })
      assert.equal(sheet.length, 4)
      assert.deepEqual(sheet.at(-1), ['资产总计', '98.76', '0', total, '98.76', '0'])
      assert.deepEqual(pdfTables([[...top, ...rows]])[0].at(-1), [
        '',
        '',
        '',
        '负债和所有者权益(或股东权益)总计',
        '98.76',
        '0',
      ])
    }
  }
  const centered = [
    line(70, [320, '实收资本']),
    line(76, [440, '80.01'], [525, '70.02']),
    line(82, [320, '（或股本）']),
    line(104, [320, '负债和所有者权益']),
    line(113, ...amounts),
    line(122, [320, '（或股东权益）总计']),
  ]
  const [aligned] = pdfTables([[...top, ...centered]], { layout: [] })
  assert.deepEqual(aligned.at(-2).slice(3), ['实收资本（或股本）', '80.01', '70.02'])
  assert.deepEqual(aligned.at(-1), ['资产总计', '98.76', '0', total, '98.76', '0'])
  const both = [
    line(70, [320, '负债和所有者权益'], [440, '98.76']),
    line(83, [320, '（或股东权益）总计'], [440, '12.34']),
  ]
  const [sheet] = pdfTables([[...top, ...both]], { layout: [] })
  assert.deepEqual(
    sheet.slice(-2).map((row) => row[4]),
    ['98.76', '12.34'],
  )
})

test('利润表的填列说明尚未闭合时，不能把末行和金额拆成另一项', () => {
  const page = profit(1, '10.00')
  const name = '以摊余成本计量的金融资产终止确认收益（损失以“-”号填'
  page.push(line(150, [140, name]), line(156, [245, '0'], [345, '0']), line(162, [80, '列）']))
  assert.deepEqual(pdfTables([page], { layout: [] })[0].at(-1), [name + '列）', '0', '0'])
})

test('资产负债表左右两栏紧贴时保留千分位、括号负数、零和空白，不按数值大小猜测', () => {
  const top = [
    line(10, [180, '资产负债表']),
    line(
      30,
      [42, '资产'],
      [120, '期末余额'],
      [200, '上年年末余'],
      [325, '负债和所有者权益'],
      [440, '期末余额'],
      [525, '上年年末余'],
    ),
    line(40, [200, '额'], [525, '额']),
  ]
  const joined = line(
    45,
    [50, '流动资产合计'],
    [195, '9,401.27 4,200.16流动负债合计'],
    [440, '2.80'],
    [525, '6.08'],
  )
  assert.deepEqual(pdfTables([[...top, joined]], { layout: [] })[0][2], [
    '流动资产合计',
    '9,401.27',
    '4,200.16',
    '流动负债合计',
    '2.80',
    '6.08',
  ])
  for (const v of ['12,345.67', '(8,765.43)', '0', '—', '-9.27']) {
    const page = [
      ...top,
      line(50, [50, '货币资金'], [232, v + '短期借款'], [440, '22.11'], [525, '101.20']),
      line(
        70,
        [50, '其他流动资产'],
        [120, '0'],
        [200, '6.78'],
        [258, '其他流动负债'],
        [440, '0'],
        [525, '0'],
      ),
      line(90, [50, '资产总计'], [120, '6.78'], [232, v + '负债和所有者'], [440, '22.11'], [525, '101.20']),
      line(100, [320, '权益（或股东权益）总计']),
    ]
    const [sheet] = pdfTables([page], { layout: [] })
    assert.deepEqual(sheet[2], ['货币资金', '', v, '短期借款', '22.11', '101.20'])
    assert.deepEqual(sheet[3], ['其他流动资产', '0', '6.78', '其他流动负债', '0', '0'])
    assert.deepEqual(sheet[4], [
      '资产总计',
      '6.78',
      v,
      '负债和所有者权益（或股东权益）总计',
      '22.11',
      '101.20',
    ])
  }
})
