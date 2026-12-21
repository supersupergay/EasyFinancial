import JSZip from 'jszip'
import { auditPdf } from './audit.js'
import { writeAudit } from './auditWorkbook.js'
import { extractPdf } from './pdf.js'
import { equityNotice, pdfTables } from './tables.js'
import { check, money, cents, titles, small, entry, custom, validateEntry, totals } from './model.js'

export function download(data, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[\\/:*?"<>|]/g, '_')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export async function convertReport(file, columns) {
  check(file && /\.pdf$/i.test(file.name), '请选择一份财务报表 PDF')
  check(file.size < 10 * 1024 * 1024, '请选择小于 10 MB 的 PDF')
  const audit = auditPdf(await extractPdf(file), columns)
  const wb = new ExcelJS.Workbook()
  const counts = writeAudit(wb, audit)
  const data = await wb.xlsx.writeBuffer()
  const filename = file.name.slice(0, -4) + '_核对.xlsx'
  return {
    ...counts,
    data,
    filename,
    equityNotice: audit.equityNotice,
    forms: audit.reports.map((r) => r.sheetName),
    save: () => download(data, filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  }
}
export async function packageReports(results) {
  const zip = new JSZip()
  const used = new Set()
  for (const { filename, data } of results) {
    const stem = filename
      .slice(0, -5)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .normalize('NFC')
    let name = stem + '.xlsx',
      n = 2
    while (used.has(name.toLowerCase())) name = stem + ' (' + n++ + ').xlsx'
    used.add(name.toLowerCase())
    zip.file(name, data)
  }
  const archive = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
  return () => download(archive, '财务报表核对_' + results.length + '份.zip', 'application/zip')
}
async function save(wb, name) {
  download(
    await wb.xlsx.writeBuffer(),
    name + '.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
}
export async function exportForms(forms, company, filename) {
  const wb = new ExcelJS.Workbook()
  for (const { title, code, date, headers, rows, general, bold } of forms) {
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
      views: [{ showGridLines: false }],
    })
    const widths = general
      ? bs
        ? [27, 20, 20, 32, 20, 20]
        : [56, ...headers.slice(1).map(() => 21)]
      : bs
        ? [24, 6, 19, 19, 28, 6, 19, 19]
        : [50, 7, 21, 21]
    widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w))
    function text(row, start, end, v, align = 'center', size = 11, bold = false) {
      if (end > start) sheet.mergeCells(row, start, row, end)
      const cell = sheet.getCell(row, start)
      cell.value = v
      cell.alignment = { horizontal: align, vertical: 'middle', shrinkToFit: true }
      cell.font = { name: '宋体', size, bold }
    }
    const w = widths.length
    text(1, 1, w, title, 'center', 18, true)
    text(2, 1, w, code, 'right')
    const mid = general ? Math.ceil(w / 2) : bs ? 4 : 3
    text(3, 1, mid - 1, '编制单位：' + company, 'left')
    text(3, mid, bs ? mid + 1 : mid, date)
    text(3, bs ? mid + 2 : mid + 1, w, '单位：元', 'right')
    sheet.getRow(1).height = 34
    sheet.getRow(2).height = 19
    sheet.getRow(3).height = 23
    const line = { style: 'thin', color: { argb: 'FF333333' } }
    ;[headers, ...rows].forEach((r, i) => {
      const row = sheet.getRow(i + 4)
      row.height = general ? 29 : bs ? 25 : 21
      r.forEach((v, j) => {
        const c = row.getCell(j + 1)
        const numeric = (general || j % 4 >= 2) && typeof v === 'number'
        c.value = numeric ? Number(money(v, false)) : v
        if (numeric) c.numFmt = '#,##0.00;[Red]-#,##0.00;0.00'
        c.font = {
          name: '宋体',
          size: bs ? 10 : 11,
          bold:
            !i ||
            (general
              ? bold[i - 1][bs && j >= 3 ? 1 : 0]
              : totals[['b', 'p', 'c'][titles.indexOf(title)]].includes(r[j < 4 ? 1 : 5])),
        }
        c.border = { top: line, bottom: line, left: line, right: line }
        c.alignment = {
          vertical: 'middle',
          horizontal: !i || (!general && j % 4 === 1) ? 'center' : numeric ? 'right' : 'left',
          wrapText: !numeric,
          shrinkToFit: numeric,
        }
      })
    })
  }
  await save(wb, filename)
}

const fields = ['日期', '业务类别', '摘要', '金额', '借方科目', '贷方科目', '现金流量行次']
export async function exportRows(rows, filename, standard = small) {
  const {
    accounts,
    templates,
    keys,
    names: { c: C },
  } = standard
  const templateList = Object.keys(templates)
  const wb = new ExcelJS.Workbook()
  function table(name, header, widths, rows) {
    const s = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    widths.forEach((w, i) => (s.getColumn(i + 1).width = w))
    s.addRow(header)
    const first = s.getRow(1)
    first.height = 24
    first.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    first.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } }
    for (const row of rows) s.addRow(row)
    return s
  }
  const sheet = table(
    '账目流水',
    fields,
    [18, 20, 42, 18, 24, 24, 18],
    rows.map((e) => [
      e.date,
      e.type,
      e.desc,
      Number(money(e.amount, false)),
      accounts[e.d],
      accounts[e.k],
      e.cf || '',
    ]),
  )
  sheet.getColumn(4).numFmt = '0.00'
  table(
    '类别对照',
    ['业务类别', '借方科目', '贷方科目', '现金流量行次', '现金流量项目'],
    [18, 26, 26, 20, 65],
    templateList.map((t) => {
      const [d, k, c] = templates[t]
      return [t, accounts[d], accounts[k], c || '', C[c]]
    }),
  )
  table(
    '自定义分录',
    ['可用科目', '现金流量行次', '现金流量项目'],
    [48, 17, 70],
    Object.values(accounts).map((a, i) => {
      const n = keys('c').filter((x) => x !== standard.begin)[i]
      return [a, n || '', C[n] || '']
    }),
  )
  await save(wb, filename)
}
function parseCSV(s) {
  const rows = []
  let row = [],
    value = '',
    quoted = false
  s = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n'
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '"') {
      if (quoted && s[i + 1] === '"') {
        value += '"'
        i++
      } else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(value.trim())
      value = ''
      if (c === '\n') {
        rows.push(row)
        row = []
      }
    } else value += c
  }
  check(!quoted, 'CSV 引号未闭合')
  return rows
}
function value(cell) {
  let v = cell.value
  if (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v)) {
    check(v.result != null, '公式缺少结果，请在 Excel 重算并保存，或粘贴为数值')
    v = v.result
  }
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (v?.richText) return v.richText.map((x) => x.text).join('')
  check(v == null || ['number', 'string'].includes(typeof v), '存在无法读取的单元格，请粘贴为数值')
  return typeof v === 'string' ? v.trim() : (v ?? '')
}
async function read(file, options) {
  check(file && file.size < 10 * 1024 * 1024, '请选择小于 10 MB 的文件')
  if (/\.pdf$/i.test(file.name)) {
    try {
      return pdfTables(await extractPdf(file), options)
    } catch (err) {
      err.message = file.name + ' · ' + err.message
      throw err
    }
  }
  if (/\.csv$/i.test(file.name)) return [parseCSV(await file.text())]
  check(/\.xlsx$/i.test(file.name), '请选择 .xlsx 文件')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  return wb.worksheets
    .filter(
      (s) =>
        !(
          options?.type === 'forms' &&
          ((s.name === '核对清单' && s.getCell('A1').value === '财务报表核对清单') ||
            (s.name === 'PDF 原文' && s.getCell('A1').value === 'PDF 文字提取记录'))
        ),
    )
    .map((s) => {
      check(s.rowCount < 50001, '单张工作表超过 50000 行')
      const rows = []
      s.eachRow((r) => rows.push(Array.from({ length: 8 }, (_, j) => value(r.getCell(j + 1)))))
      return rows
    })
}

function amount(v) {
  if (typeof v === 'number') {
    const formatted = v.toFixed(2)
    check(Math.abs(Number(formatted) - v) < 1e-7, '金额最多两位小数')
    return cents(formatted)
  }
  return cents(v)
}
export async function importRows(file, start, standard = small) {
  const { accounts } = standard
  const byName = Object.fromEntries(Object.entries(accounts).map(([k, v]) => [v, k]))
  const [rows] = await read(file, { type: 'ledger' })
  check(
    rows?.length && fields.slice(0, 4).every((v, j) => rows[0][j] === v),
    '首行应为 日期、业务类别、摘要、金额，请使用流水模板',
  )
  return rows
    .slice(1)
    .filter((r) => r.some((x) => x !== ''))
    .map(([date, type, desc, v, d, k, c], i) => {
      try {
        const e = entry(type, String(date), String(desc ?? ''), amount(v), standard)
        if (type === custom) Object.assign(e, { d: byName[d], k: byName[k], cf: Number(c || 0) })
        else
          check(
            (!d || accounts[e.d] === d) && (!k || accounts[e.k] === k) && (!c || Number(c) === e.cf),
            '类别和分录不一致，请清空多余的科目和行次',
          )
        validateEntry(e, start, standard)
        return e
      } catch (err) {
        throw Error('第 ' + (i + 2) + ' 行 · ' + err.message)
      }
    })
}
export async function readForms(file, columns) {
  check(file && !Array.isArray(file) && /\.(xlsx|pdf)$/i.test(file.name), '每次请选择一份 Excel 或 PDF 报表')
  const skipped = [],
    equityPages = []
  const sheets = await read(file, { type: 'forms', skipped, equityPages, columns })
  const warnings = skipped.length
    ? [file.name + ' 第 ' + skipped.join('、') + ' 页按封面或目录跳过，请核对。']
    : []
  if (equityPages.length) warnings.push(equityNotice(equityPages))
  return { sheets, warnings }
}
