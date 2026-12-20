import { check, cents, shift, pad, titles, small, combine } from './model.js'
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
export function pdfTables(pages) {
  const sheets = []
  let current
  for (const lines of pages) {
    const h = lines.findIndex((line) =>
      /期末余额|本期金额|本年累计|本季度金额|本月金额|日期业务类别摘要金额/.test(clean(line.text)),
    )
    check(h >= 0, '未识别 PDF 表头，请检查表式、文字层及分页')
    const header = lines[h]
    if (clean(header.text).includes('日期业务类别摘要金额')) {
      const rows = ledgerRows(lines, h)
      if (!current) {
        sheets.push(rows)
        current = rows
      } else current.push(...rows.slice(1))
      continue
    }
    const bs = clean(header.text).includes('期末余额')
    const meta = lines.slice(0, h).flatMap((l) => l.parts.map((p) => clean(p.t)))
    const title = titleOf(meta.join(' '))
    const heads = header.parts.filter((p) =>
      /^(?:行次|行号|期末余额|年初余额|上年年末余额|上年末余额|(?:本|上).*(?:金额|发生额|累计数|数))$/.test(
        clean(p.t),
      ),
    )
    check(
      heads.length >= (bs ? 4 : 2) && (!bs || heads.length % 2 === 0),
      'PDF 金额列未能分离，请使用与报表对应的 Excel',
    )
    const count = bs ? heads.length / 2 : heads.length
    const split = bs
      ? center(heads[count - 1]) + (center(heads[count - 1]) - center(heads[count - 2])) / 2
      : Infinity
    const labels = heads.map((p) => clean(p.t))
    const rows = []
    const headers = [bs ? '资产' : '项目', ...labels.slice(0, count)]
    if (bs) headers.push('负债和所有者权益', ...labels.slice(count))
    const data = lines.slice(h + 1).filter((l) => l.y > header.y + header.parts[0].height * 0.85)
    for (const side of bs ? [0, 1] : [0]) {
      const group = heads.slice(side * count, (side + 1) * count)
      const section = pdfSection(data, group, side ? split : 0, side ? Infinity : split)
      for (const r of section) rows.push(side ? [...Array(count + 1).fill(''), ...r] : r)
    }
    if (
      current &&
      (title < 0 || titleOf(current[0].join(' ')) === title) &&
      current[1].join('|') === headers.join('|')
    ) {
      check(title < 0 || meta.join('') === current[0].join(''), '同类报表的期间或单位不同，请分开导入')
      current.push(...rows)
    } else {
      check(title >= 0, '缺少 PDF 报表名称')
      current = [meta, headers, ...rows]
      sheets.push(current)
    }
  }
  return sheets
}
function periodInfo(text) {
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

function readColumn(sheet, h, kind, col, s) {
  const bs = kind === 'b',
    headers = sheet[h].map(clean)
  const right = bs ? headers.findIndex((v, i) => i > 0 && /负债|权益/.test(v)) : 0
  check(!bs || right > 0, '资产负债表应左右排列')
  const all = {},
    source = s.names[kind],
    seen = new Set()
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
  for (const i of s.totals[kind]) {
    if (seen.has(i)) check(full[i] === all[i], source[i] + '与明细合计不符，请核对金额和列序')
  }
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
    review = []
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
    if (index < 0 || ((previousYear || compare) && index === 0)) continue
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
    const company = meta
      .find((v) => v.startsWith('编制单位:'))
      ?.slice(5)
      ?.split(/\d{4}年|单位:/)[0]
    if (company) companies.add(company)
    const header = sheet[h].map(clean)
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
      const value = readColumn(sheet, h, kind, current, standard)
      quarters[kind].set(q, { value, reported: ytd > 0 ? readColumn(sheet, h, kind, ytd, standard) : null })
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
      check(column > 0, name + ' 缺少' + (index ? '本年累计金额。请勿将单季数当作累计数' : '期末或年初余额'))
      accept(key, kind, readColumn(sheet, h, kind, column, standard))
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
  check(found.size, '未找到对应报表，请核对文件类型、报表名称及期间')
  check(companies.size <= 1, '报表的编制单位不一致')
  return {
    open: result,
    found: compare ? ['compare'] : [...found],
    company: [...companies][0],
    target,
    review,
  }
}
