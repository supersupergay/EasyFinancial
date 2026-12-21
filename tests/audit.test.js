import { general } from '../src/general.js'
import { parseStatements, pdfTables } from '../src/tables.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { auditPdf } from '../src/audit.js'
import { filingForm, writeForms } from '../src/formsWorkbook.js'
import { writeAudit } from '../src/auditWorkbook.js'
import { reports, calculate, entry, schema, opening } from '../src/model.js'
import { createBook } from '../src/demo.js'
import { money } from '../src/amounts.js'

function line(y, row) {
  const parts = row.map((t, i) => ({ t, x: i * 400 + 10, w: t.length * 8, height: 8, y })).filter((p) => p.t)
  return { parts, y, text: row.join('') }
}
function sample(id = 'general', mode = 'year') {
  const book = createBook('示例甲', '2025-01', id)
  book.period = '2025-12'
  const s = schema(book)
  book.open.b = { 1: 10000, [s.liabilities]: 10000 }
  book.open.lc = { [s.begin]: 10000 }
  book.entries = [entry('取得借款', '2025-03-01', '', 50000, s), entry('办公费用', '2025-12-02', '', 1234, s)]
  return reports(calculate(book), mode).map(({ title, code, date, headers, rows }) => [
    line(10, [title, code]),
    line(20, ['编制单位：示例甲', date, '单位：元']),
    line(30, headers),
    ...rows.map((row, i) =>
      line(
        40 + i * 12,
        row.map((v, n) => (typeof v === 'number' ? (headers[n] === '行次' ? String(v) : money(v)) : v)),
      ),
    ),
  ])
}
function change(page, name, col, text) {
  const row = page.find((l) => l.parts[0]?.t.includes(name))
  const index = row.parts.findIndex((p) => p.x === 10 + col * 400)
  if (!text) row.parts.splice(index, 1)
  else row.parts[index].t = text
  row.text = row.parts.map((p) => p.t).join('')
}

for (const id of ['small', 'general']) {
  test(id + ' 三表按 PDF 原列核对，正确报表及含借款的四季度不误报', () => {
    for (const mode of ['year', 'quarter']) {
      const result = auditPdf(sample(id, mode))
      for (const form of result.reports) {
        assert.equal(form.standard.id, id)
        assert.deepEqual(
          form.findings.map((f) => f.reason),
          [],
        )
        assert.ok(form.checks > 0)
      }
    }
  })
}
test('错误合计、上期金额、括号负数及现金口径差异同时导出，原值未覆盖', async () => {
  const pages = sample()
  change(pages[1], '营业利润', 1, '(12.35)')
  change(pages[1], '净利润', 2, '1.00')
  change(pages[2], '期末现金', 1, '588.66')
  const original = structuredClone(pages)
  const audit = auditPdf(pages)
  assert.deepEqual(pages, original)
  const wb = new ExcelJS.Workbook()
  const result = writeAudit(wb, audit)
  assert.ok(result.errors >= 3)
  assert.equal(result.warnings, 2)
  const reloaded = new ExcelJS.Workbook()
  await reloaded.xlsx.load(await wb.xlsx.writeBuffer())
  const [bs, profit, cash, list, raw] = reloaded.worksheets
  assert.equal(bs.getCell('B5').value, 587.66)
  assert.ok(
    bs.conditionalFormattings.some(
      (f) => f.ref === 'B5' && f.rules.some((r) => r.formulae[0].includes('待复核')),
    ),
  )
  assert.equal(profit.getCell('B22').result, -12.35)
  assert.equal(profit.getCell('C1').value, '保留原值')
  assert.match(profit.getCell('B22').formula, /按明细重算/)
  assert.ok(
    profit.conditionalFormattings.some(
      (f) => f.ref === 'B22' && f.rules.some((r) => r.formulae[0].includes('计算不符')),
    ),
  )
  assert.match(profit.getCell('B22').note, /核对值 -12.34 元/)
  assert.equal(profit.getCell('C27').result, 1)
  assert.match(profit.getCell('C27').note, /原值减核对值 1.00 元/)
  assert.equal(cash.getCell('B41').result, 588.66)
  assert.match(cash.getCell('B41').note, /计算不符.*[\s\S]*待复核/)
  const row = list.getColumn(2).values.indexOf('利润表!C27')
  assert.ok(row > 3)
  assert.equal(list.getCell('F' + row).value, 1)
  assert.equal(list.getCell('G' + row).result, 1)
  assert.equal(list.getCell('I' + row).result, 1)
  assert.equal(list.getCell('A' + row).result, '计算不符')
  assert.match(list.getCell('G' + row).formula, /'利润表'!C27/)
  assert.match(list.getCell('H' + row).formula, /'利润表'!C25/)
  assert.match(list.getCell('E1').formula, /COUNTIF/)
  assert.ok(raw.getColumn(3).values.some((v) => v?.includes('(12.35)')))
})
test('保留空白、横线、零和不认识的项目，缺数不作确定性报错', () => {
  const [, p] = sample()
  change(p, '营业利润', 1, '')
  change(p, '利润总额', 1, '—')
  change(p, '所得税费用', 1, '0')
  p.push(line(880, ['未知行', '1.23', '0']))
  const {
    reports: [report],
  } = auditPdf([p])
  const first = report.columns[0].items
  assert.equal(first[19].raw, '')
  assert.equal(first[22].raw, '—')
  assert.equal(first[23].value, 0)
  assert.ok(report.findings.some((f) => f.cell.name === '未知行' && f.level === '待复核'))
  assert.ok(report.findings.some((f) => f.cell === first[19] && f.level === '待复核'))
})
test('现金期初核对区分单季和累计，不跨单位和期间匹配', () => {
  const pages = sample('general', 'quarter')
  change(pages[2], '期初现金', 1, '120.00')
  const hasCashHint = () =>
    auditPdf(pages).reports.some((r) => r.findings.some((f) => f.reason.includes('现金口径')))
  assert.equal(hasCashHint(), false)
  change(pages[2], '期末现金', 1, '120.00')
  assert.equal(hasCashHint(), true)
  pages[2][1] = line(20, ['编制单位：示例乙', '2025年第4季度', '单位：元'])
  assert.equal(hasCashHint(), false)
  pages[2][1] = line(20, ['编制单位：示例甲', '2025年第3季度', '单位：元'])
  assert.equal(hasCashHint(), false)
})

test('所有者权益变动表及续页仅保留原文，现金流量表沿用 PDF 页码', () => {
  const pages = sample()
  const original = auditPdf(pages)
  pages.splice(
    2,
    0,
    [
      line(10, ['所有者权益变动表（适用执行企业会计准则的一般企业）']),
      line(20, ['项目', '本期金额', '上期金额']),
      line(30, ['年初余额', '987.65', '0']),
    ],
    [line(10, ['（四）所有者权益内部结转', '987.65', '0'])],
  )
  const audit = auditPdf(pages)
  assert.deepEqual(
    audit.reports.map((r) => r.rows),
    original.reports.map((r) => r.rows),
  )
  assert.ok(audit.reports[2].pages.every((p) => p === 5))
  const wb = new ExcelJS.Workbook()
  assert.deepEqual(writeAudit(wb, audit), { errors: 0, warnings: 0 })
  assert.deepEqual(
    wb.worksheets.map((s) => s.name),
    ['资产负债表', '利润表', '现金流量表', '核对清单', 'PDF 原文'],
  )
  assert.match(wb.getWorksheet('核对清单').getCell('A2').value, /已跳过第 3、4 页的所有者权益变动表/)
  assert.match(wb.getWorksheet('PDF 原文').getColumn(3).values.join(''), /所有者权益内部结转.*987.65/)
})

test('现金流量表中购建长期资产所支付的现金跨行时计入流出小计，保留原措辞', () => {
  const cash = sample()[2]
  const i = cash.findIndex((l) => l.text.includes('购建固定资产'))
  cash.splice(
    i,
    1,
    line(cash[i].y - 10, ['购建固定资产、无形资产和']),
    line(cash[i].y, ['其他长期资产所支付的现金', '27.31', '0']),
  )
  const report = auditPdf([cash]).reports[0]
  assert.equal(report.columns[0].items[17]?.value, 2731)
  assert.equal(report.columns[0].items[17].name, '购建固定资产、无形资产和其他长期资产所支付的现金')
  assert.ok(report.findings.some((f) => f.cell.id === 21 && f.expected === 2731 && f.level === '计算不符'))
})

for (const id of ['general', 'small']) {
  test(id + ' 账套导出的季报按本期和累计列分别计算，公式结果与账套精确到分一致', async () => {
    const book = createBook('示例甲', '2025-01', id)
    book.period = '2025-06'
    const standard = schema(book)
    book.entries = [
      entry('取得借款', '2025-02-02', '', 50000, standard),
      entry('办公费用', '2025-04-02', '', 1234, standard),
    ]
    const forms = reports(calculate(book), 'quarter')
    const file = new ExcelJS.Workbook()
    writeForms(file, forms, '示例甲')
    const checked = new ExcelJS.Workbook()
    await checked.xlsx.load(await file.xlsx.writeBuffer())
    const list = checked.getWorksheet('核对清单')
    assert.match(list.getCell('E1').result, /计算不符 0 项.*待复核 0 项/)
    for (const [index, form] of forms.map(filingForm).entries()) {
      const kind = ['b', 'p', 'c'][index]
      const sheet = checked.getWorksheet(form.title)
      for (const [r, row] of form.rows.entries()) {
        for (const [j, v] of row.entries()) {
          const printed = sheet.getCell(r + (form.general ? 6 : 5), j + (form.general ? 2 : 1))
          const n = form.general ? form.ids[r]?.[j >= 4 && kind === 'b' ? 1 : 0] : row[j >= 4 ? 5 : 1]
          if (
            typeof v === 'number' &&
            form.headers[j] !== '行次' &&
            standard.totals[kind].includes(n) &&
            !(form.general && kind === 'p' && n === 25)
          ) {
            assert.match(printed.formula, /^ROUND\(SUM\(/)
            assert.equal(printed.result, v / 100)
          } else assert.ok(!printed.formula)
        }
      }
    }
    const current = list.getColumn(5).values
    assert.ok(current.includes('本季度金额') && current.includes('本年累计金额'))
    if (id === 'general') assert.ok(!current.includes('上年同期金额'))
  })
}

test('PDF 只给部分明细时不覆盖原值，试算与无法识别的项目保留待复核提示', () => {
  const [, p] = sample()
  p.splice(
    p.findIndex((l) => l.text.includes('营业成本')),
    1,
  )
  p.push(line(950, ['未识别项目', '2.30', '']))
  const wb = new ExcelJS.Workbook()
  writeAudit(wb, auditPdf([p]))
  const sheet = wb.getWorksheet('利润表')
  const list = wb.getWorksheet('核对清单')
  const i = list.getColumn(2).values.indexOf('利润表!B21')
  assert.equal(sheet.getCell('B21').value, -12.34)
  assert.equal(list.getCell('A' + i).result, '待复核')
  assert.match(list.getCell('J' + i).value, /明细不全/)
  assert.ok(list.getColumn(10).values.some((t) => String(t).includes('未匹配')))
})

test('账套导出使用原受限资金及等价物调整，不把二季度期初与上年末比较', () => {
  const b = createBook('示例', '2025-01', 'general')
  b.open.b = { 1: 10000, 2: 5000, 73: 2500, 74: 500, 35: 15000 }
  b.period = '2025-06'
  const wb = new ExcelJS.Workbook()
  writeForms(wb, reports(calculate(b), 'quarter'), b.name)
  const list = wb.getWorksheet('核对清单')
  const cash = list.getColumn(10).values.flatMap((x, i) => (String(x).includes('现金口径') ? [i] : []))
  assert.equal(cash.length, 3)
  for (const i of cash) {
    assert.equal(list.getCell('H' + i).result, 80)
    assert.equal(list.getCell('A' + i).result, '相符')
  }
})

test('深圳一般企业三表年报的 52 个金额公式及 8 个跨表引用，单表导出不依赖其他工作表', async () => {
  const b = createBook('示例甲', '2025-01', 'general')
  b.period = '2025-12'
  const forms = reports(calculate(b), 'year')
  const file = new ExcelJS.Workbook()
  writeForms(file, forms, b.name)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.xlsx.writeBuffer())
  const [bs, p, c] = wb.worksheets
  function formulas(sheet) {
    const cells = []
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.formula) cells.push(cell.address)
      }),
    )
    return cells
  }
  const flow = (rows) => ['C3', 'E3', 'C4', 'E4', ...rows.flatMap((r) => ['C' + r, 'D' + r])]
  assert.deepEqual(formulas(bs), [
    'D20',
    'E20',
    'H20',
    'I20',
    'H32',
    'I32',
    'H33',
    'I33',
    'D40',
    'E40',
    'H45',
    'I45',
    'D46',
    'E46',
    'H46',
    'I46',
  ])
  assert.deepEqual(formulas(p), flow([24, 27, 29, 32, 33, 38, 45]))
  assert.deepEqual(formulas(c), flow([10, 15, 16, 23, 28, 29, 34, 38, 39, 41, 43]))
  assert.equal(
    p.getCell('C24').formula,
    'ROUND(SUM(C6,C15,C16,C19,C20,C21,C22,C23)-SUM(C7,C8,C9,C10,C11,C12),2)',
  )
  assert.equal(c.getCell('C28').formula, 'ROUND(SUM(C24,C25,C26,C27),2)')
  assert.equal(bs.getCell('D3').value, null)
  for (const sheet of [p, c]) {
    assert.match(sheet.getCell('C3').formula, /'资产负债表'!D3/)
    assert.equal(sheet.getCell('E3').result, b.name)
    assert.equal(sheet.getCell('C4').result.toISOString().slice(0, 10), '2025-01-01')
    assert.equal(sheet.getCell('E4').result.toISOString().slice(0, 10), '2025-12-31')
  }
  assert.equal(p.getCell('C30').value, 0)
  assert.equal(p.getCell('C31').value, 0)
  assert.equal(p.getCell('C47').value, null)
  assert.equal(p.getCell('D48').value, null)
  const single = new ExcelJS.Workbook()
  writeForms(single, [forms[1]], b.name)
  assert.deepEqual(formulas(single.worksheets[0]), formulas(p).slice(4))
  assert.equal(single.worksheets[0].getCell('E3').value, b.name)
})

test('PDF 每股收益保留小数和括号负数，不作为利润表金额导入或核对', () => {
  const [, p] = sample()
  p.push(
    line(920, ['七、每股收益：', '', '']),
    line(932, ['（一）基本每股收益（元/股）', '0.1234', '0']),
    line(944, ['（二）稀释每股收益', '(0.02)', '']),
  )
  const audit = auditPdf([p])
  assert.deepEqual(audit.reports[0].findings, [])
  const wb = new ExcelJS.Workbook()
  writeAudit(wb, audit)
  const sheet = wb.getWorksheet('利润表')
  assert.equal(sheet.getCell('B' + (sheet.rowCount - 1)).value, 0.1234)
  assert.equal(sheet.getCell('B' + sheet.rowCount).value, -0.02)
  assert.doesNotThrow(() =>
    parseStatements(pdfTables([p]), '2026-01', opening(), { period: 'year' }, general),
  )
})

test('PDF 金额超过两位小数时保留原文，改正后可按数值和精度重新核对', () => {
  const [, p] = sample()
  change(p, '营业成本', 1, '1.234')
  const wb = new ExcelJS.Workbook()
  writeAudit(wb, auditPdf([p]))
  const [profit, list] = wb.worksheets
  assert.equal(profit.getCell('B5').value, '1.234')
  const i = list.getColumn(2).values.indexOf('利润表!B5')
  assert.ok(i > 3)
  assert.equal(list.getCell('A' + i).result, '待复核')
  assert.ok(list.getCell('A' + i).formula.includes('ROUND(G' + i + ',2)'))
  assert.equal(profit.getCell('B22').formula, undefined)
})

test('资产负债表中间两栏粘连时，合计名称、四个金额及公式分别归位，原文不变', async () => {
  const [page] = sample()
  const row = page.find((l) => l.parts[0]?.t === '流动资产合计')
  const [previous, liability] = row.parts.splice(2, 2)
  row.parts.splice(2, 0, { ...previous, t: previous.t + liability.t, w: previous.w + liability.w })
  const copy = structuredClone(page)
  const audit = auditPdf([page])
  assert.deepEqual(
    audit.reports[0].rows.find((r) => r[0].startsWith('流动资产合计')),
    ['流动资产合计', '587.66', '100.00', '流动负债合计', '600.00', '100.00'],
  )
  assert.deepEqual(audit.reports[0].findings, [])
  assert.deepEqual(page, copy)
  const file = new ExcelJS.Workbook()
  writeAudit(file, audit)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.xlsx.writeBuffer())
  const [bs, checks, raw] = wb.worksheets
  const i = bs.getColumn(1).values.indexOf('流动资产合计')
  assert.equal(bs.getCell('D' + i).value, '流动负债合计')
  for (const [col, value] of [
    ['B', 587.66],
    ['C', 100],
    ['E', 600],
    ['F', 100],
  ]) {
    const cell = bs.getCell(col + i)
    assert.ok(cell.formula.startsWith('ROUND(SUM(' + col))
    assert.equal(cell.result, value)
    assert.equal(cell.note, undefined)
  }
  assert.match(checks.getCell('E1').result, /计算不符 0 项.*待复核 0 项/)
  assert.ok(raw.getColumn(3).values.some((v) => v?.includes('100.00流动负债合计')))
  const [sheet] = pdfTables([page])
  assert.deepEqual(
    sheet.find((r) => r[0] === '流动资产合计'),
    ['流动资产合计', '587.66', '100.00'],
  )
  assert.deepEqual(
    sheet.find((r) => r[3] === '流动负债合计'),
    ['', '', '', '流动负债合计', '600.00', '100.00'],
  )
})
