import { general } from './general.js'
import { check, cents, money, shift, pad, titles, small, combine } from './model.js'
const radicals = {
  '⻓': '长',
  '⻛': '风',
  '⻘': '青',
  '⻔': '门',
  '⻋': '车',
  '⻅': '见',
  '⻚': '页',
  '⻝': '食',
  '⻥': '鱼',
  '⻢': '马',
  '⻰': '龙',
  '⻤': '鬼',
  '⻨': '麦',
  '⻩': '黄',
  '⻜': '飞',
  '⻉': '贝',
  '⻐': '钅',
  '⻦': '鸟',
  '⻬': '齐',
  '⻧': '卤',
  '⻮': '齿',
}
const clean = (v) =>
  String(v ?? '')
    .normalize('NFKC')
    .replace(/[\u2e80-\u2eff]/g, (ch) => radicals[ch] || ch)
    .replace(/\s+/g, '')
    .replaceAll('−', '-')
const label = (v) =>
  clean(v)
    .replace(/^([一二三四五六七]、|\([一二]\)|\d+\.)/, '')
    .replace(/^(其中|加|减):/, '')
    .replace(/\((?:净?亏损|损失|收入以).*$/, '')
    .replace(/\(或股(?:东权益|本)\)/g, '')
    .replace(/[:、,.“”"\-]/g, '')
    .replace('营业税金及附加', '税金及附加')
    .replace('和股东权益', '和所有者权益')
    // 只归一化这六项的措辞，保留收付方向和活动类别。
    .replace(/^(收到|支付)的?其[他它]与(经营|投资|筹资)活动(?:有关|相关)的现金$/, '$1其他与$2活动有关的现金')
const numeric = (t) => /^(?:[+\-]?[\d,]+(?:\.\d+)?|\([\d,.]+\)|[—–-])$/.test(clean(t))
function amount(v) {
  if (typeof v === 'number') {
    const formatted = v.toFixed(2)
    check(Math.abs(Number(formatted) - v) < 1e-7, '金额最多两位小数')
    return cents(formatted)
  }
  const s = clean(v)
  return /^[—–-]$/.test(s) ? 0 : cents(s.replace(/^\((.+)\)$/, '-$1'))
}
const center = (p) => p.x + p.w / 2
const nearest = (x, points) =>
  points.reduce((best, p, i) => (Math.abs(p - x) < Math.abs(points[best] - x) ? i : best), 0)
const titleOf = (text) => titles.findIndex((t) => clean(text).includes(t))

function ledgerRows(lines, h) {
  const columns = lines[h].parts
  check(columns.length >= 4, '流水 PDF 请保留日期、业务类别、摘要和金额各列')
  const centers = columns.map(center)
  const rows = [columns.map((p) => clean(p.t))]
  for (const line of lines.slice(h + 1)) {
    if (!/^\d{4}[-/.]/.test(clean(line.text))) {
      check(!/\d+\.\d{2}/.test(line.text), '流水 PDF 存在未识别金额，请检查是否跨行')
      continue
    }
    const row = columns.map(() => '')
    for (const p of line.parts) row[nearest(center(p), centers)] += p.t
    row[0] = clean(row[0]).replace(/[/.]/g, '-')
    row[1] = clean(row[1])
    row[3] = clean(row[3])
    for (const i of [4, 5]) if (row[i]) row[i] = clean(row[i])
    rows.push(row)
  }
  return rows
}
// Find amount columns from their printed headers, not from the number of non-empty cells.
// Read the two halves of a balance sheet separately so a wrapped name cannot shift amounts.
function pdfSection(lines, heads, left, right) {
  const cols = heads.map(center)
  const rows = []
  for (const { y, parts } of lines) {
    const group = parts.filter((p) => p.x >= left && p.x < right)
    if (!group.length) continue
    const row = Array(cols.length + 1).fill('')
    for (const p of group) {
      const t = clean(p.t)
      if (numeric(t)) {
        const i = nearest(center(p), cols) + 1
        check(!row[i], 'PDF 同一栏检测到多笔金额，请用 Excel 核对')
        row[i] = t
      } else row[0] += t
    }
    rows.push({ y, row, h: group[0].height })
  }
  const merged = []
  for (let j = 0; j < rows.length; j++) {
    const { y, row, h } = rows[j]
    if (row.slice(1).some(Boolean)) {
      const prev = merged.at(-1)
      if (prev && !prev.row.slice(1).some(Boolean) && y - prev.y < h * 0.94)
        row[0] = merged.pop().row[0] + row[0]
      const next = rows[j + 1]
      if (next && !next.row.slice(1).some(Boolean) && next.y - y < h * 0.94) {
        row[0] += next.row[0]
        j++
      }
    }
    merged.push({ row, y })
  }
  return merged
    .map(({ row }) => row)
    .filter(
      (row) => row[0] || row.slice(1).filter(Boolean).length > 1 || row.slice(1).some((v) => v.includes('.')),
    )
}
// Keep the horizontal position of each printed column, even when PDF.js
// joins neighbouring cells or the issuer wraps the text onto several lines.
const columnNames = new Map()
function aliases(name, ...variants) {
  for (const word of [name, ...variants]) columnNames.set(word, name)
}
aliases('期末余额', '期末数', '期末金额')
aliases('上年年末余额', '上年末余额', '上年年末数', '上年末数')
aliases('年初余额', '年初数', '年初金额')
aliases(
  '本年累计金额',
  '本年累计数',
  '本年累计',
  '本年累计发生额',
  '本年累积数',
  '本年年初至报告期末',
  '年初至报告期末',
)
aliases('本期金额', '本期发生额', '本期数')
aliases('上期金额', '上期发生额', '上期数')
aliases('行次', '行号')
aliases('附注')
for (const word of [
  '本季度',
  '本季',
  '本月',
  '本年',
  '上年',
  '上年同期',
  '上年累计',
  '上年同期累计',
  '上季度',
  '上月',
]) {
  aliases(word + '金额', word + '发生额', word + '数')
}
const columnWords = [...columnNames.keys()]
// Typical tax forms print the first and second halves of each balance heading
// on different baselines, with no space between adjacent columns.
const headerTokens = [
  ...columnWords,
  '上年年末',
  '上年末',
  '年初',
  '期末',
  '余额',
  '本期',
  '上期',
  '金额',
  '发生额',
].sort((a, b) => b.length - a.length)
const headerChars = new Set(columnWords.join('') + '项目资产负债和所有者权益(或股东)')
function headerCells(line) {
  const chars = []
  for (const p of line.parts) {
    const t = clean(p.t)
    for (let i = 0; i < t.length; i++) {
      if (!headerChars.has(t[i])) return null
      chars.push({ x: p.x + (i * p.w) / t.length, w: p.w / t.length, t: t[i], height: p.height })
    }
  }
  const cells = []
  const text = chars.map((c) => c.t).join('')
  for (let i = 0; i < chars.length; ) {
    const word = headerTokens.find((w) => text.startsWith(w, i))
    let j = i + (word?.length || 1)
    if (!word) {
      while (
        j < chars.length &&
        chars[j].x - chars[j - 1].x - chars[j - 1].w < chars[j].height &&
        !headerTokens.some((w) => text.startsWith(w, j))
      )
        j++
    }
    const start = chars[i],
      end = chars[j - 1]
    cells.push({ ...start, t: text.slice(i, j), w: end.x + end.w - start.x })
    i = j
  }
  return cells
}
function statementHeader(lines) {
  const cells = lines.map(headerCells)
  for (let start = 0; start < lines.length; start++) {
    const columns = []
    let best
    for (let j = start; j < start + 4 && cells[j]?.length; j++) {
      for (const p of cells[j]) {
        const above = columns.find(
          (q) =>
            q.line < j &&
            Math.abs(center(q) - center(p)) <=
              Math.max(q.height * 1.4, Math.abs(q.w - p.w) / 2 + q.height * 0.5) &&
            columnWords.some((w) => w.startsWith(q.t + p.t)),
        )
        if (above) {
          if (p.w > above.w) Object.assign(above, { x: p.x, w: p.w })
          above.t += p.t
          above.line = j
        } else columns.push({ ...p, line: j })
      }
      const heads = columns
        .filter((p) => columnNames.has(p.t))
        .sort((a, b) => a.x - b.x)
        .map((p) => ({ ...p, t: columnNames.get(p.t) }))
      const names = heads.map((p) => p.t)
      const bs = names.includes('期末余额')
      if (bs) {
        const half = names.length / 2
        if (
          !Number.isInteger(half) ||
          !names.some((t) => /年.*余额/.test(t)) ||
          names.slice(0, half).join('|') !== names.slice(half).join('|')
        )
          continue
      } else if (!names.some((t) => t.startsWith('本')) || names.filter((t) => t.endsWith('金额')).length < 2)
        continue
      best = { start, end: j, heads, bs }
    }
    if (best) return best
  }
}
function companyOf(meta) {
  return meta
    .join('')
    .match(/编制单位:?(.*?)(?=编制单位:|报送日期|申报日期|打印日期|税款所属期|纳税人识别号|单位:|\d{4}年|$)/)?.[1]
}
function sameStatement(oldMeta, meta) {
  const first = periodInfo(oldMeta.join('')),
    next = periodInfo(meta.join(''))
  const company = companyOf(meta)
  check(!/万元|千元|百万元|亿元|美元|港元/.test(meta.join('')), '续页请使用人民币元')
  return (
    (!next.end || (first.end === next.end && first.quarter === next.quarter && first.ytd === next.ytd)) &&
    (!company || companyOf(oldMeta) === company)
  )
}
function continuation(lines, previous) {
  if (!previous) return false
  const kind = ['b', 'p', 'c'][previous.title]
  const items = new Set([small, general].flatMap((s) => s.names[kind].slice(1).map(label)))
  return lines.some((l) => l.parts.some((p) => numeric(p.t)) && l.parts.some((p) => items.has(label(p.t))))
}
export function pdfTables(pages, options = {}) {
  const sheets = []
  let previous, ledger
  for (const [index, lines] of pages.entries()) {
    try {
      check(lines.length, '无可识别文字，请使用文字版 PDF 或 Excel。扫描件请先离线识别文字')
      const h = lines.findIndex((l) => clean(l.text).includes('日期业务类别摘要金额'))
      if (h >= 0) {
        check(!previous && options.type !== 'forms', '这是账目流水，请通过「账目流水 → 导入流水」导入')
        const rows = ledgerRows(lines, h)
        if (!ledger) {
          sheets.push(rows)
          ledger = rows
        } else {
          check(ledger[0].join('|') === rows[0].join('|'), '流水续页列序与首页不同')
          ledger.push(...rows.slice(1))
        }
        continue
      }
      const header = statementHeader(lines)
      // On a continuation page, stop metadata at the first amount row.
      // Concatenated numbers such as 10.00 and 99.00 can look like dates.
      const firstRow = header ? -1 : lines.findIndex((l) => l.parts.some((p) => numeric(p.t)))
      const meta = lines
        .slice(0, header?.start ?? (firstRow < 0 ? lines.length : firstRow))
        .flatMap((l) => l.parts.map((p) => clean(p.t)))
      const text = meta.join('')
      const title = titleOf(text)
      if (options.balanceOnly && title > 0) {
        previous = undefined
        continue
      }
      if (
        options.type !== 'ledger' &&
        !header &&
        title < 0 &&
        !previous &&
        !ledger &&
        pages.length > 1 &&
        /封面|目录|报送回执|财务报表报送与信息采集|^财务报表$/.test(text) &&
        !/\d+\.\d{2}/.test(text)
      ) {
        options.skipped?.push(index + 1)
        continue
      }
      check(
        !ledger && options.type !== 'ledger',
        title >= 0 || header
          ? '这是财务报表，请通过「期初数据 → 导入往期报表」导入'
          : '流水 PDF 需按模板提供日期、业务类别、摘要、金额。银行对账单请先分类整理',
      )
      if (!header) {
        check(
          (title < 0 || title === previous?.title) &&
            !/期末余额|本期金额|本年累计|发生额/.test(text) &&
            continuation(lines, previous),
          (titles[title] || '') + '未识别 PDF 表头。请检查金额列能否复制，或改用保留原表列名的 Excel',
        )
      }
      const { heads, bs } = header || previous.header
      const count = bs ? heads.length / 2 : heads.length
      const names = heads.map((p) => p.t)
      const headers = [bs ? '资产' : '项目', ...names.slice(0, count)]
      if (bs) headers.push('负债和所有者权益', ...names.slice(count))
      if (previous && (title < 0 || previous.title === title)) {
        check(previous.sheet[1].join('|') === headers.join('|'), '续页表头与上一页不一致，请核对金额列')
        check(sameStatement(previous.sheet[0], meta), '同类报表的期间或单位不同，请分开导入')
        if (header) previous.header = header
      } else {
        check(title >= 0, '缺少 PDF 报表名称，请保留资产负债表、利润表或现金流量表标题')
        check(bs === (title === 0), '报表标题与金额列不匹配')
        const sheet = [meta, headers]
        previous = { sheet, header, title }
        sheets.push(sheet)
      }
      const split = bs
        ? center(heads[count - 1]) + (center(heads[count - 1]) - center(heads[count - 2])) / 2
        : Infinity
      const data = header ? lines.slice(header.end + 1) : lines.slice(firstRow)
      for (const side of bs ? [0, 1] : [0]) {
        const group = heads.slice(side * count, (side + 1) * count)
        const section = pdfSection(data, group, side ? split : 0, side ? Infinity : split)
        for (const r of section) previous.sheet.push(side ? [...Array(count + 1).fill(''), ...r] : r)
      }
    } catch (err) {
      throw Error('第 ' + (index + 1) + ' 页 · ' + err.message)
    }
  }
  check(
    sheets.length,
    options.balanceOnly
      ? '未找到资产负债表，请检查文件或调整导入范围'
      : '未找到财务报表或流水，请选择包含明细和金额列的文件',
  )
  return sheets
}
function periodInfo(text) {
  // The submission date often falls in a later quarter, even in a different year.
  const compact = clean(text)
  const tax = compact.match(
    /(?:税款|税收)?所属期(?:间|起止)?:?((?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)(?:至|~|—|-)(?:\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?))/,
  )
  if (tax) text = tax[1]
  else text = text.replace(/(?:报送|申报|打印)日期:?\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?/g, '')
  const quarter = text.match(/(\d{4})年?第?([一二三四1-4])季/)
  if (quarter) {
    const n = Number(quarter[2]) || '一二三四'.indexOf(quarter[2]) + 1
    return { end: quarter[1] + '-' + pad(n * 3), quarter: true, ytd: n === 1 }
  }
  const group = text.match(/(\d{4})年(\d{1,2})月?[-~至—](\d{1,2})月/)
  if (group) {
    const first = +group[2],
      last = +group[3]
    return {
      end: group[1] + '-' + pad(last),
      ytd: first === 1,
      quarter: last % 3 === 0 && last - first === 2,
    }
  }
  const dates = [...text.matchAll(/(\d{4})(?:年|[-/.])(\d{1,2})(?=月|[-/.]|$)/g)]
  if (dates.length) {
    const first = dates[0],
      last = dates.at(-1)
    const range = text.match(/(\d{4})年(\d{1,2})月?(?:\d{1,2}日)?[~至—-](\d{1,2})月/)
    const end = +(range?.[3] || last[2])
    return {
      end: last[1] + '-' + pad(end),
      ytd: +first[2] === 1,
      quarter: end % 3 === 0 && +first[2] === end - 2,
    }
  }
  const year = text.match(/(\d{4})年度?/)
  if (year) return { end: year[1] + '-12', ytd: true, annual: true }
  return {}
}

// The profit split classifies net income. It never adds to the net income amount.
// Keep the source cell state: a printed zero and a missing cell are different evidence.
function checkProfitSplit(all, full, missing, context, adjustments) {
  const net = full[24],
    continuing = all[25] ?? 0,
    stopped = full[26]
  if (continuing === full[25]) return
  const original = (id) => (missing(id) ? '空白或未列示' : ' ' + money(all[id]) + ' 元')
  const details = `${context}净利润 ${money(net)} 元，持续经营净利润${original(25)}，终止经营净利润${original(26)}。`
  if (continuing === 0 && (stopped === 0 || missing(25))) {
    const basis = stopped === 0 ? '如无终止经营损益，' : '扣除终止经营净利润后，'
    adjustments.push(details + basis + '拟将持续经营净利润填为 ' + money(full[25]) + ' 元。净利润不变。')
    return
  }
  throw Error(
    details +
      '两项合计与净利润相差 ' +
      money(Math.abs(continuing - full[25])) +
      ' 元，请核对原表同一列的金额及正负号。',
  )
}
// A zero on a subtotal can be a placeholder. Require the original final
// amounts to corroborate the calculation before offering a replacement.
function checkTotals(s, kind, all, full, blank, context, adjustments) {
  const missing = (id) => blank.has(id) || all[id] == null
  const finalRows = kind === 'b' ? [s.assets, s.total] : [kind === 'p' ? s.profit : s.end]
  const verified = finalRows.every((i) => !missing(i) && all[i] === full[i])
  for (const i of s.totals[kind]) {
    if (s === general && kind === 'p' && i === 25) {
      checkProfitSplit(all, full, missing, context, adjustments)
      continue
    }
    if (all[i] == null || all[i] === full[i]) continue
    const name = s.names[kind][i]
    const original = blank.has(i) ? '空白或横线' : money(all[i]) + ' 元'
    if (all[i] === 0 && verified) {
      adjustments.push(
        context + label(name) + '原表为 ' + original + '，按明细拟补列为 ' + money(full[i]) + ' 元。',
      )
      continue
    }
    const difference = money(Math.abs(full[i] - all[i]))
    throw Error(
      `${context}${name}与明细合计不符。原表为 ${original}，按明细计算为 ${money(full[i])} 元，相差 ${difference} 元，请核对金额和列序。`,
    )
  }
}
function readColumn(sheet, h, kind, col, s, context, adjustments) {
  const bs = kind === 'b',
    headers = sheet[h].map(clean)
  const right = bs ? headers.findIndex((v, i) => i > 0 && /负债|权益/.test(v)) : 0
  check(!bs || right > 0, '资产负债表应左右排列')
  const all = {},
    source = s.names[kind],
    seen = new Set(),
    blank = new Set()
  let populated = false
  const byName = new Map()
  source.forEach((name, n) => {
    if (n) byName.set(label(name), [...(byName.get(label(name)) || []), n])
  })
  for (const row of sheet.slice(h + 1)) {
    for (const off of bs ? [0, right] : [0]) {
      const v = row[off + col],
        name = label(row[off])
      if (!name && clean(v) === '') continue
      const ids = byName.get(name)
      if (!ids) {
        check(!clean(v) || amount(v) === 0, '无法识别带金额的项目「' + (name || '空白') + '」')
        continue
      }
      const id = ids.find((n) => !seen.has(n))
      check(id && (!bs || Boolean(off) === id >= s.liabilities), '报表项目重复或位置不符：' + name)
      if (s === small && headers[off + 1] === '行次') check(Number(row[off + 1]) === id, '行次不符：' + name)
      seen.add(id)
      if (clean(v) !== '') populated = true
      if (/^[—–-]?$/.test(clean(v))) blank.add(id)
      try {
        all[id] = amount(v)
      } catch {
        throw Error('金额格式无效：' + name)
      }
    }
  }
  check(populated, '所选金额列为空，无法确定金额，请核对原表')
  const required =
    s === small
      ? source.map((_, i) => i).slice(1)
      : kind === 'b'
        ? [1, 14, 33, 34, 48, 60, 70, 71, 72]
        : kind === 'p'
          ? [1, 19, 22, 24]
          : [10, 22, 31, 33, 34, 35]
  const missing = required.find((i) => !seen.has(i))
  check(!missing, '缺少关键项目：' + source[missing])
  const full = s.full(kind, all)
  checkTotals(s, kind, all, full, blank, context, adjustments)
  if (bs) check(full[s.assets] === full[s.total], '资产负债表不平衡')
  return full
}
const labels = { b: '上期末', y: '年初', p: '利润累计', c: '现金流累计', lp: '上年利润', lc: '上年现金流' }
export function parseStatements(sheets, start, open, source = {}, standard = small) {
  const jan = start.endsWith('-01')
  const previousYear = source.period === 'year' || source === true
  const compare = Number(source.period?.match(/^compare([1-4])$/)?.[1])
  const oldYear = Number(start.slice(0, 4)) - 1
  const target = compare
    ? oldYear + '-' + pad(compare * 3)
    : previousYear
      ? oldYear + '-12'
      : shift(start, -1)
  const found = new Set(),
    companies = new Set(),
    result = structuredClone(open),
    review = [],
    adjustments = []
  const quarters = { p: new Map(), c: new Map() }
  function accept(key, kind, values) {
    check(!found.has(key), '存在重复的报表')
    const title = compare ? (key.startsWith('y') ? '同期累计' : '同期单季') : labels[key]
    for (let i = 1; i < values.length; i++)
      if (values[i] || standard.totals[kind].includes(i))
        review.push([title, standard.names[kind][i], values[i]])
    if (compare) {
      result.comparisons ??= {}
      const id = oldYear + '-Q' + compare
      result.comparisons[id] ??= {}
      if (!key.startsWith('y')) delete result.comparisons[id]['y' + key]
      result.comparisons[id][key] = values
    } else
      result[key] = Object.fromEntries(
        standard
          .keys(key)
          .map((i) => [i, kind === 'b' && i > standard.total ? open[key][i] || 0 : values[i]]),
      )
    found.add(key)
  }
  if (source.balanceOnly) check(!compare && !previousYear, '仅导入资产负债表时，数据期间请选择「上期」')
  if (source.chain) check(!compare && +target.slice(-2) % 3 === 0, '逐季汇总仅用于季末或年末的累计数据')
  for (const sheet of sheets) {
    const h = sheet.findIndex(
      (row) =>
        ['资产', '项目'].includes(clean(row[0])) &&
        row.slice(1).some((v) => /金额|余额|发生额|累计数/.test(clean(v))),
    )
    const meta = sheet
      .slice(0, h < 0 ? 5 : h)
      .flat()
      .map(clean)
    const text = meta.join(' ')
    const index = titleOf(text)
    if (index < 0 || (source.balanceOnly && index !== 0) || ((previousYear || compare) && index === 0))
      continue
    const kind = ['b', 'p', 'c'][index],
      name = titles[index]
    check(h >= 0, name + ' 未识别到表头')
    check(!/万元|千元|百万元|亿元|美元|港元/.test(text), '请转换为人民币元后再导入')
    check(!(standard === small ? /会企0?\d/ : /会小企/).test(text), '会计制度与账套不一致')
    const info = periodInfo(text)
    if (source.chain && info.end < target && info.end.slice(0, 4) === target.slice(0, 4) && !index) continue
    check(
      info.end === target ||
        (source.chain && info.end < target && info.end.slice(0, 4) === target.slice(0, 4)),
      '请提供截止 ' + target + ' 的' + name + '，实际识别为 ' + (info.end || '期间不明'),
    )
    const company = companyOf(meta)
    if (company) companies.add(company)
    const header = sheet[h].map(clean)
    const read = (column) =>
      readColumn(
        sheet,
        h,
        kind,
        column,
        standard,
        info.end + ' ' + name + '「' + header[column] + '」',
        adjustments,
      )
    const col = (regex) => header.findIndex((v) => regex.test(v))
    const current = col(/^本(?:期|季度|季|月|年)(?:金额|发生额|数)$/)
    let ytd = col(/^本年(?:年初至报告期末|累计)(?:金额|发生额|数)?$/)
    if (index && source.chain) {
      const q = Number(info.end.slice(-2)) / 3
      check(
        Number.isInteger(q) &&
          !info.annual &&
          (info.quarter || header[current]?.includes('季')) &&
          current > 0,
        '逐季汇总需要明确标有季度的单季发生额',
      )
      check(!quarters[kind].has(q), name + ' 第 ' + q + ' 季度重复')
      const value = read(current)
      quarters[kind].set(q, { value, reported: ytd > 0 ? read(ytd) : null })
      continue
    }
    if (ytd < 0 && (info.ytd || (source.ytd && header[current] === '本期金额'))) ytd = current
    const columns = index
      ? [[previousYear || jan ? 'l' + kind : kind, ytd]]
      : [['b', col(/^期末余额$/)], ...(jan ? [] : [['y', col(/^(年初|上年年?末)余额$/)]])]
    if (compare) {
      check(
        info.quarter || header[current]?.includes('季'),
        '请提供相应季度的发生额，不能将年度或月度数作为季报',
      )
      check(current > 0 && !source.ytd, '缺少单季发生额')
      columns.splice(0, 1, [kind, current])
      if (ytd > 0) columns.push(['y' + kind, ytd])
    }
    for (const [key, column] of columns) {
      check(
        column > 0,
        index
          ? name +
              '未列本年累计金额。若「本期金额」为单季数，请从第一季度起逐季汇总。若已是累计数，请确认取数方式。也可仅导入资产负债表。'
          : name + '缺少期末或年初余额',
      )
      accept(key, kind, read(column))
    }
  }
  for (const kind of ['p', 'c']) {
    if (!quarters[kind].size) continue
    let total
    for (let q = 1; q <= Number(target.slice(-2)) / 3; q++) {
      const row = quarters[kind].get(q)
      check(row, '缺少第 ' + q + ' 季度的' + titles[kind === 'p' ? 1 : 2])
      if (total && kind === 'c')
        check(total[standard.end] === row.value[standard.begin], '第 ' + q + ' 季度的期初现金与上季末不符')
      total = total ? combine(kind, total, row.value, standard) : row.value
      if (row.reported)
        check(
          total.every((v, i) => v === row.reported[i]),
          '第 ' + q + ' 季度的本年累计与逐季汇总结果不符',
        )
    }
    accept(previousYear || jan ? 'l' + kind : kind, kind, total)
  }
  check(
    found.size,
    source.balanceOnly
      ? '未找到资产负债表，请检查文件或调整导入范围'
      : '未找到对应报表，请核对文件类型、报表名称及期间',
  )
  check(companies.size <= 1, '报表的编制单位不一致')
  return {
    open: result,
    found: compare ? ['compare'] : [...found],
    company: [...companies][0],
    target,
    review,
    adjustments: [...new Set(adjustments)],
  }
}
