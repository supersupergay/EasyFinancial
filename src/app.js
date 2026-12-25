import {
  schema,
  quarterLabel,
  quarterAvailable,
  periodData,
  calculate,
  check,
  custom,
  direction,
  entry,
  goodMonth,
  hasColumn,
  lastDay,
  money,
  reports,
  shift,
  titles,
  validateBook,
  cents,
  pad,
} from './model.js'
import { historyLinks, pastReports, showPast } from './history.js'
import { activity, periodEnd } from './periods.js'
import { convertDialog, chosenColumns, confirmColumns, clearColumns } from './converter.js'
import { editableCopy, editReport } from './review.js'
import { importPeriods, missingReports, parseStatements } from './tables.js'
import { demo, today, thisMonth, createBook } from './demo.js'
import { icon, mark, esc, btn, monthLabel, cards, charts, ledger, paper } from './views.js'
import { download, exportForms, exportRows, readForms, importRows } from './files.js'

const $ = (sel) => document.querySelector(sel)
const root = $('#app'),
  dialog = $('dialog')
const storageKey = 'easyfinancial.v1'
const nav = [
  ['财务概览', 'LayoutDashboard'],
  ['账目流水', 'ArrowRightLeft'],
  ['期初数据', 'BookOpen'],
  ...titles.map((t, i) => [t, ['Scale', 'ChartColumn', 'ReceiptText'][i]]),
  ['账套管理', 'Layers'],
  ['数据备份', 'Database'],
]
const section = { 0: '工作台', 3: '财务报表', 6: '管理' }
const labels = {
  b: '上月末余额',
  y: '年初余额',
  p: '利润表累计',
  c: '现金流量累计',
  lp: '上年利润表',
  lc: '上年现金流量',
}
const pageSize = 20
let state,
  record,
  book,
  result,
  view,
  anchor,
  tab = 0,
  mode = 'month',
  standard,
  range = 6,
  query = '',
  filter = '',
  page = 1
let openKey = 'b',
  draft,
  dirty = false,
  notifyTimer,
  submitAction,
  localOK = true,
  conflict = false
const clone = (o) => structuredClone(o)
function toast(msg) {
  clearTimeout(notifyTimer)
  $('#toast').textContent = msg
  $('#toast').classList.add('show')
  notifyTimer = setTimeout(() => $('#toast').classList.remove('show'), 3500)
}
function fail(err) {
  const msg = err.message || String(err)
  if (dialog.open) $('#error').textContent = msg
  else toast(msg)
}
function save() {
  if (record === undefined || conflict) return
  try {
    if (localStorage.getItem(storageKey) !== record) {
      conflict = true
      return
    }
    const next = JSON.stringify(state)
    localStorage.setItem(storageKey, next)
    record = next
    localOK = true
  } catch {
    localOK = false
  }
}
function load() {
  try {
    record = localStorage.getItem(storageKey)
    if (record) {
      const saved = JSON.parse(record)
      check(
        saved.books.some((b) => b.id === saved.active),
        '账套不存在',
      )
      for (const b of saved.books) validateBook(b)
      state = saved
    }
  } catch {
    // 不用示例账套覆盖无法解析的旧数据。
    record = undefined
    localOK = false
  }
  if (!state) {
    const sample = demo('general')
    state = { active: sample.id, books: [sample] }
    if (localOK) save()
  }
  book = state.books.find((b) => b.id === state.active)
}
function update(next, message = '') {
  validateBook(next)
  const last = next.entries.reduce((m, e) => (m > e.date.slice(0, 7) ? m : e.date.slice(0, 7)), next.period)
  calculate(next, last)
  const index = state.books.findIndex((b) => b.id === next.id)
  if (index === -1) state.books.push(next)
  else state.books[index] = next
  book = next
  state.active = book.id
  save()
  dialog.close()
  render()
  if (message) toast(localOK && !conflict ? message : '仅保存在当前页面，请立即备份')
}
function resetFilters(keepPeriod = false) {
  query = ''
  filter = ''
  page = 1
  if (!keepPeriod) {
    mode = 'month'
    anchor = undefined
  }
  openKey = 'b'
  draft = null
  dirty = false
}
function leave(fn) {
  if (!dirty) return fn()
  confirmBox('放弃未保存的期初数据？', '离开后，本次对期初数据的编辑将丢失。', '放弃更改', () => {
    draft = null
    dirty = false
    fn()
  })
}
function go(n) {
  resetFilters(true)
  if (n >= 3 && n <= 5 && mode === 'quarter' && !quarterAvailable(book.start, book.period)) {
    mode = 'month'
    anchor = book.period
    toast('账套未覆盖完整季度，已显示季末月报')
  }
  tab = n
  document.body.classList.remove('menu')
  render()
  window.scrollTo(0, 0)
}
function period(m, kind = 'month') {
  check(goodMonth(m) && m >= book.start, '账期不能早于启用月 ' + book.start)
  page = 1
  mode = kind
  anchor = m
  update({ ...book, period: periodEnd(m, kind) })
}
function modal(title, content, submit, action, cls = '') {
  submitAction = action
  dialog.className = cls
  dialog.innerHTML = `<form id="modalForm"><header class="row"><h2>${title}</h2>${btn('close', '', 'X', 'plain', '关闭')}</header><div class="body">${content}<p id="error" role="alert"></p></div>
  ${submit ? `<footer>${btn('close', '取消')}<button type="submit" class="btn ${cls === 'danger' ? 'dangerBtn' : 'primary'}">${submit}</button></footer>` : ''}</form>`
  if (!dialog.open) dialog.showModal()
  dialog.querySelector('[autofocus]')?.focus()
}
function confirmBox(title, msg, ok, action) {
  modal(
    title,
    '<p>' + esc(msg) + '</p>',
    ok,
    () => {
      dialog.close()
      action()
    },
    'danger',
  )
}
const field = (label, input, wide = '') => `<label class="${wide}"><span>${label}</span>${input}</label>`
const input = (name, value = '', more = '') => `<input name="${name}" value="${esc(value)}" ${more}>`
const option = (k, v, active) =>
  `<option value="${esc(k)}" ${k === active ? 'selected' : ''}>${esc(v)}</option>`
const notice = (msg, bad = false) =>
  `<div class="notice ${bad ? 'warn' : ''}">${icon(bad ? 'TriangleAlert' : 'Info', 17)}<span>${msg}</span></div>`
function bookButton(b) {
  return `<strong>${esc(b.name)}</strong>${b.demo ? '<span class="sample">示例账套</span>' : ''}`
}
function shell() {
  const saved = localOK && !conflict
  return `<div class="shade" data-act="menu"></div><aside>
    <div class="brand">${mark}简财报</div>
    <nav>${nav.map(([s, i], n) => (section[n] ? '<small>' + section[n] + '</small>' : '') + `<button class="${tab === n ? 'active' : ''}" data-act="nav:${n}">${icon(i, 19)}${s}</button>`).join('')}<small>工具</small>
    <button data-act="pdfToExcel">${icon('FileSpreadsheet', 19)}PDF 转 XLSX</button></nav>
    <div class="offline"><div class="shield">${icon('ShieldCheck', 21)}</div><div><b>本地离线运行</b><small>仅在本机保存</small></div></div>
    </aside><div class="workspace"><header class="top">
    ${btn('menu', '', 'Menu', 'plain mobile', '菜单')}
    <button class="company" data-act="switch"><span class="building">${icon('Building2', 19)}</span>${bookButton(book)}${icon('ChevronDown', 16)}</button>
    <span class="standard">${standard.label}</span><div class="topright"><button data-act="nav:7" class="status ${saved ? '' : 'down'}">${icon(saved ? 'CircleCheck' : 'TriangleAlert', 16)}${saved ? (dirty ? '期初待保存' : '已自动保存') : '请立即备份'}</button><span></span>
      ${btn('help', '使用帮助', 'CircleHelp', 'plain help')}</div></header>
    <main>${saved ? '' : notice(conflict ? '另一个窗口已修改账套。当前页面已暂停自动保存，请备份后重新打开。' : '本地存储不可用或空间不足。请在关闭前下载备份，避免丢失。', true)}<div id="content"></div></main></div>`
}
function periodTitle() {
  const ref = tab < 2 ? anchor || book.period : book.period
  return mode === 'year'
    ? ref.slice(0, 4) + '年'
    : mode === 'quarter'
      ? quarterLabel(ref)
      : monthLabel(ref)
}
function heading(actions = '') {
  const picker =
    tab < 6 && tab !== 2
      ? `<button class="period" data-act="period">${icon('CalendarDays', 16)}${periodTitle()}${icon('ChevronDown', 14)}</button>`
      : ''
  const switches =
    tab < 2
      ? `<div class="granularity" role="group" aria-label="查看范围">${[
          ['month', '按月'],
          ['quarter', '按季'],
          ['year', '按年'],
        ]
          .map(
            ([k, text]) =>
              `<button type="button" aria-pressed="${mode === k}" data-act="span:${k}">${text}</button>`,
          )
          .join('')}</div>`
      : ''
  return `<div class="heading"><div class="row"><h1>${nav[tab][0]}</h1>${picker}${switches}</div><div class="actions">${actions}</div></div>`
}
function partialNotice() {
  if (!view.partial) return ''
  return (
    '<div class="partialNotice">' +
    notice(
      `账套于 ${monthLabel(book.start)} 启用，收支、净利润和流水仅统计启用后至 ${monthLabel(view.to)} 的记录。期末货币资金包含期初余额。${mode === 'quarter' ? '季报需覆盖完整季度。' : '年报另计已录入的期初累计数。'}`,
    ) +
    '</div>'
  )
}
function sortedRows() {
  return book.entries
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.date.slice(0, 7) >= view.from && e.date.slice(0, 7) <= view.to)
    .sort((a, b) => b.e.date.localeCompare(a.e.date) || b.i - a.i)
}
const addBtn = () => btn('add', '新增流水', 'Plus', 'primary')
function dashboard() {
  return (
    heading(btn('export', '导出报表', 'Download') + addBtn()) +
    (result.issues.length
      ? notice(
          esc(result.issues[0]) +
            (result.issues.length > 1
              ? `（另有 ${result.issues.length - 1} 项问题，请在财务报表页查看全部）`
              : '') +
            '，请检查期初数据和账目流水。',
          true,
        )
      : '') +
    partialNotice() +
    cards(view) +
    charts(view, range) +
    `<section class="panel"><div class="paneltitle row"><h2>最近流水</h2>${btn('nav:1', '查看全部 ' + icon('ArrowRight', 15), '', 'link')}</div>${ledger(sortedRows().slice(0, 5), false, standard.accounts)}</section>`
  )
}
function transactions() {
  return (
    heading(btn('import', '导入流水', 'Upload') + btn('rows', '导出流水', 'Download') + addBtn()) +
    partialNotice() +
    `<section class="panel"><div class="filters"><label class="search">${icon('Search', 17)}<input id="query" placeholder="搜索摘要、类别或科目" value="${esc(query)}"></label>
    <select id="filter" aria-label="筛选流水">${['全部流水', '收入', '支出', '非现金'].map((s, i) => option(i, s, +filter)).join('')}</select><div id="count"></div></div><div id="records"></div></section>
    <p class="hint">金额按现金流入（+）和流出（−）显示。非现金业务显示分录金额，点击流水可编辑。</p>`
  )
}
function refreshRows() {
  const rows = sortedRows().filter(({ e }) => {
    const flow = direction(e) * e.amount
    return (
      (!+filter || +filter === (flow > 0 ? 1 : flow < 0 ? 2 : 3)) &&
      [e.desc, e.type, standard.accounts[e.d], standard.accounts[e.k]].some((s) =>
        s.toLowerCase().includes(query.trim().toLowerCase()),
      )
    )
  })
  const pages = Math.ceil(rows.length / pageSize)
  page = Math.min(page, pages || 1)
  $('#count').textContent = '共 ' + rows.length + ' 笔'
  $('#records').innerHTML =
    ledger(rows.slice((page - 1) * pageSize, page * pageSize), true, standard.accounts) +
    (pages > 1
      ? `<div class="pages">${btn('page:-1', '', 'ChevronLeft', '', '上一页')}${page} / ${pages}${btn('page:1', '', 'ChevronRight', '', '下一页')}</div>`
      : '')
}
function changePeriod(year = +book.period.slice(0, 4)) {
  modal(
    '选择会计期间',
    `<div class="year row">${btn('year:' + (year - 1), '', 'ChevronLeft', 'plain', '上一年')}<b>${year} 年</b>${btn('year:' + (year + 1), '', 'ChevronRight', 'plain', '下一年')}</div>
  <button type="button" class="btn fullYear ${mode === 'year' && book.period === year + '-12' ? 'primary' : 'light'}" data-act="annual:${year}" ${year + '-12' < book.start ? 'disabled' : ''}>${year} 年全年</button>
  <p class="hint">${tab < 2 ? '按自然季度或全年查看启用后的记录。' : '季报按自然季度汇总，需从季初或更早月份启用。'}</p><div class="quarters">${[
    1, 2, 3, 4,
  ]
    .map((q) => {
      const m = year + '-' + pad(q * 3)
      return `<button type="button" class="btn ${mode === 'quarter' && book.period === m ? 'primary' : 'light'}" data-act="quarter:${m}" ${(tab < 2 ? m >= book.start : quarterAvailable(book.start, m)) ? '' : 'disabled'}>第${q}季度</button>`
    })
    .join('')}</div>
  <div class="months">${Array.from({ length: 12 }, (_, i) => {
    const m = year + '-' + pad(i + 1)
    return `<button type="button" data-act="month:${m}" class="btn ${mode === 'month' && m === book.period ? 'primary' : 'plain'}" ${m < book.start ? 'disabled' : ''}>${i + 1} 月</button>`
  }).join(
    '',
  )}</div><div class="row"><span class="muted">启用于 ${monthLabel(book.start)}</span>${btn('month:' + thisMonth, '回到本月', '', 'link')}</div>`,
  )
}
function editEntry(i) {
  const {
    accounts,
    templates,
    keys,
    inflows,
    names: { c: C },
  } = standard
  const templateList = Object.keys(templates)
  const old = book.entries[i]
  const e =
    old ||
    entry(
      '销售收款',
      thisMonth >= view.from && thisMonth <= view.to ? today : book.period + '-' + lastDay(book.period),
      '',
      0,
      standard,
    )
  const groups = ['收款', '付款', '非现金']
    .map(
      (s, j) =>
        '<optgroup label="' +
        s +
        '">' +
        templateList
          .filter((t) => direction(entry(t, null, null, 0, standard)) === [1, -1, 0][j])
          .map((t) => option(t, t, e.type))
          .join('') +
        '</optgroup>',
    )
    .join('')
  const accountSelect = (k, active) =>
    '<select name="' +
    k +
    '">' +
    ['b', 'p']
      .map(
        (t, i) =>
          '<optgroup label="' +
          titles[i] +
          '">' +
          Object.entries(accounts)
            .filter(([id]) => id.startsWith(t))
            .map(([id, s]) => option(id, s, active))
            .join('') +
          '</optgroup>',
      )
      .join('') +
    '</select>'
  modal(
    old ? '编辑流水' : '新增流水',
    `<div class="grid">
    ${field('业务日期', input('date', e.date, 'type="date" min="' + book.start + '-01" required'))}
    ${field('业务类别', '<select name="type">' + groups + option(custom, custom, e.type) + '</select>')}
    ${field('金额（元）', input('amount', old ? money(e.amount, false) : '', 'inputmode="decimal" placeholder="0.00" required autofocus'), 'wide')}
    ${field('摘要', input('desc', e.desc, 'placeholder="简述本笔业务（选填）" maxlength="120"'), 'wide')}
    ${field('借方科目', accountSelect('d', e.d))}${field('贷方科目', accountSelect('k', e.k))}
    ${field('现金流量项目', '<select name="cf"></select>', 'wide')}</div>
    <p class="hint">金额填正数，红字冲销填负数。含税业务请使用自定义分录拆分价款与税额，存货销售另记结转成本。</p>`,
    '保存流水',
    (form) => {
      const data = form.elements
      const row = entry(
        data.type.value,
        data.date.value,
        data.desc.value.trim(),
        cents(data.amount.value),
        standard,
      )
      if (row.type === custom) Object.assign(row, { d: data.d.value, k: data.k.value, cf: +data.cf.value })
      const entries = book.entries.slice()
      if (old) entries[i] = row
      else entries.push(row)
      page = 1
      query = ''
      filter = ''
      anchor = row.date.slice(0, 7)
      update({ ...book, period: anchor, entries }, '流水已保存，报表已更新')
    },
  )
  const form = $('#modalForm').elements
  function onType() {
    const fixed = form.type.value !== custom
    const [d, k, cf] = templates[form.type.value] || []
    if (fixed) {
      form.d.value = d
      form.k.value = k
    }
    form.d.disabled = form.k.disabled = fixed
    onAccounts(fixed ? cf : e.cf)
  }
  function onAccounts(active) {
    const dir = direction({ d: form.d.value, k: form.k.value })
    form.cf.innerHTML = dir
      ? keys('c')
          .filter((n) => n !== standard.begin && inflows.includes(n) === dir > 0)
          .map((n) => option(n, n + ' · ' + C[n], active))
          .join('')
      : option(0, '非现金业务', 0)
    form.cf.disabled = !dir || form.type.value !== custom
  }
  form.type.onchange = onType
  form.d.onchange = form.k.onchange = () => onAccounts(+form.cf.value)
  onType()
}
function books() {
  return (
    heading(btn('create', '新建账套', 'Plus', 'primary')) +
    `<section class="panel block"><h2>企业账套</h2>${state.books.map((b, i) => `<div class="listrow"><div><div class="row">${bookButton(b)}</div><small>${schema(b).label}　·　启用于 ${monthLabel(b.start)}　·　${b.entries.length} 笔流水</small></div><div class="actions">${b.id === book.id ? '<span class="up">当前账套</span>' : btn('select:' + i, '切换', '', 'light')}${btn('rename:' + i, '', 'Pencil', 'plain', '修改名称')}${state.books.length > 1 ? btn('remove:' + i, '', 'Trash2', 'plain red', '删除账套') : ''}</div></div>`).join('')}</section><p class="hint">各账套相互独立。首次使用请新建企业账套，填写期初数据，再录入流水。示例账套仅含虚构数据。</p>`
  )
}
function chooseBook() {
  modal(
    '切换账套',
    state.books
      .map(
        (b, i) =>
          `<button type="button" class="bookoption" data-act="select:${i}">${icon('Building2')}${bookButton(b)}${b.id === book.id ? icon('Check') : ''}</button>`,
      )
      .join('') +
      `<div class="spread">${btn('nav:6', '账套管理', 'Settings', 'plain')}${btn('create', '新建账套', 'Plus', 'primary')}</div>`,
  )
}
function editBook(i) {
  const b = state.books[i]
  modal(
    b ? '修改企业名称' : '新建账套',
    `<div class="stack">${field('企业全称', input('name', b?.name, 'placeholder="与报送时的编制单位一致" required maxlength="50" autofocus'))}
    ${!b ? field('会计制度', '<select name="standard"><option value="general">一般企业（新金融、新收入、新租赁准则）</option><option value="small">小企业会计准则</option></select>') + field('首个记账月份', input('start', shift(thisMonth, -((Number(thisMonth.slice(5)) - 1) % 3)), 'type="month" required')) + notice('默认从本季首月启用。使用上季报表建账，请选择本季首月（1、4、7 或 10 月）。会计制度和启用月份创建后固定。') : ''}</div>`,
    b ? '保存' : '创建并填写期初',
    (form) => {
      const name = form.elements.name.value.trim()
      if (b) {
        check(name, '企业名称不能为空')
        check(name.length <= 50, '请填写企业名称（最多 50 字）')
        const next = { ...b, name }
        validateBook(next)
        state.books[i] = next
        if (b.id === book.id) book = next
        save()
        dialog.close()
        render()
        toast(localOK && !conflict ? '企业名称已更新' : '仅保存在当前页面，请立即备份')
      } else {
        const next = createBook(name, form.elements.start.value, form.elements.standard.value)
        validateBook(next)
        resetFilters()
        tab = 2
        update(next)
      }
    },
  )
}
function backup() {
  return (
    heading() +
    `<section class="panel block"><h2>本机数据</h2>
    <div class="listrow"><div><b>下载当前账套备份</b><small>含 ${esc(book.name)} 的全部期初数据和 ${book.entries.length} 笔流水。</small></div>${btn('backup', '下载备份', 'Download', 'primary')}</div>
    <div class="listrow"><div><b>从备份恢复</b><small>选择简财报 JSON 备份，恢复到独立账套，保留已有数据。</small></div>${btn('restore', '恢复账套', 'Upload')}</div>
    ${notice('数据保存在当前应用或浏览器的本地存储中。更换浏览器、移动程序、清理缓存或使用隐私窗口可能导致无法读取。请定期备份，并妥善保管未加密的备份文件。')}</section>`
  )
}
function help() {
  modal(
    '使用帮助',
    `<div class="guide"><h3>1　建立账套</h3><p>点击左上方企业名称新建账套。新设企业可从零开始，已有企业请填入启用月之前的报表。年中启用需区分年初和上月末。</p>
  <h3>2　录入本期业务</h3><p>使用业务模板记账，或在自定义分录中选择借贷科目。销售收款一次确认收入和收款，已赊销的货款到账请选择应收回款。复合分录请拆成多笔。税额、折旧、成本和薪酬等需自行核算录入。</p>
  <h3>3　核对并导出</h3><p>三表随流水更新，净利润自动计入未分配利润。概览与流水可按月、季、年查看，点击日期可选择其他期间。季报按季末余额、本季发生额和年内累计分别列示，12 月可选年报。收支趋势统计实际现金流入流出，净利润采用权责发生制。一般企业可在期初余额中单列受限资金及交易性金融资产中的现金等价物。</p>
  <h3>适用范围</h3><p>一般企业采用财会〔2019〕6 号附件 2 的会企 01、02、03 表，适用于已执行新金融、新收入和新租赁准则的非金融企业。小企业采用财会〔2011〕17 号附录三表。金额以元计，暂不含附注和地区扩展表。请按当地申报要求复核科目、税费及格式。</p>
  ${notice('程序无需联网。账套保存在本机，建议每次结账后通过「数据备份」保存一份副本。')}</div>`,
  )
}
function importStatus(open) {
  const { openingCheck } = calculate({ ...book, open, entries: [] }, book.start)
  const missing = missingReports(book.start, open)
  const base = book.start.endsWith('-01') ? 'b' : 'y'
  const annual = []
  if (hasColumn(open, 'lc') && hasColumn(open, base)) {
    const difference =
      standard.full('c', open.lc)[standard.end] - standard.cash(standard.full('b', open[base]))
    if (difference) annual.push('上年末现金与资产负债表相差 ' + money(difference) + ' 元，请核对上年数据')
  }
  return { ...openingCheck, missing, annual }
}
function statusNotices({ missing, mismatches, missingCash, annual }, preview = false) {
  const differences = [...mismatches, ...annual]
  const action = preview ? '先点击「填入期初」，再' : ''
  const timing = missingCash ? '，补齐现金数据后再保存' : ''
  return (
    (missing.length
      ? `<div class="missingReports">${notice('<b>缺少导入</b>　' + missing.map(esc).join('、') + '。<br>' + action + '继续导入对应报表或手工填写' + timing + '。')}</div>`
      : '') +
    (differences.length ? notice('<b>数据不符</b>　' + differences.map(esc).join('<br>'), true) : '')
  )
}
function openSummary() {
  const { full, assets, total } = standard
  const b = full('b', draft.b)
  const status = importStatus(draft)
  const badge =
    status.mismatches.length || status.annual.length
      ? '<span class="down">' + icon('TriangleAlert', 16) + '数据不符</span>'
      : status.missing.length
        ? '<span class="pending">' + icon('Info', 16) + '待补齐</span>'
        : '<span class="up">' + icon('CircleCheck', 16) + '校验通过</span>'
  return `<div class="openingStats"><span>期初资产 <b>¥ ${money(b[assets])}</b></span><span>负债及权益 <b>¥ ${money(b[total])}</b></span>
  ${badge}</div>${statusNotices(status)}`
}
function initial() {
  const { keys, names, detail } = standard
  draft ??= clone(book.open)
  const jan = book.start.endsWith('-01')
  const list = jan ? ['b', 'lp', 'lc'] : Object.keys(labels)
  const key = openKey
  const title = (k) =>
    k === 'b' && jan ? '上年末余额' : k === 'y' && standard.id === 'general' ? '上年年末余额' : labels[k]
  const desc = key.startsWith('l')
    ? '上年全年发生额，用于本年度年报的比较栏。'
    : key === 'b'
      ? '填写上月资产负债表的期末余额。'
      : key === 'y'
        ? '填写上月资产负债表的年初余额。'
        : '填写上月报表的本年累计金额。'
  const ids = keys(key)
  const extra = standard.id === 'general' && (key === 'y' || key === 'b')
  if (extra) ids.splice(0, ids.length, 1, 73, 2, 74, ...ids.filter((n) => ![1, 2, 73, 74].includes(n)))
  const lines = ids.map((i) => {
    const label = names[key][i]
    const data = draft[key][i]
    return `<label class="openingField"><span class="lineNo">${pad(i)}</span><span class="${detail(key === 'y' ? 'b' : key.slice(-1), i) ? 'sub' : ''}">${label}</span><input inputmode="decimal" data-key="${i}" aria-label="${label}" value="${data ? money(data, false) : ''}" placeholder="0.00"></label>`
  })
  const middle = key === 'b' || key === 'y' ? ids.indexOf(standard.liabilities) : Math.ceil(lines.length / 2)
  return (
    heading(btn('uploadForms', '导入往期报表', 'Upload') + btn('saveOpen', '保存期初', 'Save', 'primary')) +
    `<section class="panel block"><div class="row"><h2>启用期间　${monthLabel(book.start)}</h2><span id="draftState" class="muted">${dirty ? '尚未保存' : '单位：元'}</span></div>
    <p class="hint">截止 ${monthLabel(shift(book.start, -1))}。新设企业可保持零余额。请按原表填入总额及其中项。可直接导入往期年报或季报。</p>
    ${historyLinks(pastReports(draft, book.start, standard))}
    <div id="openSummary">${openSummary()}</div>
    <div class="tabs">${list.map((k) => btn('openTab:' + k, title(k), '', key === k ? 'light' : 'plain')).join('')}</div>
    <p class="hint">${desc}${extra ? ' 现金口径为货币资金扣除受限款、加交易性金融资产中的现金等价物。两项明细需手填，已包含在总额内。' : ''} 金额最多两位小数，空白按零处理。</p>
    <div class="openGrid"><div>${lines.slice(0, middle).join('')}</div><div>${lines.slice(middle).join('')}</div></div>
    <div class="spread">${btn('discard', '撤销未保存修改', '', 'plain')}${btn('saveOpen', '保存期初', 'Save', 'primary')}</div></section>`
  )
}
function readDraft() {
  for (const el of document.querySelectorAll('[data-key]')) {
    try {
      // Merely viewing an untouched blank tab must not create a zero-valued column.
      if (el.value.trim() || Object.hasOwn(draft[openKey], el.dataset.key))
        draft[openKey][el.dataset.key] = cents(el.value)
    } catch (err) {
      el.focus()
      throw err
    }
  }
}
function periodOptions(long = false) {
  return (
    option('month', (long ? monthLabel(book.period) + ' · ' : '') + '月报', mode) +
    (quarterAvailable(book.start, book.period)
      ? option('quarter', (long ? quarterLabel(book.period) + ' · ' : '') + '季报', mode)
      : '') +
    (book.period.endsWith('-12')
      ? option('year', (long ? book.period.slice(0, 4) + '年 · ' : '') + '年报', mode)
      : '')
  )
}
function reportSwitch() {
  return `<select id="reportMode" aria-label="报表类型">${periodOptions()}</select>`
}
function checkIssues(kind = mode) {
  const issues = result.issues.slice()
  if (result.b[1] < 0) issues.push('期末货币资金为负，请核对期初余额及收付款')
  if (result.b[9] < 0) issues.push('期末存货为负，请核对入库和成本结转')
  if (kind === 'year' && result.lc[standard.end] !== standard.cash(result.y))
    issues.push(
      book.period.slice(0, 4) === book.start.slice(0, 4) &&
        (!hasColumn(book.open, 'lc') || !hasColumn(book.open, book.start.endsWith('-01') ? 'b' : 'y'))
        ? '缺少导入 · 请补齐上年现金流量表和上年末余额或手工填写'
        : '数据不符 · 上年现金流量表的期末余额与本年期初现金不符，请核对上年数据',
    )
  return issues
}
function statement() {
  const f = reports(result, mode)[tab - 3]
  const issues = checkIssues()
  return (
    heading(
      reportSwitch() +
        btn('printOne', '打印 / PDF', 'Printer') +
        btn('export', '导出报表', 'Download', 'primary'),
    ) +
    (issues.length ? notice(issues.map(esc).join('<br>'), true) : '') +
    `<section class="panel block"><div class="row"><span class="muted">${standard.label}　/　${mode === 'year' ? '年报' : mode === 'quarter' ? '季报' : '月报'}</span>${!issues.length ? '<span class="up row">' + icon('CircleCheck', 16) + '资产负债平衡，现金余额一致</span>' : ''}</div>
    ${standard.id === 'general' && tab > 3 && mode !== 'year' && !periodData(result, mode).comparative?.[tab === 4 ? 'p' : 'c'] ? '<p class="hint">上年同期数据暂缺，比较栏留空。季报比较数据可通过期初数据导入。</p>' : ''}
    <div class="scroll">${paper(f, book.name)}</div></section>`
  )
}
function exportDialog() {
  const formOptions = ['全部三张主表', ...titles]
  modal(
    '导出财务报表',
    `<div class="stack"><div class="row">${bookButton(book)}</div>
    ${field('报表期间', `<select name="period">${periodOptions(true)}</select>`)}
    ${field('报表范围', '<select name="scope">' + formOptions.map((v, i) => option(i, v, tab >= 3 && tab <= 5 ? tab - 2 : 0)).join('') + '</select>')}
    ${field('导出方式', `<select name="format"><option value="excel">Excel 工作簿（.xlsx）</option>${window.saveReportPdf ? '<option value="pdf">保存 PDF 文件</option>' : ''}<option value="print">打印 / 另存为 PDF</option></select>`)}
    ${notice('请确认期初、累计及比较数据已填完整，并核对各项余额。未填金额按零处理。一般企业月报、季报缺少上年同期数据时，对应比较栏留空。<br>Excel 浅蓝色金额格含公式。修改明细后，请查看「核对清单」。')}</div>`,
    '确认导出',
    async (form) => {
      const { scope, format, period } = form.elements
      const kind = period.value
      const issues = checkIssues(kind)
      check(!issues.length, issues.join('；'))
      if (tab >= 3 && tab <= 5) {
        mode = kind
        anchor = book.period
        render()
      }
      const n = +scope.value
      const forms = reports(result, kind).filter((_, i) => !n || i === n - 1)
      if (format.value !== 'excel') return print(forms, format.value === 'pdf', kind)
      await exportForms(
        forms,
        book.name,
        book.name +
          '_' +
          (kind === 'year'
            ? book.period.slice(0, 4) + '年'
            : kind === 'quarter'
              ? quarterLabel(book.period)
              : book.period) +
          '_' +
          (n ? titles[n - 1] : '财务报表'),
      )
      dialog.close()
      toast('已生成 Excel 报表')
    },
  )
}
async function print(forms, toPdf = false, kind = mode) {
  const issues = checkIssues(kind)
  check(!issues.length, issues.join('；'))
  dialog.close()
  $('#print').innerHTML = forms.map((f) => paper(f, book.name)).join('')
  if (toPdf) {
    if (await window.saveReportPdf()) toast('PDF 已保存')
  } else window.print()
}
function reviewImport(data) {
  const { period, periodLabel } = data
  let res
  try {
    res = parseStatements(data.sheets, book.start, draft, { period }, standard)
  } catch (err) {
    if (!err.edit) throw err
    return editReport(data, standard, modal, reviewImport, err)
  }
  const status = importStatus(res.open)
  const destinations = res.found.map((k) => (k === 'history' ? periodLabel : labels[k] || '同期比较'))
  modal(
    '确认导入期初',
    `
    <div class="spread reviewHeader"><p>来源单位　${esc(res.company || '未识别，请核对文件')}<br>目标账套　${esc(book.name)}<br>数据期间　${esc(periodLabel)} · ${standard.label}</p>
    <button type="button" class="btn light" id="editReport">修改数据</button></div>
    ${statusNotices(status, true)}
    ${data.warnings.map((w) => notice(esc(w), true)).join('')}
    ${
      res.differences.length
        ? `<details class="differences"><summary>数据不符 · 与已有数据有 ${res.differences.length} 项差异，查看对照</summary>
      <ul>${res.differences.map(([k, label, old, v]) => `<li>${esc(k)} · ${esc(label)}　${money(old)} → ${money(v)} 元</li>`).join('')}</ul></details>`
        : ''
    }
    ${res.adjustments.length ? notice(`<b>请核对 ${res.adjustments.length} 项拟补列金额</b><ol class="adjustments">${res.adjustments.map((v) => `<li>${esc(v)}</li>`).join('')}</ol>`, true) : ''}
    <div class="review"><table>${res.review.map(([k, label, v]) => `<tr><td>${esc(k)}</td><td>${esc(label)}</td><td>${money(v)}</td></tr>`).join('')}</table></div>
    ${notice('将更新' + esc(destinations.join('、')) + '。其余栏目保持不变。')}
    ${res.adjustments.length ? '<label class="row"><input name="confirmAdjustments" type="checkbox" required>我已核对原表，确认按提示金额补列上述项目</label>' : ''}`,
    '填入期初',
    (confirmation) => {
      check(
        !res.adjustments.length || confirmation.elements.confirmAdjustments.checked,
        '请先核对并确认补列金额',
      )
      draft = res.open
      dirty = true
      openKey = res.found.find((k) => labels[k]) || 'b'
      dialog.close()
      render()
    },
    'importReview',
  )
  $('#editReport').onclick = () => editReport(data, standard, modal, reviewImport)
}
function importDialog(kind) {
  const restore = kind === 'restore',
    flow = kind === 'import'
  const periods = importPeriods(book.start, standard)
  const content = restore
    ? '<p>备份将恢复为独立账套，当前账套不会被覆盖。</p><input type="file" name="file" accept=".json" required>'
    : flow
      ? `<p>按模板填写日期、业务类别、摘要和金额。普通类别的借贷科目和现金流量行次可以留空。支持 XLSX、UTF-8 CSV 和同列序的文字版 PDF。</p>
      ${btn('template', '下载流水模板', 'Download', 'light')}
      <input type="file" name="file" accept=".xlsx,.csv,.pdf" required>`
      : `${field('数据期间', `<select name="source">${periods.map(([key, label]) => option(key, label)).join('')}</select>`)}
      <label class="reportFiles">
        ${icon('Upload', 24)}
        <strong id="reportFileName">选择报表文件</strong>
        <span>每次选择一份 Excel（.xlsx）或文字版 PDF</span>
        <input type="file" name="file" aria-label="选择报表文件" accept=".xlsx,.pdf" required>
      </label>`
  modal(
    restore ? '恢复账套' : flow ? '导入账目流水' : '导入往期报表',
    `<div class="stack">${content}</div>`,
    '读取并核对',
    async (form) => {
      const file = form.elements.file.files[0]
      check(file && file.size <= 10 * 1024 * 1024, '请选择不超过 10 MB 的文件')
      if (restore) {
        const backup = JSON.parse(await file.text())
        check(backup.version === 1, '不支持的备份格式')
        const b = backup.book
        validateBook(b)
        b.id = crypto.randomUUID()
        modal(
          '确认恢复',
          `<p>${esc(b.name)}，启用于 ${monthLabel(b.start)}，共 ${b.entries.length} 笔流水。恢复后将切换至此账套。</p>`,
          '恢复到新账套',
          () => {
            resetFilters()
            tab = 0
            update(b, '已恢复账套')
          },
        )
      } else if (flow) {
        const rows = await importRows(file, book.start, standard)
        check(rows.length, '没有找到流水，请检查文件')
        const key = (e) => JSON.stringify([e.date, e.desc, e.amount, e.d, e.k, e.cf])
        const seen = new Set(book.entries.map(key))
        const fresh = rows.filter((e) => {
          const s = key(e)
          if (seen.has(s)) return false
          seen.add(s)
          return true
        })
        const dates = rows.map((e) => e.date).sort()
        modal(
          '确认导入流水',
          `<p>${dates[0]} 至 ${dates.at(-1)}，共 ${rows.length} 笔流水。</p>
      ${fresh.length !== rows.length ? `<label class="row"><input type="checkbox" name="dedup" checked>跳过 ${rows.length - fresh.length} 笔可能重复的流水</label>` : ''}
      <div class="hint">${rows
        .slice(0, 5)
        .map((e) => esc(e.date + '　' + e.type + '　' + money(e.amount) + ' 元'))
        .join('<br>')}</div>`,
          '确认导入',
          (f) => {
            const add = f.elements.dedup?.checked ? fresh : rows
            check(add.length, '所有流水均已存在')
            page = 1
            filter = ''
            query = ''
            anchor = add
              .map((e) => e.date)
              .sort()
              .at(-1)
              .slice(0, 7)
            update(
              {
                ...book,
                entries: book.entries.concat(add),
                period: anchor,
              },
              '成功导入 ' + add.length + ' 笔流水',
            )
          },
        )
      } else {
        const period = form.elements.source.selectedOptions[0]
        check(form.elements.file.files.length === 1, '每次只能导入一份报表文件')
        const fileData = await readForms(file, chosenColumns(form))
        if (form.elements.file.files[0] !== file) return
        if (dialog.open && form.isConnected)
          reviewImport({ ...editableCopy(fileData), period: period.value, periodLabel: period.textContent })
      }
    },
  )
  if (!flow && !restore) {
    const input = dialog.querySelector('[name=file]')
    input.addEventListener('change', () => {
      clearColumns(input.form)
      const label = dialog.querySelector('#reportFileName')
      label.textContent = input.files[0]?.name || '选择报表文件'
    })
  }
}
function render() {
  standard = schema(book)
  const target = tab < 2 ? periodEnd(anchor || book.period, mode) : book.period
  result = calculate(book, target)
  view = tab < 2 ? activity(result, mode) : null
  root.innerHTML = shell()
  $('#content').innerHTML = [
    dashboard,
    transactions,
    initial,
    statement,
    statement,
    statement,
    books,
    backup,
  ][tab]()
  if (tab === 1) refreshRows()
  $('#print').replaceChildren()
}
function act(action) {
  const [cmd, k] = action.split(':'),
    i = Number(k)
  switch (cmd) {
    case 'close':
      dialog.close()
      break
    case 'menu':
      document.body.classList.toggle('menu')
      break
    case 'nav':
      dialog.close()
      leave(() => go(i))
      break
    case 'switch':
      leave(chooseBook)
      break
    case 'select':
      resetFilters()
      tab = 0
      update(state.books[i])
      break
    case 'create':
      editBook()
      break
    case 'rename':
      editBook(i)
      break
    case 'remove': {
      const b = state.books[i]
      confirmBox(
        '删除账套？',
        '将永久删除「' + b.name + '」及其中的 ' + b.entries.length + ' 笔流水。请先确认已备份。',
        '删除账套',
        () => {
          state.books.splice(i, 1)
          update(b.id === book.id ? state.books[0] : book, '账套已删除')
        },
      )
      break
    }
    case 'pdfToExcel':
      convertDialog(dialog, modal, notice)
      break
    case 'help':
      help()
      break
    case 'period':
      changePeriod()
      break
    case 'year':
      if (i >= 1900 && i <= 2199) changePeriod(i)
      break
    case 'span':
      page = 1
      anchor = anchor || book.period
      mode = k
      render()
      break
    case 'annual':
      period(k + '-12', 'year')
      break
    case 'quarter':
      period(k, 'quarter')
      break
    case 'month':
      period(k)
      break
    case 'page':
      page = Math.max(1, page + i)
      refreshRows()
      break
    case 'add':
      editEntry()
      break
    case 'edit':
      editEntry(i)
      break
    case 'delete':
      confirmBox(
        '删除这笔流水？',
        book.entries[i].date +
          '　' +
          book.entries[i].type +
          '　' +
          money(book.entries[i].amount) +
          ' 元。删除后报表将重新计算。',
        '确认删除',
        () => update({ ...book, entries: book.entries.filter((_, n) => n !== i) }, '已删除流水'),
      )
      break
    case 'template':
      return exportRows([], '账目流水导入模板', standard)
    case 'rows':
      return exportRows(
        view.rows,
        book.name + '_' + (mode === 'month' ? book.period : periodTitle()) + '_账目流水',
        standard,
      )
    case 'past':
      showPast(pastReports(draft, book.start, standard), k, book, standard, modal)
      break
    case 'uploadForms':
      readDraft()
      importDialog(cmd)
      break
    case 'import':
    case 'restore':
      importDialog(cmd)
      break
    case 'backup':
      download(
        JSON.stringify({ version: 1, book }),
        book.name + '_' + today + '_账套备份.json',
        'application/json',
      )
      break
    case 'openTab':
      readDraft()
      openKey = k
      render()
      break
    case 'discard':
      draft = null
      dirty = false
      render()
      break
    case 'saveOpen': {
      readDraft()
      const next = { ...book, open: clone(draft) }
      const { missingCash, mismatches, missing, annual } = importStatus(next.open)
      check(!mismatches.length, '数据不符 · ' + mismatches.join('；'))
      check(!missingCash, '缺少导入 · 请先补齐' + missing.join('、') + '或手工填写')
      dirty = false
      update(
        next,
        annual.length
          ? '期初已保存，上年数据不符，请在编制年报前核对'
          : missing.length
            ? '已保存现有数据，请继续补齐往期报表'
            : '期初已保存，报表已更新',
      )
      break
    }
    case 'export':
      exportDialog()
      break
    case 'printOne':
      return print([reports(result, mode)[tab - 3]])
  }
}
document.addEventListener('click', async (e) => {
  const target = e.target.closest('[data-act]')
  if (target)
    try {
      await act(target.dataset.act)
    } catch (err) {
      fail(err)
    }
})
dialog.addEventListener('submit', async (e) => {
  e.preventDefault()
  const submit = e.submitter
  $('#error').textContent = ''
  if (submit) submit.disabled = true
  try {
    await submitAction(e.target)
  } catch (err) {
    if (!e.target.isConnected || !dialog.open) return
    if (err.columnRequest) confirmColumns(e.target, err.columnRequest)
    else fail(err)
  } finally {
    if (submit) submit.disabled = false
  }
})
root.addEventListener('input', (e) => {
  if (e.target.id === 'query') {
    query = e.target.value
    page = 1
    refreshRows()
  }
  if (e.target.dataset.key) {
    dirty = true
    $('#draftState').textContent = '尚未保存'
    if (localOK && !conflict) $('.status').innerHTML = icon('Info', 16) + '期初待保存'
    try {
      draft[openKey][e.target.dataset.key] = cents(e.target.value)
      $('#openSummary').innerHTML = openSummary()
    } catch (err) {
      $('#openSummary').innerHTML = notice(esc(err.message), true)
    }
  }
})
root.addEventListener('change', (e) => {
  const { id, value } = e.target
  if (id === 'range') {
    range = +value
    render()
  }
  if (id === 'reportMode') {
    anchor = book.period
    mode = value
    render()
  }
  if (id === 'filter') {
    filter = value
    page = 1
    refreshRows()
  }
})
window.addEventListener('beforeprint', () => {
  if (!$('#print').childElementCount) {
    if (checkIssues().length) {
      $('#print').textContent = checkIssues().join('，')
      return
    }
    if (mode === 'quarter' && !quarterAvailable(book.start, book.period)) {
      $('#print').textContent = '季报需覆盖完整季度，请选择月报。'
      return
    }
    const forms = reports(result, mode)
    const selected = tab >= 3 && tab <= 5 ? [forms[tab - 3]] : forms
    $('#print').innerHTML = selected.map((f) => paper(f, book.name)).join('')
  }
})
window.addEventListener('beforeunload', (e) => {
  if (dirty || conflict || !localOK) {
    e.preventDefault()
    e.returnValue = true
  }
})
window.addEventListener('storage', (e) => {
  if (e.key === storageKey || e.key === null) {
    conflict = true
    $('.status').innerHTML = icon('TriangleAlert') + '请立即备份'
    toast('其他窗口已修改本地数据，请备份后重新打开。')
  }
})
load()
render()
