import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { auditPdf } from '../src/audit.js'
import { writeAudit } from '../src/auditWorkbook.js'
import { reports, calculate, entry, schema } from '../src/model.js'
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
  assert.equal(bs.getCell('B5').fill.fgColor.argb, 'FFFFF0CD')
  assert.equal(profit.getCell('B22').value, -12.35)
  assert.equal(profit.getCell('B22').fill.fgColor.argb, 'FFFEE4E2')
  assert.match(profit.getCell('B22').note, /核对值 -12.34 元/)
  assert.equal(profit.getCell('C27').value, 1)
  assert.match(profit.getCell('C27').note, /原值减核对值 1.00 元/)
  assert.equal(cash.getCell('B41').value, 588.66)
  assert.match(cash.getCell('B41').note, /计算不符.*[\s\S]*待复核/)
  assert.ok(list.getColumn(2).values.includes('利润表!C27'))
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
