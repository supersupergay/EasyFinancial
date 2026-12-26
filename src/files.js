import JSZip from 'jszip'
import { auditPdf } from './audit.js'
import { writeAudit } from './auditWorkbook.js'
import { writeForms } from './formsWorkbook.js'
import { extractPdf } from './pdf.js'
import { equityNotice, pdfTables } from './tables.js'
import { check, money, cents, small, entry, custom, validateEntry } from './model.js'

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
  writeForms(wb, forms, company)
  await save(wb, filename)
}

const fields = [
  '日期',
  '业务类别',
  '摘要',
  '金额',
  '借方科目',
  '贷方科目',
  '现金流量行次',
  '银行流水号',
  '分录组',
]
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
    [18, 20, 42, 18, 24, 24, 18, 24, 40],
    rows.map((e) => [
      e.date,
      e.type,
      e.desc,
      Number(money(e.amount, false)),
      accounts[e.d],
      accounts[e.k],
      e.cf || '',
      e.serial || '',
      e.group || '',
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
    // ExcelJS omits falsy cached values (including zero) from cell.value.
    // ExcelJS reads an empty cached string as undefined. Only the blank
    // branch of our own PDF selector denotes an intentional empty field.
    if (
      cell.result == null &&
      /^IF\(\$[A-Z]+\$1="按明细重算",ROUND\(SUM\([A-Z0-9,]+\)(?:-SUM\([A-Z0-9,]+\))?,2\),""\)$/.test(
        v.formula,
      )
    )
      return ''
    check(cell.result != null, '公式缺少结果，请在 Excel 重算并保存，或粘贴为数值')
    v = cell.result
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
      // Shenzhen's header spans B:I on the balance sheet and B:E on
      // the flow forms. Ignore the margin, duplicate merged cells and tax ID.
      if (
        options?.type === 'forms' &&
        s.getCell('B4').value === '所属期起' &&
        ['资产', '项目'].includes(s.getCell('B5').value)
      ) {
        const bs = s.getCell('B5').value === '资产'
        const get = (address) => value(s.getCell(address))
        const from = get(bs ? 'D4' : 'C4'),
          to = get(bs ? 'H4' : 'E4')
        const rows = [
          [
            get('B1'),
            get(bs ? 'I2' : s.columnCount > 5 ? 'F2' : 'E2'),
            '纳税人识别号：' +
              (s.getCell(bs ? 'D3' : 'C3').formula
                ? s.getCell(bs ? 'D3' : 'C3').result || ''
                : get(bs ? 'D3' : 'C3')),
            '编制单位：' + get(bs ? 'H3' : 'E3'),
            '税款所属期起止：' + from + '至' + to,
          ],
        ]
        s.eachRow((r, i) => {
          if (i >= 5)
            rows.push(
              Array.from({ length: 8 }, (_, j) => {
                const c = r.getCell(j + 2)
                return c.master === c ? value(c) : ''
              }),
            )
        })
        return rows
      }
      const rows = []
      s.eachRow((r) =>
        rows.push(
          Array.from({ length: options?.type === 'ledger' ? 9 : 8 }, (_, j) => value(r.getCell(j + 1))),
        ),
      )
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
  const groups = new Map()
  return rows
    .slice(1)
    .filter((r) => r.some((x) => x !== ''))
    .map(([date, type, desc, v, d, k, c, serial, group], i) => {
      try {
        const e = entry(type, String(date), String(desc ?? ''), amount(v), standard)
        if (type === custom) Object.assign(e, { d: byName[d], k: byName[k], cf: Number(c || 0) })
        else
          check(
            (!d || accounts[e.d] === d) && (!k || accounts[e.k] === k) && (!c || Number(c) === e.cf),
            '类别和分录不一致，请清空多余的科目和行次',
          )
        if (serial && /^(银行流水号|流水号|单号)$/.test(rows[0][7])) e.serial = String(serial)
        if (group && rows[0][8] === '分录组') {
          if (!groups.has(group)) groups.set(group, crypto.randomUUID())
          e.group = groups.get(group)
        }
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
