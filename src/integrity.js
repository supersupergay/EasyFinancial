import { hasColumn, money, schema, shift, titles } from './model.js'
import { missingReports, importPeriods } from './tables.js'
import { pastReports } from './history.js'
import { esc, btn } from './views.js'

// A missing comparative does not invalidate an unrelated monthly report.
export function requiredGaps(book, month, mode) {
  const { start, open } = book
  const jan = start.endsWith('-01'),
    annual = mode === 'year' && month.slice(0, 4) === start.slice(0, 4)
  const gaps = missingReports(start, open)
  const needsOpening =
    jan &&
    !hasColumn(open, 'b') &&
    (hasColumn(open, 'lp') ||
      hasColumn(open, 'lc') ||
      open.comparisons?.[shift(start, -1).slice(0, 4) + '-Q4'])
  if (jan && !annual) return needsOpening ? ['上年末资产负债表'] : []
  if (!jan && !annual) return gaps.filter((g) => !g.includes('年报'))
  return gaps
}
export function reconcile(book) {
  const { open, start } = book,
    s = schema(book),
    notes = []
  const annual = open.filings?.year,
    year = +start.slice(0, 4)
  function compare(a, b, kind, caption) {
    if (!a || !b) return
    const different = s.keys(kind).filter((i) => i <= s.total && a[i] !== b[i])
    if (!different.length) return
    const i = different[0]
    notes.push(
      caption +
        '有 ' +
        different.length +
        ' 项差异，' +
        s.names[kind][i] +
        '为 ' +
        money(a[i]) +
        ' 元，对照值 ' +
        money(b[i]) +
        ' 元',
    )
  }
  const bs = annual?.b
  compare(open.filings?.prior?.y, bs, 'b', '上月年初余额与上年末')
  compare(open.filings?.compare4?.b, bs, 'b', '四季末与全年期末')
  for (const k of ['p', 'c'])
    compare(open.comparisons?.[year - 1 + '-Q4']?.['y' + k], annual?.[k], k, '上年四季累计与年报')
  for (const [id, row] of Object.entries(open.quarters || {})) {
    compare(row.y, bs || open.filings?.prior?.y, 'b', id + ' 年初余额与上年末')
    const prior = open.comparisons?.[year - 1 + '-Q' + id.at(-1)]
    for (const k of ['p', 'c', 'yp', 'yc']) {
      const ref = open.references?.[id]?.[k]
      if (ref === null)
        notes.push(id + ' ' + (k.endsWith('p') ? '利润表' : '现金流量表') + '比较列未通过表内核对')
      else compare(ref, prior?.[k], k.slice(-1), id + ' 同期比较栏与上年季报')
    }
    if (row.b && row.c && row.c[s.end] !== s.cash(row.b))
      notes.push(id + ' 现金与货币资金口径有差异，请核对受限款与现金等价物')
  }
  if (!start.endsWith('-01') && ['p', 'b', 'y'].every((k) => hasColumn(open, k))) {
    const delta =
      s.full('b', open.b)[s.retained] - s.full('b', open.y)[s.retained] - s.full('p', open.p)[s.profit]
    if (delta)
      notes.push('未分配利润变动与累计净利润相差 ' + money(delta) + ' 元，请核实利润分配、公积提取或前期调整')
  }
  return notes
}
export function risks(book, r) {
  const notes = reconcile(book)
  const general = book.standard === 'general'
  const fixed = general ? r.b[22] : r.b[20]
  if (fixed < 0) notes.push('固定资产净额为负，请核对折旧和处置')
  const year = r.history.filter((h) => h.m.slice(0, 4) === r.m.slice(0, 4))
  if (
    year.length >= 3 &&
    year.slice(-3).every((h) => h.b[general ? 35 : 31] > 0 || h.b[general ? 49 : 42] > 0) &&
    !r.p[general ? 8 : 19]
  )
    notes.push('连续三个月有借款余额，年内未列利息费用，请核实免息或资本化情况')
  return notes
}
export function overview(book, r, mode) {
  const { open, start } = book,
    s = schema(book)
  const list = pastReports(open, start, s),
    gaps = missingReports(start, open),
    notes = risks(book, r)
  const rows = importPeriods(start, s)
    .map(([id, name]) => {
      const item = list.find((p) => p.key === id)
      const gap = gaps.find((g) => g === name || g.startsWith(name + '（'))
      if (!item && !gap) return ''
      return (
        '<tr><td>' +
        btn(item ? 'inspect:' + id : 'nav:2', name, '', 'link') +
        '</td>' +
        ['b', 'p', 'c']
          .map((k, i) => {
            const missing = gap && (gap === name || gap.includes(titles[i]))
            const mismatch =
              k !== 'p' &&
              (id === 'year'
                ? hasColumn(open, 'lc') &&
                  hasColumn(open, start.endsWith('-01') ? 'b' : 'y') &&
                  s.full('c', open.lc)[s.end] !== s.cash(s.full('b', open[start.endsWith('-01') ? 'b' : 'y']))
                : r.openingCheck.mismatches.length && !id.startsWith('compare'))
            return (
              '<td>' +
              (missing
                ? btn('gap:' + id, '缺少导入', '', 'link pending')
                : mismatch
                  ? btn('nav:2', '数据不符', '', 'link down')
                  : item?.columns[k].length
                    ? item.retained
                      ? '期初留存'
                      : '已核对'
                    : '—') +
              '</td>'
            )
          })
          .join('') +
        '</tr>'
      )
    })
    .join('')
  if (!rows && !notes.length) return ''
  const blocked = requiredGaps(book, r.m, mode)
  return (
    '<details class="panel integrity" ' +
    (blocked.length || notes.length ? 'open' : '') +
    '><summary>往期报表核对 · ' +
    (gaps.length ? '待补齐 ' + gaps.length + ' 个期间' : '查看明细') +
    '</summary>' +
    (blocked.length
      ? '<p class="down">数据不完整，暂不能导出。请补齐 ' + esc(blocked.join('、')) + '</p>'
      : '') +
    (rows
      ? '<div class="scroll"><table class="table"><thead><tr><th>数据期间</th>' +
        titles.map((t) => '<th>' + t + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows +
        '</tbody></table></div>'
      : '') +
    notes.map((n) => '<p class="pending">待复核 · ' + esc(n) + '</p>').join('') +
    '</details>'
  )
}
