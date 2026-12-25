import { seq, sum } from './amounts.js'
import { small, titles, money, check } from './model.js'
import { general } from './general.js'
import {
  amount,
  clean,
  companyOf,
  equityNotice,
  label,
  pdfTables,
  periodInfo,
  perShare,
  titleOf,
} from './tables.js'

// Signed item numbers. Check each printed subtotal against its immediate inputs,
// so a typo in one subtotal does not rewrite every downstream balance.
const minus = (a, b) => seq(a, b).map((i) => -i)
export const rules = {
  general: {
    b: {
      14: seq(1, 13),
      33: seq(15, 32),
      34: [14, 33],
      48: seq(35, 47),
      59: [49, 50, ...seq(53, 58)],
      60: [48, 59],
      71: [61, 62, 65, -66, ...seq(67, 70)],
      72: [60, 71],
    },
    p: {
      19: [1, ...minus(2, 7), 10, 11, ...seq(14, 18)],
      22: [19, 20, -21],
      24: [22, -23],
      25: [24, -26],
      27: [28, 33],
      28: seq(29, 32),
      33: seq(34, 39),
      40: [24, 27],
    },
    c: {
      4: seq(1, 3),
      9: seq(5, 8),
      10: [4, -9],
      16: seq(11, 15),
      21: seq(17, 20),
      22: [16, -21],
      26: seq(23, 25),
      30: seq(27, 29),
      31: [26, -30],
      33: [10, 22, 31, 32],
      35: [33, 34],
    },
  },
  small: {
    b: {
      15: [...seq(1, 9), 14],
      20: [18, -19],
      29: [16, 17, ...seq(20, 28)],
      30: [15, 29],
      41: seq(31, 40),
      46: seq(42, 45),
      47: [41, 46],
      52: seq(48, 51),
      53: [47, 52],
    },
    p: { 21: [1, -2, -3, -11, -14, -18, 20], 30: [21, 22, -24], 32: [30, -31] },
    c: {
      7: [1, 2, ...minus(3, 6)],
      13: [8, 9, 10, -11, -12],
      19: [14, 15, ...minus(16, 18)],
      20: [7, 13, 19],
      22: [20, 21],
    },
  },
}
function identify(meta, rows, kind) {
  const text = meta.join('')
  if (/会小企|小企业会计准则/.test(text)) return small
  if (/会企0?\d|一般企业/.test(text)) return general
  const score = (s) => {
    const names = new Set(s.names[kind].slice(1).map(label))
    return rows.filter((row) => names.has(label(row[0]))).length
  }
  return score(small) > score(general) ? small : general
}

function addFinding(report, cell, level, reason, expected) {
  const diff = cell.value != null && expected != null ? cell.value - expected : null
  const note = [level + ' · ' + reason]
  if (expected != null) note.push('核对值 ' + money(expected) + ' 元')
  if (diff != null) note.push('原值减核对值 ' + money(diff) + ' 元')
  report.findings.push({ cell, level, reason, expected, diff, note: note.join('\n') })
}

function verify(report, column) {
  const { standard: s, kind } = report
  const { items } = column
  if (!column.populated) return
  for (const [key, terms] of Object.entries(rules[s.id][kind])) {
    const target = items[key]
    if (!target || target.invalid) continue
    const operands = terms.map((i) => items[Math.abs(i)])
    if (!operands.some((c) => c?.value != null)) {
      if (target.value) addFinding(report, target, '待复核', '缺少可核对的明细，请对照 PDF')
      continue
    }
    if (operands.some((c) => c?.invalid)) {
      addFinding(report, target, '待复核', '相关项目有无法识别的金额，未计算')
      continue
    }
    let expected
    try {
      expected = sum(...terms.map((id, i) => Math.sign(id) * (operands[i]?.value ?? 0)))
    } catch {
      addFinding(report, target, '待复核', '明细合计超出精确计算范围')
      continue
    }
    report.checks++
    if ((target.value ?? 0) === expected) continue
    const expression = terms
      .map((id, i) => (operands[i] ? (id < 0 ? ' − ' : i ? ' + ' : '') + operands[i].address : ''))
      .join('')
      .replace(/^ \+ /, '')
    const partial = operands.some((c) => !c)
    const tip = partial ? '部分项目未识别，仅按已识别行试算。' : target.value == null ? '合计未填。' : ''
    addFinding(
      report,
      target,
      partial || target.value == null ? '待复核' : '计算不符',
      tip + '按原表计算 ' + expression,
      expected,
    )
  }
  if (kind === 'b') {
    const a = items[s.assets],
      b = items[s.total]
    if (a?.value != null && b?.value != null && a.value !== b.value) {
      for (const [cell, other] of [
        [a, b],
        [b, a],
      ])
        addFinding(
          report,
          cell,
          '计算不符',
          '资产总计与负债和权益总计不平，另一侧为 ' + other.address,
          other.value,
        )
    }
  }
}

function colName(n) {
  let s = ''
  for (let i = n; i >= 0; i = Math.floor(i / 26) - 1) s = String.fromCharCode(65 + (i % 26)) + s
  return s
}

function inspect([meta, headers, ...rows], pages, sheetName, firstRow = 4, offset = 0) {
  const kind = ['b', 'p', 'c'][titleOf(meta.join(''))]
  const standard = identify(meta, rows, kind)
  const report = {
    meta,
    headers,
    rows,
    pages,
    sheetName,
    kind,
    standard,
    period: periodInfo(meta.join(' ')),
    company: companyOf(meta),
    findings: [],
    columns: [],
    cells: [],
    checks: 0,
  }
  const width = kind === 'b' ? headers.length / 2 : headers.length
  for (let i = 1; i < width; i++) {
    if (/金额|余额/.test(headers[i]))
      report.columns.push({ index: i, title: headers[i], items: {}, populated: false })
  }
  const names = new Map()
  standard.names[kind].forEach((text, i) => {
    if (i) names.set(label(text), [...(names.get(label(text)) || []), i])
  })
  const used = new Set()
  for (const [r, row] of rows.entries()) {
    for (let off = 0; off < headers.length; off += width) {
      const name = row[off] || ''
      const ids = names.get(label(name))
      const id = ids?.find((n) => !used.has(n))
      if (id) used.add(id)
      for (const column of report.columns) {
        const j = off + column.index
        const raw = row[j] ?? ''
        const cell = {
          r,
          j,
          id,
          name,
          raw,
          header: column.title,
          page: pages[r],
          address: colName(j + offset) + (r + firstRow),
        }
        if (standard === general && kind === 'p' && perShare(name)) {
          cell.perShare = true
          report.cells.push(cell)
          continue
        }
        report.cells.push(cell)
        if (id) column.items[id] = cell
        if (!raw) continue
        column.populated = true
        if (!/^[—–-]$/.test(clean(raw))) {
          try {
            cell.value = amount(raw)
          } catch {
            cell.invalid = true
            addFinding(report, cell, '待复核', '金额格式或精度异常，已保留原文')
          }
        }
        if (!id)
          addFinding(
            report,
            cell,
            '待复核',
            ids ? '项目重复，未重复计入合计' : '未匹配到报表项目，未计入合计',
          )
        else if (
          /^(?:行次|栏次)$/.test(headers[off + 1]) &&
          standard === small &&
          row[off + 1] &&
          Number(row[off + 1]) !== id
        )
          addFinding(report, cell, '待复核', '原表行次与项目名称不一致')
      }
    }
  }
  for (const column of report.columns) verify(report, column)
  if (!report.checks) {
    const cell = report.cells.find((c) => c.id && c.raw) || report.cells[0]
    if (cell) addFinding(report, cell, '待复核', '本表没有足够的已识别合计和明细，无法核对表内计算')
  }
  return report
}

export function* cashPairs(reports) {
  for (const cash of reports.filter((r) => r.kind === 'c')) {
    const { period, company, standard: s } = cash
    if (!period.end) continue
    const matches = reports.filter(
      (r) =>
        r.kind === 'b' &&
        r.standard === s &&
        r.period.end === period.end &&
        (!company || !r.company || r.company === company),
    )
    if (matches.length !== 1) continue
    const bs = matches[0]
    for (const col of cash.columns.filter((c) => c.title.startsWith('本') && c.populated)) {
      for (const start of [false, true]) {
        // A single quarter's opening is not generally the previous year-end.
        const fromJanuary =
          /^本年/.test(col.title) ||
          (/^本期/.test(col.title) && period.ytd) ||
          (/^本季/.test(col.title) && period.end.endsWith('-03')) ||
          (/^本月/.test(col.title) && period.end.endsWith('-01'))
        if (start && !fromJanuary) continue
        const balance = bs.columns.find((c) =>
          start ? /年.*余额/.test(c.title) : c.title === '期末余额',
        )?.items
        const a = balance?.[1],
          b = col.items[start ? s.begin : s.end]
        if (a?.value == null || b?.value == null) continue
        yield { cash, bs, balance, a, b, start }
      }
    }
  }
}

function reconcileCash(reports) {
  for (const { cash, bs, balance, a, b } of cashPairs(reports)) {
    const comparable = cash.standard.cash({
      1: a.value,
      73: balance[73]?.value ?? 0,
      74: balance[74]?.value ?? 0,
    })
    if (comparable === b.value) continue
    const tip = '现金口径差异，请核对受限资金和现金等价物。对照 '
    addFinding(cash, b, '待复核', tip + bs.sheetName + '!' + a.address, comparable)
    addFinding(bs, a, '待复核', tip + cash.sheetName + '!' + b.address, b.value)
  }
}

// Native statements have a separate form-code row. Row numbers and money are
// different units here, unlike PDF text where both have already been printed.
export function inspectForms(forms) {
  return forms.map(({ title, code, date, headers, rows, adjustments, general }) => {
    const printed = rows.map((row) =>
      row.map((value, j) =>
        typeof value === 'number' ? (headers[j] === '行次' ? String(value) : money(value, false)) : value,
      ),
    )
    return {
      ...inspect([[title, code, date], headers, ...printed], [], title, general ? 6 : 5, general ? 1 : 0),
      adjustments,
    }
  })
}

export function auditPdf(pages, columns) {
  const layout = [],
    skipped = [],
    equityPages = []
  const sheets = pdfTables(pages, { type: 'forms', layout, skipped, equityPages, columns })
  const seen = new Map()
  const reports = sheets.map((sheet, i) => {
    const title = titles[titleOf(sheet[0].join(''))]
    const n = (seen.get(title) || 0) + 1
    seen.set(title, n)
    check(!/万元|千元|百万元|亿元|美元|港元/.test(sheet[0].join('')), '仅支持以人民币元为单位的报表')
    check(sheet.length > 2, '未识别到' + title + '的明细')
    return inspect(sheet, layout[i], title + (n === 1 ? '' : ' ' + n))
  })
  reconcileCash(reports)
  return { reports, skipped, pages, equityNotice: equityNotice(equityPages) }
}
