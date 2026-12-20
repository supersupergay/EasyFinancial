import {
  check,
  money,
  cents,
  titles,
  keys,
  names,
  full,
  entry,
  custom,
  validateEntry,
  templates,
  templateList,
  accounts,
  C,
  shift,
  totals,
} from './model.js'

export function download(data, name, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[\\/:*?"<>|]/g, '_')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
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
  for (const { title, code, date, headers, rows } of forms) {
    const bs = headers.length === 8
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
    const widths = bs ? [24, 6, 19, 19, 28, 6, 19, 19] : [50, 7, 21, 21]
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
    text(3, 1, bs ? 3 : 2, '编制单位：' + company, 'left')
    text(3, bs ? 4 : 3, bs ? 5 : 3, date)
    text(3, bs ? 6 : 4, w, '单位：元', 'right')
    sheet.getRow(1).height = 34
    sheet.getRow(2).height = 19
    sheet.getRow(3).height = 23
    const line = { style: 'thin', color: { argb: 'FF333333' } }
    ;[headers, ...rows].forEach((r, i) => {
      const row = sheet.getRow(i + 4)
      row.height = bs ? 25 : 21
      r.forEach((v, j) => {
        const c = row.getCell(j + 1)
        const numeric = j % 4 >= 2 && typeof v === 'number'
        c.value = numeric ? Number(money(v, false)) : v
        if (numeric) c.numFmt = '#,##0.00;[Red]-#,##0.00;0.00'
        c.font = {
          name: '宋体',
          size: bs ? 10 : 11,
          bold: !i || totals[['b', 'p', 'c'][titles.indexOf(title)]].includes(r[j < 4 ? 1 : 5]),
        }
        c.border = { top: line, bottom: line, left: line, right: line }
        c.alignment = {
          vertical: 'middle',
          horizontal: !i || j % 4 === 1 ? 'center' : numeric ? 'right' : 'left',
          wrapText: j % 4 === 0,
          shrinkToFit: numeric,
        }
      })
    })
  }
  await save(wb, filename)
}

const fields = ['日期', '业务类别', '摘要', '金额', '借方科目', '贷方科目', '现金流量行次']
export async function exportRows(rows, filename) {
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
      const n = keys('c').filter((x) => x !== 21)[i]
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
async function read(file) {
  check(file && file.size < 10 * 1024 * 1024, '请选择小于 10 MB 的文件')
  if (/\.csv$/i.test(file.name)) return [parseCSV(await file.text())]
  check(/\.xlsx$/i.test(file.name), '请选择 .xlsx 文件')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  return wb.worksheets.map((s) => {
    check(s.rowCount < 50001, '单张工作表超过 50000 行')
    const rows = []
    s.eachRow((r) => rows.push(Array.from({ length: 8 }, (_, j) => value(r.getCell(j + 1)))))
    return rows
  })
}
const byName = Object.fromEntries(Object.entries(accounts).map(([k, v]) => [v, k]))
function amount(v) {
  if (typeof v === 'number') {
    const formatted = v.toFixed(2)
    check(Math.abs(Number(formatted) - v) < 1e-7, '金额最多两位小数')
    return cents(formatted)
  }
  return cents(v)
}
export async function importRows(file, start) {
  const [rows] = await read(file)
  check(
    rows?.length && fields.slice(0, 4).every((v, j) => rows[0][j] === v),
    '首行应为 日期、业务类别、摘要、金额，请使用流水模板',
  )
  return rows
    .slice(1)
    .filter((r) => r.some((x) => x !== ''))
    .map(([date, type, desc, v, d, k, c], i) => {
      try {
        const e = entry(type, String(date), String(desc ?? ''), amount(v))
        if (type === custom) Object.assign(e, { d: byName[d], k: byName[k], cf: Number(c || 0) })
        else
          check(
            (!d || accounts[e.d] === d) && (!k || accounts[e.k] === k) && (!c || Number(c) === e.cf),
            '类别和分录不一致，请清空多余的科目和行次',
          )
        validateEntry(e, start)
        return e
      } catch (err) {
        throw Error('第 ' + (i + 2) + ' 行 · ' + err.message)
      }
    })
}
const normalize = (v) =>
  String(v)
    .replace(/[\s：:、，,（）()“”"\-]/g, '')
    .replace('营业税金及附加', '税金及附加')
export async function importForms(file, start, open, previousYear = false) {
  const sheets = await read(file)
  const jan = start.endsWith('-01')
  const result = structuredClone(open)
  const found = new Set(),
    companies = new Set()
  const target = previousYear ? Number(start.slice(0, 4)) - 1 + '-12' : shift(start, -1)
  for (const sheet of sheets) {
    const intro = sheet.slice(0, 5).flat().join(' ').replaceAll('　', '')
    const index = titles.findIndex((t) => normalize(intro).includes(t))
    if (index < 0 || (previousYear && index === 0)) continue
    const type = ['b', 'p', 'c'][index]
    const stamp = intro.match(/(\d{4})\s*年(?:\s*(\d{1,2})\s*月)?/)
    check(
      !stamp || stamp[1] + '-' + (stamp[2] || '12').padStart(2, '0') === target,
      '请提供 ' + target + ' 的报表',
    )
    const company = sheet
      .slice(0, 4)
      .flat()
      .find((v) => /^编制单位\s*[:：]/.test(v))
    if (company)
      companies.add(
        String(company)
          .replace(/^编制单位\s*[:：]/, '')
          .trim(),
      )
    const h = sheet.findIndex((r) => normalize(r[1]) === '行次')
    check(
      h >= 0 &&
        normalize(sheet[h][2]) === (index ? '本年累计金额' : '期末余额') &&
        (index || normalize(sheet[h][3]) === '年初余额'),
      titles[index] + ' 的表头或列序不匹配，请参考本工具导出的表式',
    )
    const columns = index
      ? [[previousYear || jan ? 'l' + type : type, 2]]
      : jan
        ? [['b', 2]]
        : [
            ['b', 2],
            ['y', 3],
          ]
    for (const [key, col] of columns) {
      check(!found.has(key), '存在重复的报表')
      const all = {}
      for (const r of sheet.slice(h + 1)) {
        for (const j of index ? [0] : [0, 4]) {
          const n = Number(r[j + 1])
          if (!n) continue
          check(
            names[key][n] && normalize(r[j]) === normalize(names[key][n]) && !(n in all),
            titles[index] + ' 第 ' + n + ' 行的项目或行次不匹配',
          )
          all[n] = amount(r[j + col])
        }
      }
      check(Object.keys(all).length === names[key].length - 1, titles[index] + ' 行次不完整')
      const recomputed = full(type, all)
      for (const i of totals[type])
        check(recomputed[i] === all[i], titles[index] + ' 第 ' + i + ' 行合计与明细不符')
      result[key] = Object.fromEntries(keys(key).map((i) => [i, all[i]]))
      found.add(key)
    }
  }
  check(found.size, '未找到匹配的报表，请使用会小企主表格式')
  check(companies.size <= 1, '报表的编制单位不一致')
  return { open: result, found: [...found], company: [...companies][0], target }
}
