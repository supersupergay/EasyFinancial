import {
  LayoutDashboard,
  ArrowRightLeft,
  BookOpen,
  ChartColumn,
  Scale,
  Settings,
  Database,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Building2,
  Check,
  Plus,
  Download,
  Upload,
  CircleHelp,
  Wallet,
  TrendingUp,
  TrendingDown,
  ChartPie,
  CalendarDays,
  FileSpreadsheet,
  Printer,
  Search,
  Trash2,
  Pencil,
  X,
  Menu,
  ShieldCheck,
  CircleCheck,
  TriangleAlert,
  ReceiptText,
  HardDrive,
  Info,
  Landmark,
  BookMarked,
  FileText,
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  CloudOff,
  Layers,
  Save,
  BriefcaseBusiness,
} from 'lucide'
import { money, direction, accounts, totals, schema } from './model.js'
const icons = {
  LayoutDashboard,
  ArrowRightLeft,
  BookOpen,
  ChartColumn,
  Scale,
  Settings,
  Database,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Building2,
  Check,
  Plus,
  Download,
  Upload,
  CircleHelp,
  Wallet,
  TrendingUp,
  TrendingDown,
  ChartPie,
  CalendarDays,
  FileSpreadsheet,
  Printer,
  Search,
  Trash2,
  Pencil,
  X,
  Menu,
  ShieldCheck,
  CircleCheck,
  TriangleAlert,
  ReceiptText,
  HardDrive,
  Info,
  Landmark,
  BookMarked,
  FileText,
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  CloudOff,
  Layers,
  Save,
  BriefcaseBusiness,
}
export const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const icon = (name, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[
    name
  ][2]
    .map(
      ([t, attrs]) =>
        '<' +
        t +
        ' ' +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>',
    )
    .join('')}</svg>`
export const btn = (action, label, ico, cls = '', title = '') =>
  `<button type="button" class="btn ${cls}" data-act="${action}" ${title ? 'aria-label="' + title + '" title="' + title + '"' : ''}>${ico ? icon(ico, 17) : ''}${label}</button>`
export const empty = (text, action = '') =>
  `<div class="empty">${icon('BookOpen', 29)}<span>${text}</span>${action}</div>`
export const mark = `<svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><defs><linearGradient id="logo" x2=".7" y2="1"><stop stop-color="#538aff"/><stop offset="1" stop-color="#1a54e8"/></linearGradient></defs><rect width="36" height="36" rx="10" fill="url(#logo)"/><path d="M8 18l5-3v12H8z" fill="#bcd9ff"/><path d="M15.5 13.5l5-3v16.5h-5z" fill="#e1edff"/><path d="M23 9l5-3v21h-5z" fill="white"/></svg>`
export const monthLabel = (m) => m.slice(0, 4) + '年' + m.slice(5) + '月'
const palette = ['#3269f6', '#19b69a', '#ffa447', '#8c72ef', '#54bdf2', '#8c9ab8']
const metrics = [
  ['本月收入', 'TrendingUp', '#3269f6', (r) => r.income, '本月实际流入的现金，含筹资及投资收款'],
  ['本月支出', 'TrendingDown', '#f38b31', (r) => r.out, '本月实际流出的现金，含筹资及投资付款'],
  ['净利润', 'ChartColumn', '#0caf92', (r) => r.net, '本月利润表净利润'],
  ['货币资金', 'Wallet', '#8960ec', (r) => r.b[1], '期末资产负债表第 1 行'],
]
function points(values, x, y, w, h, scale) {
  const min = scale ? scale[0] : Math.min(...values),
    max = scale ? scale[1] : Math.max(...values)
  return values.map((v, i) => [
    x + (w * i) / (values.length - 1 || 1),
    y + h - ((v - min) / (max - min || 1)) * h,
  ])
}
// 分段三次曲线，控制点保持在端点区间内。
function path(pts) {
  return pts
    .map(([x, y], i) => {
      if (!i) return 'M' + x + ' ' + y
      const [px, py] = pts[i - 1],
        dx = (x - px) * 0.4
      return 'C' + (px + dx) + ' ' + py + ' ' + (x - dx) + ' ' + y + ' ' + x + ' ' + y
    })
    .join(' ')
}
function series(id, color, pts, bottom, mini = false) {
  const d = path(pts)
  return `<defs><linearGradient id="area${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${color}" stop-opacity="${mini ? 0.19 : 0.14}"/><stop offset="1" stop-color="${color}" stop-opacity="0.005"/></linearGradient></defs>
    <path d="${d} L${pts.at(-1)[0]} ${bottom} H${pts[0][0]} Z" fill="url(#area${id})"/>
    <path d="${d}" stroke="${color}" fill="none" stroke-linecap="round" stroke-width="${mini ? 2 : 2.7}" vector-effect="non-scaling-stroke"/>
    ${mini ? '' : pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="white" stroke="${color}" stroke-width="2.2"/>`).join('')}`
}
const periodNames = { month: '本月', quarter: '本季度', year: '全年' }
export function cards(r) {
  const span = periodNames[r.mode]
  const comparison = { month: '上月', quarter: '上季度', year: '上年' }[r.mode]
  return (
    '<section class="cards">' +
    metrics
      .map(([label, ico, color, get, tip], i) => {
        const v = get(r),
          prev = r.previous ? get(r.previous) : 0
        const pct = prev ? ((v - prev) / Math.abs(prev)) * 100 : null
        const good = i === 1 ? pct < 0 : pct > 0
        const bad = i === 1 ? pct > 0 : pct < 0
        const data = (r.mode === 'month' ? r.history.slice(-10) : r.history).map(get)
        const mini = data.length > 1 ? series(i, color, points(data, 2, 3, 92, 30), 43, true) : ''
        return `<article class="panel stat" style="--accent:${color}" title="${tip.replace('本月', span)}"><div class="stat-label"><span class="symbol">${icon(ico, 19)}</span>${label.replace('本月', span)}</div>
    <strong class="${Math.abs(v) >= 1e9 ? 'long' : ''}"><span>¥</span>${money(v)}</strong>
    <div class="comparison">较${comparison} <b class="${good ? 'up' : bad ? 'down' : ''}">${pct === null ? '—' : (pct ? icon(pct > 0 ? 'ArrowUp' : 'ArrowDown', 13) : '') + Math.abs(pct).toFixed(1) + '%'}</b></div>
    <svg class="spark" viewBox="0 0 96 44" preserveAspectRatio="none">${mini}</svg></article>`
      })
      .join('') +
    '</section>'
  )
}
const dot = (c) => '<i class="dot" style="background:' + c + '"></i>'
const yuan = (n) => (n >= 1e6 ? +(n / 1e6).toFixed(2) + '万' : money(n).replace(/\.00$/, ''))
export function trend(history) {
  if (!history.some((r) => r.income || r.out)) return empty('暂无收支流水')
  const values = history.flatMap((r) => [r.income, r.out])
  const peak = Math.max(...values, 4)
  const unit = 10 ** Math.floor(Math.log10(peak / 4))
  const step = Math.ceil(peak / 4 / unit) * unit
  const width = 600,
    height = 192
  const graph = ['income', 'out']
    .map((k, i) =>
      series(
        'trend' + i,
        i ? '#ff983f' : palette[0],
        points(
          history.map((r) => r[k]),
          0,
          0,
          width,
          height,
          [0, step * 4],
        ),
        height,
      ),
    )
    .join('')
  return `<div class="plot">
  ${[0, 1, 2, 3, 4].map((i) => `<div class="axis" style="top:${i * 25}%"><span>${yuan((4 - i) * step)}</span></div>`).join('')}
  <svg viewBox="0 0 600 192" preserveAspectRatio="none">${graph}</svg>
  ${history.map(({ m, income, out }, i) => `<div tabindex="0" class="tick ${i >= history.length / 2 ? 'end' : ''}" style="left:${(i * 100) / (history.length - 1 || 1)}%;width:${95 / history.length}%"><span>${Number(m.slice(5))}月</span><div class="tooltip">${monthLabel(m)}<div>${dot(palette[0])}收入 <b>${money(income)}</b></div><div>${dot('#ff983f')}支出 <b>${money(out)}</b></div></div></div>`).join('')}
  </div>`
}
function donut(r) {
  const { accounts } = schema(r)
  if (!r.out) return empty(periodNames[r.mode] + '暂无支出')
  const group = {}
  for (const e of r.rows) {
    const cost = -direction(e) * e.amount
    if (cost <= 0) continue
    const label =
      e.amount < 0 && direction(e) > 0
        ? e.type === '自定义分录'
          ? '收入冲销'
          : e.type + '（冲销）'
        : e.type === '自定义分录'
          ? accounts[e.d]
          : e.type
    group[label] = (group[label] || 0) + cost
  }
  const list = Object.entries(group).sort((a, b) => b[1] - a[1])
  if (list.length > 5) list.push(['其他支出', list.splice(4).reduce((s, item) => s + item[1], 0)])
  let offset = 0
  const circle = list
    .map(([label, v], i) => {
      const f = (v / r.out) * 100,
        gap = list.length === 1 ? 0 : Math.min(0.52, f / 3)
      const ring = `<circle cx="100" cy="100" r="82" pathLength="100" stroke="${palette[i]}" stroke-dasharray="${f - gap} 110" transform="rotate(${offset * 3.6} 100 100)" fill="none" stroke-width="29"><title>${label} ¥${money(v)}</title></circle>`
      offset += f
      return ring
    })
    .join('')
  return `<div class="donutwrap"><div class="ring"><svg viewBox="0 0 200 200"><g transform="rotate(-90 100 100)">${circle}</g></svg><div><span>支出合计</span><b>¥${yuan(r.out)}</b></div></div>
  <div class="distribution">${list.map(([label, v], i) => `<div title="¥${money(v)}">${dot(palette[i])}<span>${label}</span><b>${((v / r.out) * 100).toFixed(1)}%</b></div>`).join('')}</div></div>`
}
export function charts(r, count) {
  return `<section class="charts"><article class="panel chart"><div class="row"><h2>收支趋势</h2><div class="key">${dot(palette[0])}收入 ${dot('#ff983f')}支出</div>
  ${r.mode === 'month' ? `<select aria-label="趋势范围" id="range"><option value="6">近 6 个月</option><option value="12" ${count === 12 ? 'selected' : ''}>近 12 个月</option></select>` : `<span class="muted">${periodNames[r.mode]} · 按月</span>`}</div>
  <div class="chartbody">${trend(r.mode === 'month' ? r.history.slice(-count) : r.history)}</div></article>
  <article class="panel chart"><div class="row"><h2>支出构成</h2><span class="muted">${periodNames[r.mode]}</span></div><div class="chartbody">${donut(r)}</div></article></section>`
}
export function ledger(rows, all = false, accountNames = accounts) {
  if (!rows.length) return empty('暂无符合条件的流水', btn('add', '新增流水', 'Plus', 'light'))
  return `<div class="scroll"><table class="table"><thead><tr><th>日期</th><th>摘要</th><th>业务类别</th><th>借方科目</th><th>贷方科目</th><th class="num">金额（元）</th>${all ? '<th>操作</th>' : ''}</tr></thead><tbody>${rows
    .map(({ e, i }) => {
      const dir = direction(e) * e.amount
      return `<tr data-act="edit:${i}"><td>${esc(e.date)}</td><td><button type="button" class="summary" title="${esc(e.desc)}">${esc(e.desc || e.type)}</button>${e.group ? '<small> · 复合</small>' : ''}${e.serial ? '<br><small>' + esc(e.serial) + '</small>' : ''}</td>
      <td><span class="tag ${dir > 0 ? 'in' : dir < 0 ? 'out' : 'non'}">${esc(e.type)}</span></td>
      <td>${esc(accountNames[e.d])}</td><td>${esc(accountNames[e.k])}</td>
      <td class="num value ${dir > 0 ? 'up' : dir < 0 ? 'down' : ''}">${dir > 0 ? '+' : ''}${money(dir || e.amount)}</td>
      ${all ? `<td>${btn('edit:' + i, '', 'Pencil', 'plain', '编辑')}${btn('delete:' + i, '', 'Trash2', 'plain red', '删除')}</td>` : ''}</tr>`
    })
    .join('')}</tbody></table></div>`
}
export function paper(f, company) {
  const { title, code, date, headers, rows } = f
  const bs = title === '资产负债表'
  return `<div class="paper ${bs ? 'bs' : ''} ${f.general ? 'general cols' + headers.length : ''}"><h3>${title}</h3><div class="code">${code}</div>
  <div class="meta"><span>编制单位：${esc(company)}</span><span>${date}</span><span>单位：元</span></div>
  <table><thead><tr>${headers.map((s) => '<th>' + s + '</th>').join('')}</tr></thead><tbody>${rows
    .map(
      (r, index) =>
        '<tr>' +
        r
          .map((v, j) => {
            const total = f.general
              ? f.bold[index][bs && j >= 3 ? 1 : 0]
              : totals[bs ? 'b' : title === '利润表' ? 'p' : 'c'].includes(r[j < 4 ? 1 : 5])
            const val = typeof v === 'number' && (f.general || j % 4 >= 2) ? money(v) : v
            return `<td class="${total ? 'total' : ''} ${String(val).length > (f.general ? 12 : 14) && typeof v === 'number' ? 'tiny' : ''}">${val}</td>`
          })
          .join('') +
        '</tr>',
    )
    .join('')}</tbody></table></div>`
}
