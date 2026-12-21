import { rules, cashPairs } from './audit.js'
import { money, sum } from './amounts.js'

export const decimal = (n) => Number(money(n, false))
export const ref = (report, cell) => "'" + report.sheetName.replaceAll("'", "''") + "'!" + cell.address
const quoted = (text) => '"' + text.replaceAll('"', '""') + '"'
const isDash = (v) => /^[—–-]$/.test(v)

// SUM ignores the printed dashes and empty cells. Keep subtraction groups
// separate so detail lines (e.g. interest expense) aren't counted twice.
function expression(parts, address) {
  const group = (sign) => parts.filter((p) => p.sign === sign).map((p) => address(p.cell))
  const plus = group(1),
    minus = group(-1)
  return 'ROUND(SUM(' + plus.join(',') + ')' + (minus.length ? '-SUM(' + minus.join(',') + ')' : '') + ',2)'
}

function totals(report, column) {
  const checks = []
  const { items } = column
  for (const [key, terms] of Object.entries(rules[report.standard.id][report.kind])) {
    const cell = items[key]
    if (!cell) continue
    const parts = terms
      .map((id) => ({ sign: Math.sign(id), cell: items[Math.abs(id)] }))
      .filter((p) => p.cell)
    const partial = parts.length !== terms.length
    const operands = parts.map((p) => p.cell)
    const hasNumbers = operands.some((c) => c.value != null)
    let expected = null
    if (hasNumbers && !operands.some((c) => c.invalid)) {
      try {
        expected = sum(...parts.map((p) => p.sign * (p.cell.value ?? 0)))
      } catch {
        // Out of range. Keep the source and request review.
      }
    }
    // C30:D31 in the uploaded Shenzhen form are user inputs. Compare the
    // split with net profit, but never derive continuing operations for the filer.
    const split = report.standard.id === 'general' && report.kind === 'p' && cell.id === 25
    const check = { report, cell, operands, expected, partial }
    if (parts.length) {
      check.calculate = expression(parts, (c) => ref(report, c))
      if (!split && !partial && expected != null && !cell.invalid)
        check.local = expression(parts, (c) => c.address)
    }
    const calculation = parts
      .map(({ sign, cell }, i) => (sign < 0 ? ' − ' : i ? ' + ' : '') + cell.address)
      .join('')
    check.reason = !parts.length
      ? '缺少明细，无法核对'
      : (partial ? '明细不全，仅试算已识别项。' : '') + calculation
    if (split) check.reason = '持续经营与终止经营净利润之和应等于净利润。' + check.reason
    checks.push(check)
  }
  return checks
}

export function relations(reports) {
  const checks = []
  for (const report of reports) {
    for (const column of report.columns) {
      if (!column.populated) continue
      checks.push(...totals(report, column))
      if (report.kind !== 'b') continue
      const assets = column.items[report.standard.assets],
        owed = column.items[report.standard.total]
      if (assets && owed)
        checks.push({
          report,
          cell: assets,
          other: { report, cell: owed },
          operands: [owed],
          expected: owed.value,
          calculate: ref(report, owed),
          reason: '资产总计应等于负债和所有者权益总计（' + owed.address + '）',
        })
    }
    for (const f of report.findings) {
      if (f.cell.invalid && f.reason.includes('金额格式'))
        checks.push({
          report,
          cell: f.cell,
          format: true,
          reason: f.reason + '。在原格填入正确金额后重新核对。',
        })
      if (/未匹配|重复|行次与项目|本表没有足够/.test(f.reason))
        checks.push({ report, cell: f.cell, reason: f.reason })
    }
  }
  for (const { cash, bs, a, b, balance, start } of cashPairs(reports)) {
    const changes = bs.adjustments?.[start ? 1 : 0] || {}
    const excluded = balance[73]?.value ?? changes[73] ?? 0
    const included = balance[74]?.value ?? changes[74] ?? 0
    const adjust = (id, value, sign) =>
      balance[id]
        ? sign + 'SUM(' + ref(bs, balance[id]) + ')'
        : value
          ? sign + '(' + money(value, false) + ')'
          : ''
    const calculation = ref(bs, a) + adjust(73, excluded, '-') + adjust(74, included, '+')
    checks.push({
      report: cash,
      cell: b,
      other: { report: bs, cell: a },
      cash: true,
      operands: [a, balance[73], balance[74]].filter(Boolean),
      expected: cash.standard.cash({ 1: a.value, 73: excluded, 74: included }),
      calculate: 'ROUND(' + calculation + ',2)',
      reason: '现金口径差异仅提示复核。对照 ' + calculation + '，核实受限资金和现金等价物。',
    })
  }
  return checks
}

// Keep a disputed PDF value visible until the user explicitly chooses recalculation.
// A missing comparison column is never synthesized from the current period.
export function applyTotals(wb, checks, pdf) {
  const selectors = new Map()
  for (const row of checks) {
    if (!row.local) continue
    const { report, cell, expected } = row
    const sheet = wb.getWorksheet(report.sheetName)
    const output = sheet.getCell(cell.address)
    const disputed = pdf && cell.value !== expected
    let formula = row.local
    if (disputed) {
      if (!selectors.has(sheet)) {
        const n = report.headers.length
        sheet.unMergeCells('A1')
        if (n > 2) sheet.mergeCells(1, 1, 1, n - 1)
        const mode = sheet.getCell(1, n)
        mode.value = '保留原值'
        mode.dataValidation = {
          type: 'list',
          allowBlank: false,
          formulae: ['"保留原值,按明细重算"'],
          showErrorMessage: true,
          error: '请从下拉列表中选择',
        }
        mode.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF0CD' } }
        mode.font = { name: 'Microsoft YaHei', bold: true, color: { argb: 'FF98520D' } }
        mode.alignment = { horizontal: 'center', vertical: 'middle' }
        selectors.set(sheet, '$' + mode.address.slice(0, -1) + '$1')
      }
      const source = cell.value != null ? money(cell.value, false) : quoted(isDash(cell.raw) ? cell.raw : '')
      formula = 'IF(' + selectors.get(sheet) + '="按明细重算",' + formula + ',' + source + ')'
      row.reason = '右上角可选「按明细重算」。' + row.reason
    }
    output.value = { formula, result: cell.value == null ? cell.raw || '' : decimal(cell.value) }
    if (!output.numFmt || output.numFmt === 'General') output.numFmt = '#,##0.00;-#,##0.00;0.00'
    output.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3EEFB' } }
    output.font = { ...output.font, bold: true, color: { argb: 'FF19375A' } }
  }
}
