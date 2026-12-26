import { inspectForms } from './audit.js'
import { writeChecks } from './auditWorkbook.js'
import { money, titles, totals } from './model.js'

// Preserve the Shenzhen template's row and column positions. The extra
// cumulative columns in the application's interim reports remain separate.
export function filingForm(form) {
  if (!form.general) return form
  const { rows, headers, ids, title } = form
  if (title === '资产负债表') {
    const numbered = (row, numbers) => [
      row[0],
      numbers[0],
      row[1],
      row[2],
      row[3],
      numbers[1],
      row[4],
      row[5],
    ]
    return {
      ...form,
      headers: numbered(headers, ['行次', '行次']),
      rows: rows.map((row, i) =>
        numbered(
          row,
          ids[i].map((id) => (typeof id === 'number' ? id : '')),
        ),
      ),
    }
  }
  if (title === '利润表') {
    const eps = ['七、每股收益：', '（一）基本每股收益', '（二）稀释每股收益']
    return { ...form, rows: rows.concat(eps.map((label) => [label, ...headers.slice(1).map(() => '')])) }
  }
  return form
}

function heading(sheet, form, company, linked) {
  const { title, code, date, general, headers, startDate, endDate } = form
  const bs = title === '资产负债表'
  function text(row, start, end, v, align = 'center', size = 11, bold = false) {
    if (end > start) sheet.mergeCells(row, start, row, end)
    const cell = sheet.getCell(row, start)
    cell.value = v === '' ? null : v
    cell.alignment = { horizontal: align, vertical: 'middle', shrinkToFit: true }
    cell.font = { name: '宋体', size, bold }
    sheet.getRow(row).height = row === 1 ? 34 : row === 2 ? 19 : 23
    return cell
  }
  if (!general) {
    const w = headers.length,
      mid = bs ? 4 : 3
    text(1, 1, w, title, 'center', 18, true)
    text(2, 1, w, code, 'right')
    text(3, 1, mid - 1, '编制单位：' + company, 'left')
    text(3, mid, bs ? mid + 1 : mid, date)
    text(3, bs ? mid + 2 : mid + 1, w, '单位：元', 'right')
    return
  }
  const w = Math.max(5, headers.length + 1)
  const suffix =
    title === '现金流量表'
      ? '（适用执行企业会计准则的一般企业）'
      : '（适用已执行新金融准则、新收入准则和新租赁准则的一般企业）'
  text(1, 2, w, title + suffix, 'center', 14, true)
  text(2, w, w, code.replaceAll(' ', '') + '   单位：元', 'right')
  const fields = [
    ['纳税人识别号', 'D3', form.taxId || ''],
    ['纳税人名称', 'H3', company],
    ['所属期起', 'D4', new Date(startDate + 'T00:00:00Z')],
    ['所属期止', 'H4', new Date(endDate + 'T00:00:00Z')],
  ]
  fields.forEach(([label, source, value], i) => {
    const r = i < 2 ? 3 : 4,
      c = bs ? 2 + 4 * (i % 2) : 2 + 2 * (i % 2),
      span = bs ? 2 : 1
    text(r, c, c + span - 1, label, 'left')
    const ref = "'资产负债表'!" + source
    const data = linked ? { formula: 'IF(' + ref + '="","",' + ref + ')', result: value } : value
    const cell = text(r, c + span, i % 2 ? w : c + span * 2 - 1, data, 'center')
    cell.numFmt = i < 2 ? '@' : 'yyyy/m/d'
    if (!linked) cell.font = { ...cell.font, color: { argb: 'FF185AA0' } }
  })
}

export function writeForms(wb, input, company) {
  const forms = input.map(filingForm)
  const hasBalance = forms.some((f) => f.title === '资产负债表')
  for (const form of forms) {
    const { title, headers, rows, general, bold } = form
    const bs = title === '资产负债表'
    const sheet = wb.addWorksheet(title, {
      pageSetup: {
        paperSize: 9,
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
        horizontalCentered: true,
        margins: { top: 0.4, bottom: 0.4, left: 0.3, right: 0.3, header: 0.1, footer: 0.1 },
      },
      views: [{ showGridLines: false, state: 'frozen', ySplit: general ? 5 : 4 }],
    })
    const annualFlow = general && !bs && headers.length === 3
    const widths = general
      ? bs
        ? [2, 29, 6, 20, 20, 35, 6, 20, 20]
        : annualFlow
          ? [2, 56, 24, 17, 20]
          : [2, 56, 21, 21, 21, 21]
      : bs
        ? [24, 6, 19, 19, 28, 6, 19, 19]
        : [50, 7, 21, 21]
    widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w))
    heading(sheet, form, company, hasBalance && !bs)
    const line = { style: 'thin', color: { argb: 'FF333333' } }
    ;[headers, ...rows].forEach((r, i) => {
      const row = sheet.getRow(i + (general ? 5 : 4))
      if (annualFlow) sheet.mergeCells(row.number, 4, row.number, 5)
      row.height = general ? 29 : bs ? 25 : 21
      r.forEach((v, j) => {
        const c = row.getCell(j + (general ? 2 : 1))
        const amount = /余额|金额/.test(headers[j]) && i > 0
        c.value = amount && typeof v === 'number' ? Number(money(v, false)) : v === '' ? null : v
        if (general && typeof v === 'string' && v && i > 0) {
          c.value = v
            .replace(/^(\d+)．/, '$1.')
            .replace(/^(其中：|以摊余成本)/, '  $1')
            .replace(/^(永续债|利息收入)$/, '        $1')
        }
        if (amount && !(general && title === '利润表' && i > form.ids.length))
          c.numFmt = '#,##0.00;[Red]-#,##0.00;0.00'
        c.font = {
          name: '宋体',
          size: bs ? 10 : 11,
          bold:
            !i ||
            (general
              ? !!bold[i - 1]?.[bs && j >= 4 ? 1 : 0]
              : totals[['b', 'p', 'c'][titles.indexOf(title)]].includes(r[j < 4 ? 1 : 5])),
        }
        c.border = { top: line, bottom: line, left: line, right: line }
        c.alignment = {
          vertical: 'middle',
          horizontal: !i || headers[j] === '行次' ? 'center' : amount ? 'right' : 'left',
          wrapText: !amount,
          shrinkToFit: amount,
        }
      })
    })
  }
  writeChecks(wb, inspectForms(forms))
}
