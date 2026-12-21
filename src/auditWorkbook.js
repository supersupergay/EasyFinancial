import { applyTotals, decimal, ref, relations } from './excelChecks.js'

const red = 'B42318',
  orange = '98520D',
  navy = '19375A',
  blue = '275688'
const ink = (hex) => ({ argb: 'FF' + hex })
const fill = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: ink(hex) })
const numberFormat = '#,##0.00;-#,##0.00;0.00'
const style = (cell, bg, color = '23374F', bold = false, align = 'left', size = 10) => {
  cell.font = { name: 'Microsoft YaHei', size, bold, color: ink(color) }
  cell.fill = fill(bg)
  cell.alignment = {
    horizontal: align,
    vertical: 'middle',
    wrapText: align !== 'right',
    shrinkToFit: align === 'right',
    indent: align === 'center' ? 0 : 1,
  }
}
function sheetFor(wb, name, widths, title, subtitle, headers) {
  const sheet = wb.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 3, showGridLines: false }],
    pageSetup: {
      orientation: widths.length >= 6 ? 'landscape' : 'portrait',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '1:3',
    },
  })
  widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w))
  for (const i of [1, 2]) {
    sheet.mergeCells(i, 1, i, widths.length)
    const cell = sheet.getCell(i, 1)
    cell.value = i === 1 ? title : subtitle
    style(cell, i === 1 ? navy : 'EAF3FD', i === 1 ? 'FFFFFF' : blue, i === 1, 'left', i === 1 ? 14 : 10)
    sheet.getRow(i).height =
      i === 1 ? 34 : Math.max(36, Math.ceil((subtitle.length * 2.4) / widths.reduce((a, b) => a + b)) * 19)
  }
  const head = sheet.addRow(headers)
  head.height = 31
  head.eachCell((c) => style(c, blue, 'FFFFFF', true, 'center'))
  return sheet
}
function writeReport(wb, report) {
  const { headers, rows, meta, standard, kind, cells, findings, sheetName } = report
  const widths = headers.map((h) =>
    /行次|栏次|附注/.test(h) ? 9 : h === '项目' ? 58 : /余额|金额/.test(h) ? 21 : 34,
  )
  const sheet = sheetFor(wb, sheetName, widths, sheetName, meta.join('  '), headers)
  rows.forEach((row, i) => {
    const line = sheet.addRow(row)
    line.height = kind === 'b' ? 34 : 31
    row.forEach((v, j) =>
      style(
        line.getCell(j + 1),
        i % 2 ? 'F3F7FC' : 'FFFFFF',
        '23374F',
        false,
        /行次|栏次|附注/.test(headers[j]) ? 'center' : 'left',
      ),
    )
  })
  const flagged = new Map()
  for (const item of findings) {
    if (!flagged.has(item.cell)) flagged.set(item.cell, [])
    flagged.get(item.cell).push(item)
  }
  for (const source of cells) {
    const { r, j, id, value } = source
    const cell = sheet.getCell(r + 4, j + 1)
    const subtotal =
      standard.totals[kind].includes(id) && !(standard.id === 'general' && kind === 'p' && id === 25)
    const color = r % 2 ? 'F3F7FC' : 'FFFFFF'
    if (subtotal)
      style(
        sheet.getCell(r + 4, kind === 'b' && j >= headers.length / 2 ? headers.length / 2 + 1 : 1),
        'E3EEFB',
        navy,
        true,
      )
    style(cell, color, navy, subtotal, 'right')
    if (source.perShare) {
      // Retain source precision for ratios. They are not amounts in cents.
      const text = String(source.raw)
        .normalize('NFKC')
        .replaceAll('−', '-')
        .replace(/^\((.*)\)$/, '-$1')
      if (/^[+-]?\d+(?:\.\d+)?$/.test(text) && text.replace(/\D/g, '').length <= 15) {
        cell.value = Number(text)
        cell.numFmt = '0.' + '0'.repeat(Math.max(2, text.split('.')[1]?.length || 0))
      }
    } else if (value != null) {
      cell.value = decimal(value)
      cell.numFmt = /^[（(]/.test(source.raw) ? '#,##0.00;(#,##0.00);0.00' : numberFormat
    } else if (!source.raw) cell.value = null
    const remarks = flagged.get(source)
    if (remarks) {
      cell.note = 'PDF 原表核对记录（修改后的结果见核对清单）\n' + remarks.map((x) => x.note).join('\n\n')
    }
  }
}

// A defined name lets Excel conditional formatting read a status on another sheet.
// Only the colour depends on the status. Amounts never depend on the checklist.
function highlight(sheet, address, status, level, priority) {
  const error = level === '计算不符'
  sheet.addConditionalFormatting({
    ref: address,
    rules: [
      {
        type: 'expression',
        priority,
        formulae: [status + '="' + level + '"'],
        style: {
          font: { bold: true, color: ink(error ? red : orange) },
          fill: { type: 'pattern', pattern: 'solid', bgColor: ink(error ? 'FEE4E2' : 'FFF0CD') },
        },
      },
    ],
  })
}

// Reuse the input restriction in the checklist because paste can bypass validation.
const valid = (x) =>
  `IF(ISNUMBER(${x}),AND(ABS(${x})<1E13,ROUND(${x},2)=${x}),OR(${x}="",${x}="-",${x}="—",${x}="–"))`

function checkLine(sheet, entry, pdf, count) {
  const { report, cell, other, reason, expected, calculate, operands, partial, cash } = entry
  const i = sheet.rowCount + 1
  const address = ref(report, cell)
  const initial = cell.value == null ? cell.raw || '' : decimal(cell.value)
  const current = {
    formula: `IFERROR(IF(${address}="","",${address}),"请查原格")`,
    result: initial,
  }
  let suggested = '',
    difference = '',
    result = '待复核',
    status = '"待复核"'
  if (entry.format) {
    status = 'IF(AND(ISNUMBER(G' + i + '),' + valid('G' + i) + '),"相符","待复核")'
  } else if (calculate) {
    const inputs = operands.map((c) => ref(other?.report || report, c))
    const guards = inputs.map(valid)
    guards.push('COUNT(' + inputs.join(',') + ')>0')
    if (other) guards.push('ISNUMBER(' + inputs[0] + ')')
    suggested = {
      formula: 'IFERROR(IF(AND(' + guards.join(',') + '),' + calculate + ',"请查明细"),"请查明细")',
      result: expected == null ? '请查明细' : decimal(expected),
    }
    const diff = cell.value != null && expected != null ? decimal(cell.value - expected) : ''
    difference = {
      formula: `IF(AND(ISNUMBER(G${i}),ISNUMBER(H${i})),ROUND(G${i}-H${i},2),"")`,
      result: diff,
    }
    const mismatch = cash ? '待复核' : '计算不符'
    if (!partial) {
      status = `IF(AND(ISNUMBER(I${i}),${valid('G' + i)}),IF(I${i}=0,"相符","${mismatch}"),"待复核")`
      if (diff !== '') result = diff === 0 ? '相符' : mismatch
    }
  }
  const line = sheet.addRow([
    { formula: status, result },
    report.sheetName + '!' + cell.address,
    pdf ? cell.page : null,
    cell.name || '未识别项目',
    cell.header,
    initial,
    current,
    suggested,
    difference,
    reason,
  ])
  line.height = Math.max(
    40,
    Math.ceil(reason.length / 22) * 17,
    Math.ceil((cell.name || '').length / 16) * 17,
  )
  line.eachCell((c, n) => {
    const amount = n >= 6 && n <= 9
    style(
      c,
      i % 2 ? 'F3F7FC' : 'FFFFFF',
      n === 6 ? '526782' : navy,
      n === 1,
      amount ? 'right' : n === 1 ? 'center' : 'left',
    )
    if (amount) c.numFmt = numberFormat
  })
  const name = 'EFcheck' + i
  sheet.workbook.definedNames.add("'核对清单'!$A$" + i, name)
  for (const target of other ? [entry, other] : [entry]) {
    const s = sheet.workbook.getWorksheet(target.report.sheetName)
    highlight(s, target.cell.address, name, '计算不符', i)
    highlight(s, target.cell.address, name, '待复核', count + i)
  }
  return result
}

export function writeChecks(wb, reports, pdfInfo) {
  wb.calcProperties.fullCalcOnLoad = true
  const entries = relations(reports)
  applyTotals(wb, entries, !!pdfInfo)
  for (const report of reports) {
    const sheet = wb.getWorksheet(report.sheetName)
    for (const c of report.cells) {
      if (!c.id) continue
      const input = sheet.getCell(c.address)
      if (!input.formula)
        input.dataValidation = {
          type: 'custom',
          allowBlank: true,
          formulae: [valid(c.address)],
          showErrorMessage: true,
          errorStyle: 'stop',
          errorTitle: '请核对金额',
          error: '请输入最多两位小数的金额，或保留空白。',
        }
    }
  }
  const sheet = sheetFor(
    wb,
    '核对清单',
    [15, 23, 10, 35, 20, 18, 18, 18, 18, 50],
    '财务报表核对清单',
    '请在报表中修改明细，浅蓝色金额格含公式。差额为现值减核对值，单位为元。红色表示计算不符，橙色表示需要复核。可按核对结果筛选。' +
      (pdfInfo
        ? '如报表右上角显示「保留原值」，可改选「按明细重算」。缺少项目时只试算，不自动改写。' + pdfInfo.note
        : ''),
    [
      '核对结果',
      '工作表与单元格',
      'PDF 页',
      '报表项目',
      '金额列',
      pdfInfo ? 'PDF 原值' : '导出原值',
      '现值',
      '核对值',
      '差额',
      '核对依据 / 提示',
    ],
  )
  if (!pdfInfo) sheet.getColumn(3).hidden = true
  const counts = { 计算不符: 0, 待复核: 0, 相符: 0 }
  entries.sort((a, b) => Number(!!b.other) - Number(!!a.other))
  for (const entry of entries) counts[checkLine(sheet, entry, !!pdfInfo, entries.length)]++
  if (!entries.length) {
    sheet.addRow(['待复核', '缺少可核对项目'])
    counts['待复核']++
  }
  const end = sheet.rowCount
  sheet.autoFilter = 'A3:J' + end
  highlight(sheet, 'A4:A' + end, '$A4', '计算不符', 1)
  highlight(sheet, 'A4:A' + end, '$A4', '待复核', 2)
  sheet.unMergeCells('A1')
  sheet.mergeCells('A1:D1')
  sheet.mergeCells('E1:J1')
  const summary = sheet.getCell('E1')
  summary.value = {
    formula: Object.keys(counts)
      .map((k) => '"' + k + ' "&COUNTIF(A4:A' + end + ',"' + k + '")&" 项"')
      .join('&"     ·     "&'),
    result: Object.entries(counts)
      .map(([k, v]) => k + ' ' + v + ' 项')
      .join('     ·     '),
  }
  style(summary, navy, 'FFFFFF', true, 'center', 12)
}

export function writeAudit(wb, { reports, pages, skipped, equityNotice = '' }) {
  let errors = 0,
    warnings = 0
  for (const report of reports) {
    writeReport(wb, report)
    for (const f of report.findings) {
      if (f.level === '计算不符') errors++
      else warnings++
    }
  }
  const note =
    (skipped.length ? '第 ' + skipped.join('、') + ' 页按封面或目录处理，详见 PDF 原文。' : '') + equityNotice
  writeChecks(wb, reports, { note })
  const raw = sheetFor(
    wb,
    'PDF 原文',
    [12, 12, 136],
    'PDF 文字提取记录',
    '转换时标记计算不符 ' +
      errors +
      ' 处、待复核 ' +
      warnings +
      ' 处。修改后的结果见核对清单。以下文字按页、行保留，排版请参照原件。',
    ['PDF 页', '行', '原文'],
  )
  pages.forEach((lines, i) =>
    lines.forEach(({ parts }, j) => {
      const text = parts.map((p) => p.t).join('  ')
      const row = raw.addRow([i + 1, j + 1, text])
      row.height = Math.max(22, Math.ceil(text.length / 60) * 18)
      row.eachCell((c) => style(c, j % 2 ? 'F3F7FC' : 'FFFFFF'))
    }),
  )
  return { errors, warnings }
}
