import { general } from './general.js'
import { lastDay, check, cents, money, shift, pad, titles, small, combine, hasColumn } from './model.js'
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
    .replace(/[\s\u200b-\u200f\u2060\ufeff]+/g, '')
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
    .replace(/^(购建固定资产无形资产和其他(?:长期|非流动)资产)所支付的现金$/, '$1支付的现金')
    // 只归一化这六项的措辞，保留收付方向和活动类别。
    .replace(/^(收到|支付)的?其[他它]与(经营|投资|筹资)活动(?:有关|相关)的现金$/, '$1其他与$2活动有关的现金')
// Match duplicate detail names within their parent block, even when zero rows were omitted.
export function itemMatcher(s, kind) {
  const index = new Map(),
    seen = new Set()
  s.names[kind].forEach((v, i) => {
    if (i) index.set(label(v), [...(index.get(label(v)) || []), i])
  })
  let parent
  const match = (name, number) => {
    const candidates = index.get(label(name)) || []
    let id = candidates[0]
    if (candidates.length > 1) {
      const byParent = candidates.find((i) => s.detail(kind, i) === parent)
      const byNumber = candidates.find((i) => i === Number(number))
      id = byParent && byNumber && byParent !== byNumber ? undefined : byParent || byNumber
    }
    if (!id || seen.has(id)) return
    if (kind === 'b' && id >= s.liabilities && !s.detail(kind, id)) parent = id
    seen.add(id)
    return id
  }
  match.known = (name) => index.has(label(name))
  return match
}
function lineNumber(headers, row, off) {
  return /^(行次|栏次)$/.test(headers[off + 1]) ? row[off + 1] : null
}
// The Shenzhen general-enterprise form leaves both per-share fields editable.
// These are ratios, not profit amounts or cents to carry into the account book.
export function perShare(name) {
  return /^(?:基本|稀释)每股收益(?:\(元[/／]股\)|元[/／]股)?$/.test(label(name))
}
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
const statementItems = Object.fromEntries(
  ['b', 'p', 'c'].map((kind) => [
    kind,
    new Set([small, general].flatMap((s) => s.names[kind].slice(1).map(label))),
  ]),
)
const hasValues = ({ row }) => row.slice(1).some(Boolean)
// label() ignores profit statement notes, even when their closing bracket is on a later line.
const completeItem = (name, items) => !/\([^)]*$/.test(clean(name)) && items.has(label(name))

// A wrapped label may sit above, below or on both sides of the amount baseline.
// Only join fragments that spell a known item in this statement and share one value row.
function wrappedItem(rows, start, items) {
  const first = rows[start]
  let name = first.row[0]
  if (!name || completeItem(name, items)) return
  let values = hasValues(first) ? first : null
  for (let i = start + 1; i < rows.length && i <= start + 5; i++) {
    const part = rows[i],
      prev = rows[i - 1]
    if (part.y - prev.y > 2.5 * Math.max(part.h, prev.h)) break
    if (hasValues(part)) {
      if (values) break
      values = part
    }
    name += part.row[0]
    if (completeItem(name, items)) {
      if (!values) break
      return { row: [name, ...values.row.slice(1)], y: values.y, end: i }
    }
  }
}

const liabilityNames = [small, general].flatMap((s) => s.names.b.slice(s.liabilities, s.total + 1).map(clean))
const liabilityLabels = new Set(liabilityNames.map(label))
function liabilityText(text) {
  const name = clean(text)
  return (
    name.length >= 2 &&
    (liabilityLabels.has(label(name)) || liabilityNames.some((item) => item.startsWith(name)))
  )
}

// PDF.js can return the last asset balance and the adjacent liability name
// as one text run. Split only at the gutter and leave the raw PDF intact.
function balanceSides(lines, heads) {
  const last = center(heads.at(-1))
  const halfWidth = (last - center(heads.at(-2))) / 2
  const split = last + halfWidth
  const sides = [[], []]
  for (const { y, parts } of lines) {
    const left = [],
      right = []
    for (const p of parts) {
      if (p.x < split && p.x + p.w >= last - halfWidth) {
        const at = p.t.search(/[\u3400-\u9fff\u2e80-\u2fdf]/)
        if (at > 0 && liabilityText(p.t.slice(at))) {
          const prefix = p.t.slice(0, at).trim()
          const values = prefix.split(/\s+/)
          const w = (p.w * at) / p.t.length
          // The run can also contain both balances. Require a visible
          // separator and a start in the preceding column. Do not guess
          // where to split adjacent digits or a spaced thousands group.
          if (
            p.x < last - halfWidth &&
            values.length === 2 &&
            values.every(numeric) &&
            !/^[+-]?\d{1,3}\s+\d{3}(?:\.\d+)?$/.test(prefix)
          ) {
            values.forEach((t, i) => left.push({ ...p, t, x: center(heads.at(i - 2)), w: 0 }))
          } else if (numeric(prefix)) {
            left.push({ ...p, t: prefix, w })
          } else {
            left.push(p)
            continue
          }
          right.push({ ...p, t: p.t.slice(at).trim(), x: p.x + w, w: p.w - w })
          continue
        }
        // A slightly off-centre heading can also put the start of a
        // separate right-hand name just inside the calculated left half.
        if (p.x >= last && liabilityText(p.t)) {
          right.push(p)
          continue
        }
      }
      if (p.x >= split) right.push(p)
      else left.push(p)
    }
    if (left.length) sides[0].push({ y, parts: left })
    if (right.length) sides[1].push({ y, parts: right })
  }
  return sides
}

// Find amount columns from their printed headers, not from the number of non-empty cells.
function pdfSection(lines, heads, preserve, items) {
  const cols = heads.map(center)
  const rows = []
  for (const { y, parts: group } of lines) {
    if (!group.length) continue
    const row = Array(cols.length + 1).fill('')
    for (const p of group) {
      const t = clean(p.t)
      if (numeric(t)) {
        const i =
          (heads[0].limit == null ? nearest(center(p), cols) : heads.findIndex((h) => center(p) < h.limit)) +
          1
        check(!row[i], 'PDF 同一栏检测到多笔金额，请用 Excel 核对')
        row[i] = preserve ? p.t : t
      } else row[0] += preserve ? p.t.replace(/[\u2e80-\u2fdf]/g, clean) : t
    }
    rows.push({ y, row, h: group[0].height })
  }
  const merged = []
  for (let j = 0; j < rows.length; j++) {
    const wrapped = wrappedItem(rows, j, items)
    if (wrapped) {
      merged.push(wrapped)
      j = wrapped.end
      continue
    }
    const { y, row, h } = rows[j]
    if (hasValues(rows[j]) && !completeItem(row[0], items)) {
      const prev = merged.at(-1)
      if (prev && !hasValues(prev) && y - prev.y < h * 0.94) row[0] = merged.pop().row[0] + row[0]
      const next = rows[j + 1]
      if (next && !hasValues(next) && next.y - y < h * 0.94) {
        row[0] += next.row[0]
        j++
      }
    }
    merged.push({ row, y })
  }
  if (preserve) return merged
  return merged.filter(
    ({ row }) =>
      row[0] || row.slice(1).filter(Boolean).length > 1 || row.slice(1).some((v) => v.includes('.')),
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
aliases('本期金额', '本期发生额', '本期数', '本期发生金额')
aliases('上期金额', '上期发生额', '上期数', '上期发生金额')
aliases('行次', '行号', '行次号')
aliases('栏次', '栏号')
aliases('附注')
for (const word of [
  '本季度',
  '本季',
  '本月',
  '本年',
  '上年',
  '上年同期',
  '上期累计',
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
  '上年年末余',
  '上年末余',
  '期末余',
  '年初余',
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
function headerText(value) {
  return clean(value)
    .replace(/单位:?(?:人民币)?元/g, '')
    .replace(/[(\[](?:人民币)?元[)\]]/g, '')
    .replace(/行次(?:\(或?栏次\)|[、/]栏次)/g, '行次')
    .replace(/[|│丨]/g, '')
}
function headerCells(line) {
  const chars = []
  for (const p of line.parts) {
    const t = headerText(p.t)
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
// Recover flow headings only when several known rows agree on column positions.
// Never infer the meaning or order of amounts from their values.
export const flowColumnChoices = [
  ...new Set(['行次', '栏次', '本期金额', '上期金额', ...columnNames.values()]),
].filter((name) => name.endsWith('金额') || /^(行次|栏次|附注)$/.test(name))
function recoverFlowHeader(lines, title, page, selected, parsed) {
  const kind = title === 1 ? 'p' : 'c'
  const items = statementItems[kind]
  const samples = []
  let first = -1
  for (const [index, line] of lines.entries()) {
    const nums = line.parts.filter((p) => numeric(p.t))
    const name = line.parts
      .filter((p) => !numeric(p.t))
      .map((p) => p.t)
      .join('')
    if (!items.has(label(name))) continue
    if (first < 0) first = index
    if (nums.length) samples.push({ name, nums })
  }
  const count = Math.max(0, ...samples.map((s) => s.nums.length))
  const complete = samples.filter((s) => s.nums.length === count)
  if (count < 1 || count > 6 || complete.length < 2) return parsed
  // Adjacent amounts may be aligned towards their common gutter. Measure
  // the gap between columns rather than assuming a typical number width.
  if (parsed) {
    const positions = parsed.heads.map(center)
    if (
      positions.length > count ||
      (positions.length === count &&
        complete.every((s) => s.nums.every((p, i) => nearest(center(p), positions) === i)))
    )
      return parsed
  }
  const limits = []
  for (let i = 1; i < count; i++) {
    const left = Math.max(...complete.map((s) => s.nums[i - 1].x + s.nums[i - 1].w))
    const right = Math.min(...complete.map((s) => s.nums[i].x))
    if (left >= right) return parsed
    limits.push((left + right) / 2)
  }
  limits.push(Infinity)
  const top = lines.slice(0, first)
  const start = top.findIndex(
    (l) =>
      /项目|行次|栏次|附注|本期|上期|本年累计|本月金额|本季度金额/.test(clean(l.text)) && titleOf(l.text) < 0,
  )
  const end = top.findIndex(
    (l, i) =>
      /活动产生的现金流量[:：]?$/.test(clean(l.text)) ||
      (start >= 0 && i >= start && l.parts.some((p) => numeric(p.t))),
  )
  const body = end < 0 ? first : end
  if (body < 1) return parsed
  let names = selected
  if (!names && parsed?.heads.length === count) names = parsed.heads.map((p) => p.t)
  if (!names && start >= 0) {
    const words = columnWords
      .filter((w) => flowColumnChoices.includes(columnNames.get(w)))
      .sort((a, b) => b.length - a.length)
    let text = headerText(
      top
        .slice(start, body)
        .map((l) => l.text)
        .join(''),
    ).replace(/^项目/, '')
    const found = []
    while (text) {
      const word = words.find((w) => text.startsWith(w))
      if (!word) break
      found.push(columnNames.get(word))
      text = text.slice(word.length)
    }
    if (
      !text &&
      found.length === count &&
      new Set(found).size === count &&
      found.some((n) => n.startsWith('本'))
    )
      names = found
  }
  if (!names) {
    const err = Error(titles[title] + '表头不完整，请按原表从左到右确认列名。')
    err.columnRequest = {
      page,
      title: titles[title],
      samples: complete.slice(0, 2).map((s) => ({ name: s.name, values: s.nums.map((p) => p.t) })),
    }
    throw err
  }
  check(
    names.length === count &&
      names.every((n) => flowColumnChoices.includes(n)) &&
      new Set(names).size === count &&
      names.some((n) => n.startsWith('本')),
    '请为每列选择不同的列名，并保留本期或本年金额列',
  )
  return {
    start: start >= 0 ? start : body,
    end: body - 1,
    bs: false,
    heads: names.map((t, i) => ({ t, x: center(complete[0].nums[i]), w: 0, limit: limits[i] })),
  }
}

function companyOf(meta) {
  return meta
    .join('')
    .match(
      /编制单位:?(.*?)(?=编制单位:|报送日期|申报日期|打印日期|税款所属期|纳税人识别号|单位:|\d{4}年|$)/,
    )?.[1]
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
  const items = statementItems[kind]
  return lines.some((l) => l.parts.some((p) => numeric(p.t)) && l.parts.some((p) => items.has(label(p.t))))
}
function isEquityPage(lines, followingEquity) {
  const heading = clean(
    lines
      .slice(0, 8)
      .map((l) => l.text)
      .join(''),
  )
  if (titleOf(heading) >= 0 || /目录|封面/.test(heading)) return false
  if (/所有者权益(?:\(或?股东权益\))?变动表|股东权益变动表|会企0?4表/.test(heading)) return true
  // A page break can split the equity statement without repeating its title.
  // Require equity-specific rows or columns before skipping an untitled page.
  if (!followingEquity) return false
  if (/归属于母公司所有者权益|资本公积[^0-9]*盈余公积[^0-9]*未分配利润/.test(heading)) return true
  const text = clean(lines.map((l) => l.text).join(''))
  return (
    /所有者权益内部结转|所有者投入和减少资本|资本公积转增资本|盈余公积弥补亏损|提取盈余公积/.test(text) ||
    /三、本[年期]增减变动金额|四、本(?:年年|期期)末余额/.test(text)
  )
}
export function equityNotice(pages) {
  return pages.length ? '已跳过第 ' + pages.join('、') + ' 页的所有者权益变动表。' : ''
}
export function pdfTables(pages, options = {}) {
  const equityPages = options.equityPages ?? []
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
      if (!ledger && options.type !== 'ledger' && isEquityPage(lines, equityPages.at(-1) === index)) {
        equityPages.push(index + 1)
        previous = undefined
        continue
      }
      let header = statementHeader(lines)
      // On a continuation page, stop metadata at the first amount row.
      // Concatenated numbers such as 10.00 and 99.00 can look like dates.
      const firstRow = header ? -1 : lines.findIndex((l) => l.parts.some((p) => numeric(p.t)))
      const metadata = (h) =>
        lines
          .slice(0, h?.start ?? (firstRow < 0 ? lines.length : firstRow))
          .flatMap((l) => l.parts.map((p) => clean(p.t)))
      let meta = metadata(header)
      const text = meta.join('')
      const title = titleOf(text)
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
      const continued =
        !header &&
        (title < 0 || title === previous?.title) &&
        !/期末余额|本期金额|本年累计|发生额/.test(text) &&
        continuation(lines, previous)
      if (title > 0 && !continued && !header?.bs) {
        const recovered = recoverFlowHeader(lines, title, index + 1, options.columns?.[index + 1], header)
        if (recovered && !header) meta = metadata(recovered)
        header = recovered
      }
      check(
        header || continued,
        (titles[title] || '') +
          '未识别 PDF 表头或无法定位金额列。请检查项目和金额是否可复制，扫描件请先离线识别文字。',
      )
      const { heads, bs } = header || previous.header
      const count = bs ? heads.length / 2 : heads.length
      const names = heads.map((p) => p.t)
      const headers = [bs ? '资产' : '项目', ...names.slice(0, count)]
      if (bs) headers.push('负债和所有者权益', ...names.slice(count))
      if (previous && (title < 0 || previous.title === title)) {
        check(
          previous.sheet[1].join('|').replaceAll('栏次', '行次') ===
            headers.join('|').replaceAll('栏次', '行次'),
          '续页表头与上一页不一致，请核对金额列',
        )
        check(sameStatement(previous.sheet[0], meta), '同类报表的期间或单位不同，请分开导入')
        if (header) previous.header = header
      } else {
        check(title >= 0, '缺少 PDF 报表名称，请保留资产负债表、利润表或现金流量表标题')
        check(bs === (title === 0), '报表标题与金额列不匹配')
        const sheet = [meta, headers]
        previous = { sheet, header, title }
        sheets.push(sheet)
      }
      const data = header ? lines.slice(header.end + 1) : lines.slice(firstRow)
      const items = statementItems[['b', 'p', 'c'][previous.title]]
      const sections = bs ? balanceSides(data, heads.slice(0, count)) : [data]
      const sides = []
      for (const [side, lines] of sections.entries()) {
        const group = heads.slice(side * count, (side + 1) * count)
        const section = pdfSection(lines, group, !!options.layout, items)
        sides.push(section)
        if (!options.layout)
          for (const { row } of section)
            previous.sheet.push(side ? [...Array(count + 1).fill(''), ...row] : row)
      }
      // For conversion align the two printed halves by baseline, keeping blank cells.
      if (options.layout) {
        const pageNumbers = (options.layout[sheets.length - 1] ??= [])
        const [left, right = []] = sides
        const blank = Array(count + 1).fill('')
        let l = 0,
          r = 0
        while (l < left.length || r < right.length) {
          const delta = (left[l]?.y ?? Infinity) - (right[r]?.y ?? Infinity)
          const first = delta <= 3 ? left[l++].row : blank
          const second = delta >= -3 ? right[r++].row : blank
          previous.sheet.push(bs ? [...first, ...second] : first)
          pageNumbers.push(index + 1)
        }
      }
    } catch (err) {
      err.message = '第 ' + (index + 1) + ' 页 · ' + err.message
      throw err
    }
  }
  if (!sheets.length && equityPages.length)
    throw Error(equityNotice(equityPages) + '未找到资产负债表、利润表或现金流量表')
  check(sheets.length, '未找到财务报表或流水，请选择包含明细和金额列的文件')
  return sheets
}
function explicitRange(text) {
  const match = clean(text)
    .replace(/(\d{4})年(\d{1,2}月\d{1,2}日?[至~—-])(?=\d{1,2}月)/, '$1年$2$1年')
    .match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:至|~|—|-)(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/)
  if (!match) return
  const [, y, m, d, yy, mm, dd] = match
  const end = yy + '-' + pad(+mm)
  check(
    y === yy && +m >= 1 && +m <= +mm && +mm <= 12 && +d === 1 && +dd === lastDay(end),
    '所属期未覆盖完整月份或跨年，请核对实际起止日期，不能直接作为整期报表导入',
  )
  return { from: y + '-' + pad(+m) + '-01', to: end + '-' + pad(+dd), first: +m, last: +mm }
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
  const error = Error(
    details +
      '两项合计与净利润相差 ' +
      money(Math.abs(continuing - full[25])) +
      ' 元，请核对原表同一列的金额及正负号。',
  )
  error.line = 25
  throw error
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
    const error = Error(
      `${context}${name}与明细合计不符。原表为 ${original}，按明细计算为 ${money(full[i])} 元，相差 ${difference} 元，请核对金额和列序。`,
    )
    error.line = i
    throw error
  }
}
function readColumn(sheet, h, kind, col, s, context, adjustments, recalculate = false) {
  const bs = kind === 'b',
    headers = sheet[h].map(clean)
  const right = bs ? headers.findIndex((v, i) => i > 0 && /负债|权益/.test(v)) : 0
  check(!bs || right > 0, '资产负债表应左右排列')
  const all = {},
    source = s.names[kind],
    seen = new Set(),
    blank = new Set()
  let populated = false
  const match = itemMatcher(s, kind)
  for (const row of sheet.slice(h + 1)) {
    for (const off of bs ? [0, right] : [0]) {
      const v = row[off + col],
        name = label(row[off])
      if (s === general && kind === 'p' && perShare(row[off])) continue
      if (!name && clean(v) === '') continue
      if (!match.known(row[off])) {
        check(!clean(v) || amount(v) === 0, '无法识别带金额的项目「' + (name || '空白') + '」')
        continue
      }
      const id = match(row[off], lineNumber(headers, row, off))
      check(id && (!bs || Boolean(off) === id >= s.liabilities), '报表项目重复或位置不符：' + name)
      if (s === small && /^(?:行次|栏次)$/.test(headers[off + 1]))
        check(Number(row[off + 1]) === id, '行次不符：' + name)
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
      ? kind === 'b'
        ? [1, 15, 29, 30, 41, 47, 51, 52, 53]
        : kind === 'p'
          ? [1, 21, 30, 32]
          : [7, 13, 19, 20, 21, 22]
      : kind === 'b'
        ? [1, 14, 33, 34, 48, 60, 70, 71, 72]
        : kind === 'p'
          ? [1, 19, 22, 24]
          : [10, 22, 31, 33, 34, 35]
  const missing = required.find((i) => !seen.has(i))
  check(!missing, '缺少关键项目：' + source[missing])
  const full = s.full(kind, all)
  if (recalculate) return full
  try {
    checkTotals(s, kind, all, full, blank, context, adjustments)
    if (bs)
      check(
        full[s.assets] === full[s.total],
        '资产负债表不平衡，资产与负债及权益相差 ' + money(full[s.assets] - full[s.total]) + ' 元',
      )
  } catch (err) {
    err.mismatch = true
    throw err
  }
  return full
}
const quarterly = (year, q) => year + '年' + '一二三四'[q - 1] + '季报'
// Only show sources that have a destination in the opening balances or comparatives.
export function importPeriods(start, standard) {
  const prior = shift(start, -1)
  const oldYear = Number(start.slice(0, 4)) - 1
  const month = Number(prior.slice(-2))
  const options = []
  if (month % 3) options.push(['prior', prior.slice(0, 4) + '年' + month + '月报'])
  for (let q = Math.floor((Number(start.slice(-2)) - 1) / 3); q >= 1; q--)
    options.push(['quarter' + q, quarterly(oldYear + 1, q)])
  options.push(['year', oldYear + '年报'])
  if (standard === general) {
    for (const q of [4, 3, 2, 1]) options.push(['compare' + q, quarterly(oldYear, q)])
  } else if (month === 12) options.push(['prior', quarterly(oldYear, 4)])
  return options
}
// Follow each flow backwards only as far as its most recent cumulative column.
// A standalone comparison quarter does not imply an annual import.
export function missingReports(start, open) {
  const [year, month] = shift(start, -1).split('-').map(Number)
  const jan = month === 12
  const through = month / 3
  const history = jan ? open.comparisons : open.quarters
  const at = (q) => history?.[year + '-Q' + q]
  const closing = Number.isInteger(through) && at(through)
  const has = (key) => hasColumn(open, key)
  if (!['b', 'y', 'p', 'c', 'lp', 'lc'].some(has) && !open.quarters && !closing) return []
  const target = jan ? year + '年报' : month % 3 ? year + '年' + month + '月报' : quarterly(year, through)
  const gaps = new Map()
  function add(period, name) {
    if (!gaps.has(period)) gaps.set(period, [])
    gaps.get(period).push(name)
  }
  if ((!has('b') && !closing?.b) || (!jan && !has('y') && !closing?.y)) add(target, titles[0])
  for (const [kind, title] of [
    ['p', titles[1]],
    ['c', titles[2]],
  ]) {
    if (has(jan ? 'l' + kind : kind) || closing?.['y' + kind]) continue
    if (!closing?.[kind]) {
      add(target, title)
      continue
    }
    for (let q = through - 1; q >= 1; q--) {
      if (at(q)?.['y' + kind]) break
      if (!at(q)?.[kind]) add(quarterly(year, q), title)
    }
  }
  if (!jan && (has('lp') || has('lc'))) {
    if (!has('lp')) add(year - 1 + '年报', titles[1])
    if (!has('lc')) add(year - 1 + '年报', titles[2])
  }
  return [...gaps].map(
    ([period, names]) => period + (names.length === 3 ? '' : '（' + names.join('、') + '）'),
  )
}

// Keep reported quarterly figures separate from derived year-to-date values.
// A later upload of an earlier quarter must not replace the opening balance.
function quarterMismatch(kind, message) {
  const error = Error(message)
  error.edit = { kind, mismatch: true }
  throw error
}
function rollForward(quarters, year, through, standard) {
  const totals = {}
  for (const kind of ['p', 'c']) {
    let total
    for (let q = 1; q <= through; q++) {
      const data = quarters[year + '-Q' + q]
      const single = data?.[kind],
        reported = data?.['y' + kind]
      if (single && kind === 'c' && q > 1) {
        const previous = total || quarters[year + '-Q' + (q - 1)]?.c
        if (previous && previous[standard.end] !== single[standard.begin])
          quarterMismatch(
            kind,
            '第 ' +
              q +
              ' 季度期初现金 ' +
              money(single[standard.begin]) +
              ' 元与上季末 ' +
              money(previous[standard.end]) +
              ' 元不符，请核对现金流量表。',
          )
      }
      const computed = single && (q === 1 ? single : total && combine(kind, total, single, standard))
      if (computed && reported) {
        const id = computed.findIndex((v, i) => v !== reported[i])
        if (id >= 0)
          quarterMismatch(
            kind,
            '第 ' +
              q +
              ' 季度「' +
              standard.names[kind][id] +
              '」本年累计为 ' +
              money(reported[id]) +
              ' 元，按季汇总为 ' +
              money(computed[id]) +
              ' 元，请核对单季和累计列。',
          )
      }
      total = reported || computed
    }
    if (total) totals[kind] = total
  }
  return totals
}

// Reject the replacement atomically if it would invalidate a previously
// computable opening. First-time imports may still arrive out of order.
function checkReplacement(before, totals) {
  for (const kind of ['p', 'c']) {
    check(
      !before[kind] || totals[kind],
      '缺少导入 · 重导后无法计算' +
        (kind === 'p' ? '利润表' : '现金流量表') +
        '本年累计金额。请先补齐之前的季报，或导入含本年累计金额的报表。原数据未更改。',
    )
  }
}

function saveQuarter(result, start, q, incoming, standard, accept) {
  const year = start.slice(0, 4),
    id = year + '-Q' + q
  const quarters = (result.quarters ??= {})
  const previous = quarters[id] || {}
  const through = Math.floor((Number(start.slice(-2)) - 1) / 3)
  const last = year + '-Q' + through
  const before = rollForward(quarters, year, through, standard)
  const original = quarters[last]
  const wasPending = original && ((original.c && !before.c) || (original.p && !before.p))
  const next = { ...previous }
  for (const kind of ['p', 'c']) {
    if (incoming[kind] || incoming['y' + kind]) {
      delete next[kind]
      delete next['y' + kind]
    }
  }
  quarters[id] = Object.assign(next, incoming)
  const totals = rollForward(quarters, year, through, standard)
  if (Number(start.slice(-2)) !== through * 3 + 1 || !quarters[last]) return
  checkReplacement(before, totals)
  const closing = quarters[last]
  // Defer the closing balance together with incomplete cash flows. This
  // allows out-of-order imports to be saved without creating a false opening.
  const pending = (closing.c && !totals.c) || (closing.p && !totals.p)
  if (pending) return
  for (const key of ['b', 'y']) {
    if (closing[key] && ((id === last && incoming[key]) || wasPending)) accept(key, 'b', closing[key])
  }
  for (const key of ['p', 'c']) {
    const values = totals[key]
    if (
      values &&
      (wasPending ||
        (id === last && (incoming[key] || incoming['y' + key])) ||
        values.some((v, i) => v !== before[key]?.[i]))
    )
      accept(key, key, values)
  }
}

function statementHeaderIndex(sheet) {
  return sheet.findIndex(
    (row) =>
      ['资产', '项目'].includes(clean(row[0])) &&
      row.slice(1).some((v) => /金额|余额|发生额|累计数/.test(clean(v))),
  )
}
const labels = { b: '上期末', y: '年初', p: '利润累计', c: '现金流累计', lp: '上年利润', lc: '上年现金流' }
export function parseStatements(sheets, start, open, source = {}, standard = small) {
  const jan = start.endsWith('-01')
  const previousYear = source.period === 'year' || source === true
  const compare = Number(source.period?.match(/^compare([1-4])$/)?.[1])
  const oldYear = Number(start.slice(0, 4)) - 1
  const quarter = Number(source.period?.match(/^quarter([1-3])$/)?.[1])
  if (source.period?.startsWith('quarter'))
    check(quarter && quarter * 3 < Number(start.slice(-2)), '只能导入启用季度之前的当年季报')
  const target = quarter
    ? start.slice(0, 5) + pad(quarter * 3)
    : compare
      ? oldYear + '-' + pad(compare * 3)
      : previousYear
        ? oldYear + '-12'
        : shift(start, -1)
  const found = new Set(),
    companies = new Set(),
    taxIds = new Set(),
    ranges = new Set(),
    result = structuredClone(open),
    review = [],
    adjustments = []
  const incoming = {},
    differences = []
  const priorQuarter = open.quarters?.[target.slice(0, 4) + '-Q' + quarter]
  function recordQuarter(key, kind, values) {
    check(!incoming[key], '存在重复的报表')
    incoming[key] = values
    const title = {
      b: '季末余额',
      y: '年初余额',
      p: '单季利润',
      c: '单季现金流',
      yp: '利润累计',
      yc: '现金流累计',
    }[key]
    recordValues(title, kind, values, priorQuarter?.[key])
  }
  function recordValues(title, kind, values, prior, show = true) {
    for (let i = 1; i < values.length; i++) {
      const name = standard.names[kind][i]
      const different = prior && prior[i] !== values[i]
      if (different) differences.push([title, name, prior[i], values[i]])
      if (show && (different || values[i] || standard.totals[kind].includes(i)))
        review.push([title, name, values[i]])
    }
  }
  const periods = { p: new Map(), c: new Map() }
  const comparisonKey = (key) => compare && ['p', 'c', 'yp', 'yc'].includes(key)
  // Annual and prior-month values otherwise survive only in editable
  // opening fields. Save the checked amounts independently of later edits.
  const archive = {}
  function accept(key, kind, values) {
    check(!found.has(key), '存在重复的报表')
    const comparison = comparisonKey(key)
    const title = comparison ? (key.startsWith('y') ? '同期累计' : '同期单季') : labels[key]
    const prior = comparison
      ? open.comparisons?.[oldYear + '-Q' + compare]?.[key]
      : hasColumn(open, key)
        ? standard.full(kind, open[key])
        : null
    const duplicate = incoming[key] === values || incoming['y' + key] === values
    if (!duplicate || !priorQuarter) recordValues(title, kind, values, prior, !duplicate)
    if (comparison) {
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
    if (source.period === 'year' || source.period === 'prior') {
      const field = kind === 'b' ? (previousYear ? 'b' : key) : previousYear ? kind : 'y' + kind
      archive[field] = values
    }
    if (compare && key === 'b') archive.b = values
    found.add(key)
  }
  for (const sheet of sheets) {
    const h = statementHeaderIndex(sheet)
    const meta = sheet
      .slice(0, h < 0 ? 5 : h)
      .flat()
      .map(clean)
    const text = meta.join(' ')
    const index = titleOf(text)
    if (index < 0) continue
    const kind = ['b', 'p', 'c'][index],
      name = titles[index]
    check(h >= 0, name + ' 未识别到表头')
    check(!/万元|千元|百万元|亿元|美元|港元/.test(text), '请转换为人民币元后再导入')
    check(!(standard === small ? /会企0?\d/ : /会小企/).test(text), '会计制度与账套不一致')
    const info = periodInfo(text)
    const span = explicitRange(text)
    if (span) {
      if (index && previousYear && span.last === 12 && span.first !== 1 && span.first !== 10)
        throw Error('年报需覆盖完整年度，请核对实际所属期')

      ranges.add(span.from + ' 至 ' + span.to)
      if (quarter || compare)
        check(span.first === span.last - 2 || span.first === 1, '所属期未覆盖完整季度，请核对起止日期')
    }
    const taxId = clean(text).match(
      /(?:纳税人识别号|统一社会信用代码):?([a-zA-Z0-9]{15,20})(?![a-zA-Z0-9])/i,
    )?.[1]
    if (taxId) taxIds.add(taxId.toUpperCase())
    const earlierQuarter =
      !quarter &&
      !compare &&
      Number(target.slice(-2)) % 3 === 0 &&
      info.end < target &&
      info.end.slice(0, 4) === target.slice(0, 4) &&
      Number(info.end.slice(-2)) % 3 === 0
    check(
      info.end === target || earlierQuarter,
      '请提供截止 ' + target + ' 的' + name + '，实际识别为 ' + (info.end || '期间不明'),
    )
    const company = companyOf(meta)
    if (company) companies.add(company)
    const header = sheet[h].map(clean)
    const read = (column) => {
      try {
        return readColumn(
          sheet,
          h,
          kind,
          column,
          standard,
          info.end + ' ' + name + '「' + header[column] + '」',
          adjustments,
        )
      } catch (err) {
        err.edit = { sheet, col: column, kind, mismatch: err.mismatch }
        throw err
      }
    }
    const col = (regex) => header.findIndex((v) => regex.test(v))
    if (index === 0) {
      if (info.end !== target) continue
      const last = col(/^期末余额$/)
      const first = col(/^(年初|上年年?末)余额$/)
      // Comparative balance columns do not feed the opening. Keep only
      // independently verified ones, without silently accepting adjustments.
      const comparisonOnly = compare && !(jan && compare === 4)
      if (comparisonOnly || previousYear || (jan && compare)) {
        for (const [key, column] of comparisonOnly
          ? [
              ['b', last],
              ['y', first],
            ]
          : [['y', first]]) {
          if (column <= 0) continue
          const notes = []
          try {
            const amounts = readColumn(sheet, h, kind, column, standard, name, notes)
            if (!notes.length) archive[key] = amounts
          } catch {
            // Unused comparison data must not block the selected reporting period.
          }
        }
      }
      if (comparisonOnly) continue
      check(last > 0, '资产负债表缺少期末余额')
      if (quarter) recordQuarter('b', kind, read(last))
      else accept(previousYear && !jan ? 'y' : 'b', kind, read(last))
      if (!jan && !previousYear) {
        check(first > 0, '资产负债表缺少年初余额')
        if (quarter) recordQuarter('y', kind, read(first))
        else accept('y', kind, read(first))
      }
      continue
    }
    if (quarter && standard === general) {
      result.references ??= {}
      const id = target.slice(0, 4) + '-Q' + quarter
      const stored = (result.references[id] ??= {})
      for (const [key, re] of [
        [kind, /^上(期|年同期)金额$/],
        ['y' + kind, /^上年同期累计金额$/],
      ]) {
        delete stored[key]
        const index = col(re)
        if (index < 1 || !sheet.slice(h + 1).some((row) => clean(row[index]))) continue
        const notes = []
        try {
          const prior = readColumn(sheet, h, kind, index, standard, name, notes)
          if (!notes.length) stored[key] = prior
          else stored[key] = null
        } catch {
          stored[key] = null
        }
      }
    }
    const current = col(/^本(?:期|季度|季|月|年)(?:金额|发生额|数)$/)
    const ytd = col(/^本年(?:年初至报告期末|累计)(?:金额|发生额|数)?$/)
    const heading = header[current] || ''
    const month = Number(info.end.slice(-2))
    const populated = (column) => column > 0 && sheet.slice(h + 1).some((row) => clean(row[column]) !== '')
    const single =
      month % 3 === 0 &&
      !info.annual &&
      populated(current) &&
      (/季/.test(heading) || (info.quarter && /^本期/.test(heading)))
    // A quarterly or monthly column is cumulative only in the first quarter or month.
    const coversYear =
      info.ytd && (!/月/.test(heading) || month === 1) && (!/季/.test(heading) || month === 3)
    const cumulative = populated(ytd) ? ytd : coversYear ? current : -1
    if (quarter) {
      check(single || cumulative > 0, '请提供所选季度的单季或本年累计金额')
      if (single) recordQuarter(kind, kind, read(current))
      if (cumulative > 0 && (!single || cumulative !== current))
        recordQuarter('y' + kind, kind, read(cumulative))
      continue
    }
    if (compare) {
      check(single || (info.quarter && cumulative > 0), '请选择对应季度的报表，年报和月报不能作为季报导入')
      const value = single ? read(current) : null
      if (!value && cumulative > 0) {
        const old = result.comparisons?.[oldYear + '-Q' + compare]
        if (old?.[kind]) {
          delete old[kind]
          adjustments.push(name + '本次仅有累计列，将清除旧的单季金额，以免新旧数据混用。')
        }
      }
      if (value) accept(kind, kind, value)
      if (cumulative > 0) {
        const total = cumulative === current && value ? value : read(cumulative)
        accept('y' + kind, kind, total)
      }
      continue
    }
    check(info.end === target || single || (month % 3 === 0 && cumulative > 0), '请提供同一年度的季报')
    const rows = periods[kind]
    check(!rows.has(month), name + ' ' + info.end + ' 重复，请只选择一份')
    rows.set(month, {
      single: single ? () => read(current) : null,
      cumulative: cumulative > 0 ? () => read(cumulative) : null,
    })
  }
  for (const kind of ['p', 'c']) {
    const rows = periods[kind]
    if (!rows.size) continue
    const name = titles[kind === 'p' ? 1 : 2]
    const end = Number(target.slice(-2))
    const last = rows.get(end)
    check(last, '请提供截止 ' + target + ' 的' + name)
    const key = previousYear || jan ? 'l' + kind : kind
    if (previousYear && rows.size === 1 && last.single && !last.cumulative && standard === general) {
      throw Error('这份' + name + '只有第四季度金额。请选择「' + oldYear + '年四季报」，或提供完整年报。')
    }
    if (rows.size === 1 && last.cumulative) {
      accept(key, kind, last.cumulative())
      continue
    }
    check(
      end % 3 === 0 && (last.single || last.cumulative),
      name + '缺少年初至期末累计数，请选择含累计列的报表',
    )
    // An explicit cumulative column can bridge earlier missing quarters.
    // A single-quarter column can extend only a continuous series.
    let total, missing
    for (let q = 1; q <= end / 3; q++) {
      const row = rows.get(q * 3)
      if (!row) {
        missing ??= q
        total = undefined
        continue
      }
      const reported = row.cumulative?.()
      if (!row.single || (q > 1 && !total)) {
        total = reported
        if (reported) missing = undefined
        continue
      }
      const value = row.single()
      if (total && kind === 'c' && total[standard.end] !== value[standard.begin])
        quarterMismatch(kind, '第 ' + q + ' 季度的期初现金与上季末不符')
      total = total ? combine(kind, total, value, standard) : value
      if (reported && total.some((v, i) => v !== reported[i]))
        quarterMismatch(kind, '第 ' + q + ' 季度的本年累计与逐季汇总结果不符')
    }
    if (!total) {
      throw Error(
        '缺少导入 · ' + name + '未列本年累计金额，缺少第 ' + missing + ' 季度数据。请提供含累计金额的报表。',
      )
    }
    accept(key, kind, total)
  }
  check(companies.size <= 1, '报表的编制单位不一致')
  const [company] = companies,
    [taxId] = taxIds
  const identity = open.identity || {}
  const expected = source.taxId || identity.taxId
  check(
    taxIds.size <= 1 && (!expected || !taxId || expected === taxId),
    '纳税人识别号不一致，请核对文件和目标账套',
  )
  const aliases = [source.company, ...(source.aliases || [])].filter(Boolean).map(clean)
  const agrees = (name) =>
    !name || !company || name === company || (aliases.includes(name) && aliases.includes(company))
  check(
    agrees(identity.company) &&
      agrees(aliases[0]) &&
      [...Object.values(open.comparisons || {}), ...Object.values(open.quarters || {})].every((row) =>
        agrees(row.company),
      ),
    '编制单位不一致，请核对文件。企业更名后请在账套管理中登记曾用名。',
  )
  if (company || taxId)
    result.identity = { ...identity, ...(company ? { company } : {}), ...(taxId ? { taxId } : {}) }
  if ((compare || quarter) && company) {
    const history = compare ? (result.comparisons ??= {}) : (result.quarters ??= {})
    const id = target.slice(0, 4) + '-Q' + (compare || quarter)
    history[id] ??= {}
    history[id].company = company
  }
  if (compare && result.comparisons) {
    // Assemble last year's figures from individual comparison uploads too.
    const totals = rollForward(result.comparisons, oldYear, 4, standard)
    if (jan) {
      checkReplacement(rollForward(open.comparisons || {}, oldYear, 4, standard), totals)
      for (const k of ['p', 'c']) {
        if (!totals[k] || (!found.has(k) && !found.has('y' + k))) continue
        // A later reported cumulative already includes the quarter being imported.
        const covered = [2, 3, 4].some(
          (q) => q > compare && result.comparisons[oldYear + '-Q' + q]?.['y' + k],
        )
        if (!covered) accept('l' + k, k, totals[k])
      }
    }
  }
  if (quarter && Object.keys(incoming).length) {
    saveQuarter(result, start, quarter, incoming, standard, accept)
    found.add('history')
  }
  check(found.size, '未找到对应报表，请核对文件类型、报表名称及期间')
  if (source.period && Object.keys(archive).length) {
    result.filings ??= {}
    const prior = { ...result.filings[source.period] }
    if (archive.b) delete prior.y
    result.filings[source.period] = { ...prior, ...archive }
  }
  return {
    open: result,
    found: [...new Set([...found].map((key) => (comparisonKey(key) ? 'compare' : key)))],
    company,
    taxId,
    ranges: [...ranges],
    target,
    review,
    differences,
    adjustments: [...new Set(adjustments)],
  }
}

// Editable cells point at the in-memory copy, never the original file.
// On a balance sheet the amount columns repeat on the right.
export function statementColumns(sheets, standard) {
  const columns = []
  for (const sheet of sheets) {
    const h = statementHeaderIndex(sheet)
    if (h < 0) continue
    const index = titleOf(sheet.slice(0, h).flat().join(''))
    if (index < 0) continue
    const kind = ['b', 'p', 'c'][index]
    const header = sheet[h].map(clean)
    const right = index === 0 ? header.findIndex((v, i) => i > 0 && /负债|权益/.test(v)) : 0
    for (let col = 1; col < (right || header.length); col++) {
      if (!/余额|金额|发生额|累计|数$/.test(header[col]) || (index > 0 && /^上/.test(header[col]))) continue
      const cells = [],
        match = itemMatcher(standard, kind)
      for (const row of sheet.slice(h + 1)) {
        for (const off of right > 0 ? [0, right] : [0]) {
          const name = clean(row[off])
          if (standard === general && kind === 'p' && perShare(name)) continue
          const id = match(row[off], lineNumber(header, row, off))
          if (!id && !clean(row[off + col])) continue
          cells.push({ row, off, id, col: off + col, name, subtotal: standard.totals[kind].includes(id) })
        }
      }
      const title = titles[index] + ' · ' + header[col]
      if (cells.length)
        columns.push({
          sheet,
          col,
          kind,
          title,
          cells,
          calculate: () => readColumn(sheet, h, kind, col, standard, title, [], true),
          recalculate() {
            const full = this.calculate()
            for (const cell of cells) if (cell.subtotal) cell.row[cell.col] = money(full[cell.id], false)
          },
        })
    }
  }
  return columns
}

export { clean, label, amount, titleOf, periodInfo, companyOf }
