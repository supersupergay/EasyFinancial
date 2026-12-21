import { money } from './amounts.js'

const red = 'B42318',
  orange = '98520D',
  navy = '19375A',
  blue = '275688'
const ink = (hex) => ({ argb: 'FF' + hex })
const fill = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: ink(hex) })
const numberFormat = '#,##0.00;-#,##0.00;0.00'
const decimal = (n) => Number(money(n, false))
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
function mark(cell, level) {
  const error = level === '计算不符'
  cell.fill = fill(error ? 'FEE4E2' : 'FFF0CD')
  cell.font = { ...cell.font, bold: true, color: ink(error ? red : orange) }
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
    const subtotal = standard.totals[kind].includes(id)
    const color = r % 2 ? 'F3F7FC' : 'FFFFFF'
    if (subtotal)
      style(
        sheet.getCell(r + 4, kind === 'b' && j >= headers.length / 2 ? headers.length / 2 + 1 : 1),
        'E3EEFB',
        navy,
        true,
      )
    style(cell, subtotal ? 'E3EEFB' : color, navy, subtotal, 'right')
    if (value != null) {
      cell.value = decimal(value)
      cell.numFmt = /^[（(]/.test(source.raw) ? '#,##0.00;(#,##0.00);0.00' : numberFormat
    } else if (!source.raw) cell.value = null
    const remarks = flagged.get(source)
    if (remarks) {
      mark(cell, remarks.some((x) => x.level === '计算不符') ? '计算不符' : '待复核')
      cell.note = remarks.map((x) => x.note).join('\n\n')
    }
  }
}

export function writeAudit(wb, { reports, pages, skipped, equityNotice = '' }) {
  let errors = 0,
    warnings = 0
  for (const report of reports) writeReport(wb, report)
  const sheet = sheetFor(
    wb,
    '核对清单',
    [14, 24, 9, 34, 20, 19, 19, 19, 53],
    '财务报表核对清单',
    '红色代表计算不符，橙色代表待复核。差额为原值减核对值，单位为元。仅按 PDF 内可识别项目核对，空白和横线按零试算。原值未改动。一个错数可能涉及多条核对关系，结果不会随编辑更新。' +
      (skipped.length ? '第 ' + skipped.join('、') + ' 页按封面或目录处理，详见 PDF 原文。' : '') +
      equityNotice,
    [
      '核对结果',
      '工作表与单元格',
      'PDF 页',
      '报表项目',
      '金额列',
      '原值',
      '核对值',
      '差额',
      '核对依据 / 提示',
    ],
  )
  for (const report of reports) {
    for (const { cell, level, reason, expected, diff } of report.findings) {
      if (level === '计算不符') errors++
      else warnings++
      const line = sheet.addRow([
        level,
        report.sheetName + '!' + cell.address,
        cell.page,
        cell.name || '未识别项目',
        cell.header,
        cell.value == null ? cell.raw || '空白' : decimal(cell.value),
        expected == null ? '' : decimal(expected),
        diff == null ? '' : decimal(diff),
        reason,
      ])
      line.height = Math.max(52, Math.ceil(reason.length / 23) * 17)
      line.eachCell((c, n) => {
        const moneyColumn = n >= 6 && n <= 8
        style(c, line.number % 2 ? 'F3F7FC' : 'FFFFFF', navy, false, moneyColumn ? 'right' : 'left')
        if (moneyColumn && typeof c.value === 'number') c.numFmt = numberFormat
      })
      mark(line.getCell(1), level)
    }
  }
  sheet.autoFilter = 'A3:I' + sheet.rowCount
  const line = sheet.rowCount + 2
  const summary = sheet.getCell(line, 1)
  sheet.mergeCells(line, 1, line, 9)
  summary.value =
    '共 ' +
    reports.length +
    ' 张报表　·　计算不符 ' +
    errors +
    ' 处　·　待复核 ' +
    warnings +
    ' 处。未标记的金额仍需对照原件，无法核实实际业务或未提供的历史数据。'
  style(summary, 'EAF3FD', blue, true)
  sheet.getRow(line).height = 32
  const raw = sheetFor(
    wb,
    'PDF 原文',
    [12, 12, 136],
    'PDF 文字提取记录',
    '按页、行保留可提取的原文。文字块之间用空格分隔，排版请参照源文件。',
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
