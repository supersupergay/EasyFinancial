import { taxable, taxAmounts, splitTax, duplicateRows, journalDialog, grouped } from './journal.js'
import { requiredGaps, overview, risks, reconcile } from './integrity.js'
import { openStore, encryptBackup, decryptBackup, verifyBook } from './storage.js'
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
import { importPeriods, missingReports, parseStatements, statementColumns } from './tables.js'
import { demo, today, thisMonth, createBook } from './demo.js'
import { icon, mark, esc, btn, monthLabel, cards, charts, ledger, paper } from './views.js'
import { download, exportForms, exportRows, readForms, importRows } from './files.js'

const $ = (sel) => document.querySelector(sel)
const root = $('#app'),
  dialog = $('dialog')
let store,
  saving = 0,
  storageError = ''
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
  if (dialog.open) {
    $('#error').textContent = msg
    $('#error').scrollIntoView({ block: 'nearest' })
  }
  else toast(msg)
}
function storageFailure(err) {
  localOK = false
  conflict = err.message?.includes('其他窗口')
  storageError =
    err.name === 'QuotaExceededError'
      ? '存储空间不足'
      : err.name === 'SecurityError'
        ? '没有本地存储权限'
        : err.message || '本地存储不可用'
  if ($('.status')) {
    $('.status').textContent = '未保存 · 请备份'
    $('.status').classList.add('down')
    toast(storageError + '，请立即备份')
  }
}
function save() {
  if (!store || !localOK) return
  saving++
  store
    .save(state)
    .catch(storageFailure)
    .finally(() => {
      saving--
      if (!saving && tab === 7 && !dialog.open) render()
      if (localOK && !saving && !dirty && $('.status'))
        $('.status').innerHTML = icon('CircleCheck', 16) + '已自动保存'
    })
}
async function load() {
  try {
    store = await openStore(() => demo('general'))
    state = store.state
  } catch (err) {
    storageFailure(err)
    const sample = demo('general')
    state = { books: [sample], active: sample.id }
  }
  book = state.books.find((b) => b.id === state.active)
  render()
}
function update(next, message = '') {
  verifyBook(next)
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
  if (n >= 3 && n <= 5 && mode === 'quarter' && !quarterAvailable(book.start, result.m)) {
    mode = 'month'
    anchor = book.period
    toast('账套未覆盖完整季度，已显示所选月份的月报')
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
    <span class="standard">${standard.label}</span><div class="topright"><button data-act="nav:7" class="status ${saved ? '' : 'down'}">${icon(saved ? 'CircleCheck' : 'TriangleAlert', 16)}${saved ? (dirty ? '期初待保存' : saving ? '正在保存' : '已自动保存') : '请立即备份'}</button><span></span>
      ${btn('help', '使用帮助', 'CircleHelp', 'plain help')}</div></header>
    <main>${store?.damaged.length ? notice('已隔离 ' + store.damaged.length + ' 条损坏记录，其他账套可继续使用。' + btn('nav:7', '查看原始数据', '', 'link'), true) : ''}${saved ? '' : notice(esc(storageError) + '。当前页面未保存，请备份后重新打开。', true)}<div id="content"></div></main></div>`
}
function periodTitle() {
  const ref = result.m
  return mode === 'year' ? ref.slice(0, 4) + '年' : mode === 'quarter' ? quarterLabel(ref) : monthLabel(ref)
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
    overview(book, result, mode) +
    charts(view, range) +
    `<section class="panel"><div class="paneltitle row"><h2>最近流水</h2>${btn('nav:1', '查看全部 ' + icon('ArrowRight', 15), '', 'link')}</div>${ledger(sortedRows().slice(0, 5), false, standard.accounts)}</section>`
  )
}
function transactions() {
  return (
    heading(
      btn('import', '导入流水', 'Upload') +
        btn('rows', '导出流水', 'Download') +
        btn('compound', '复合分录') +
        addBtn(),
    ) +
    partialNotice() +
    `<section class="panel"><div class="filters"><label class="search">${icon('Search', 17)}<input id="query" placeholder="搜索摘要、单号或科目" value="${esc(query)}"></label>
    <select id="filter" aria-label="筛选流水">${['全部流水', '收入', '支出', '非现金'].map((s, i) => option(i, s, +filter)).join('')}</select><div id="count"></div></div><div id="records"></div></section>
    <p class="hint">金额按现金流入（+）和流出（−）显示。非现金业务显示分录金额，点击流水可编辑。</p>`
  )
}
function filteredRows() {
  return sortedRows().filter(({ e }) => {
    const flow = direction(e) * e.amount
    return (
      (!+filter || +filter === (flow > 0 ? 1 : flow < 0 ? 2 : 3)) &&
      [e.desc, e.serial || '', e.type, standard.accounts[e.d], standard.accounts[e.k]].some((s) =>
        s.toLowerCase().includes(query.trim().toLowerCase()),
      )
    )
  })
}
function refreshRows() {
  const rows = filteredRows()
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
  <button type="button" class="btn fullYear ${mode === 'year' && result.m === year + '-12' ? 'primary' : 'light'}" data-act="annual:${year}" ${year + '-12' < book.start ? 'disabled' : ''}>${year} 年全年</button>
  <p class="hint">${tab < 2 ? '按自然季度或全年查看启用后的记录。' : '季报按自然季度汇总，需从季初或更早月份启用。'}</p><div class="quarters">${[
    1, 2, 3, 4,
  ]
    .map((q) => {
      const m = year + '-' + pad(q * 3)
      return `<button type="button" class="btn ${mode === 'quarter' && result.m === m ? 'primary' : 'light'}" data-act="quarter:${m}" ${(tab < 2 ? m >= book.start : quarterAvailable(book.start, m)) ? '' : 'disabled'}>第${q}季度</button>`
    })
    .join('')}</div>
  <div class="months">${Array.from({ length: 12 }, (_, i) => {
    const m = year + '-' + pad(i + 1)
    return `<button type="button" data-act="month:${m}" class="btn ${mode === 'month' && m === result.m ? 'primary' : 'plain'}" ${m < book.start ? 'disabled' : ''}>${i + 1} 月</button>`
  }).join(
    '',
  )}</div><div class="row"><span class="muted">启用于 ${monthLabel(book.start)}</span>${btn('month:' + thisMonth, '回到本月', '', 'link')}</div>`,
  )
}
function putLines(i, rows) {
  const indices = new Set(grouped(book.entries, i).map((r) => r.i))
  const entries = book.entries.filter((_, n) => !indices.has(n))
  entries.splice(indices.size ? Math.min(...indices) : entries.length, 0, ...rows)
  page = 1
  query = filter = ''
  const next = rows[0].date.slice(0, 7)
  const previous = anchor
  anchor = next
  try {
    update({ ...book, period: next, entries }, '流水已保存，报表已更新')
  } catch (e) {
    anchor = previous
    throw e
  }
}
function compound(i) {
  const rows = grouped(book.entries, i).map((r) => r.e)
  journalDialog(
    modal,
    book,
    standard,
    rows,
    thisMonth >= view.from && thisMonth <= view.to ? today : result.m + '-' + lastDay(result.m),
    (lines) => putLines(i, lines),
  )
}
function editEntry(i) {
  if (book.entries[i]?.group) return compound(i)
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
      thisMonth >= view.from && thisMonth <= view.to ? today : result.m + '-' + lastDay(result.m),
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
    <div class="wide" id="vatPanel" hidden><label class="row"><input name="vat" type="checkbox">启用增值税价税拆分</label>
    <div id="taxInputs" hidden><div class="grid">${field('金额口径', '<select name="basis"><option value="gross">含税金额</option><option value="net">不含税金额</option></select>')}
    ${field('税率 / 征收率（%）', input('rate', '', 'placeholder="按实际税率填写" inputmode="decimal"'))}</div>
    <label id="deduction" class="row"><input name="deduct" type="checkbox">进项税可抵扣</label>
    <p class="hint" id="taxPreview"></p></div></div>
    ${field('银行流水号 / 单号（选填）', input('serial', e.serial || '', 'maxlength="80"'))}
    ${field('摘要', input('desc', e.desc, 'placeholder="简述本笔业务（选填）" maxlength="120"'))}
    ${field('借方科目', accountSelect('d', e.d))}${field('贷方科目', accountSelect('k', e.k))}
    ${field('现金流量项目', '<select name="cf"></select>', 'wide')}</div>
    <p class="hint">金额填正数，红字冲销填负数。未启用拆分时按原金额过账，存货销售另记结转成本。</p>`,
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
      if (data.serial.value.trim()) row.serial = data.serial.value.trim()
      const useTax = taxable.includes(row.type) && data.vat.checked
      if (useTax) check(data.rate.value.trim(), '请填写适用税率')
      putLines(
        i,
        useTax
          ? splitTax(row, standard, data.rate.value, data.basis.value === 'gross', data.deduct.checked)
          : [row],
      )
    },
    'entryEditor',
  )
  const form = $('#modalForm').elements
  function taxPreview() {
    const sale = ['销售收款', '赊销商品'].includes(form.type.value)
    $('#vatPanel').hidden = !taxable.includes(form.type.value)
    $('#taxInputs').hidden = !form.vat.checked
    $('#deduction').hidden = sale
    try {
      const { gross, net, tax } = taxAmounts(
        cents(form.amount.value),
        form.rate.value,
        form.basis.value === 'gross',
      )
      $('#taxPreview').textContent =
        '含税 ' +
        money(gross) +
        ' 元 · 不含税 ' +
        money(net) +
        ' 元 · 税额 ' +
        money(tax) +
        ' 元' +
        (!sale && !form.deduct.checked ? '（不可抵扣，计入成本）' : '')
    } catch (e) {
      $('#taxPreview').textContent = e.message
    }
  }
  $('#modalForm').addEventListener('input', taxPreview)
  function onType() {
    taxPreview()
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
    ${field('纳税人识别号（选填）', input('taxId', b?.taxId || b?.open.identity?.taxId, 'maxlength="20"'))}
    ${b ? field('确认曾用名（多个名称用逗号分隔）', input('aliases', (b.aliases || []).join('，'))) : ''}
    ${!b ? field('会计制度', '<select name="standard"><option value="general">一般企业（新金融、新收入、新租赁准则）</option><option value="small">小企业会计准则</option></select>') + field('首个记账月份', input('start', shift(thisMonth, -((Number(thisMonth.slice(5)) - 1) % 3)), 'type="month" required')) + notice('默认从本季首月启用。使用上季报表建账，请选择本季首月（1、4、7 或 10 月）。会计制度和启用月份创建后固定。') : ''}</div>`,
    b ? '保存' : '创建并填写期初',
    (form) => {
      const name = form.elements.name.value.trim()
      const taxId = form.elements.taxId.value.trim().toUpperCase()
      check(!taxId || /^[A-Z0-9]{15,20}$/.test(taxId), '请核对纳税人识别号')
      if (b) {
        check(!b.open.identity?.taxId || taxId === b.open.identity.taxId, '税号与往期报表不一致')
        check(name, '企业名称不能为空')
        check(name.length <= 50, '请填写企业名称（最多 50 字）')
        const aliases = form.elements.aliases.value
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean)
        if (b.name !== name) aliases.push(b.name)
        const next = { ...b, name, taxId, aliases: [...new Set(aliases)] }
        validateBook(next)
        state.books[i] = next
        if (b.id === book.id) book = next
        save()
        dialog.close()
        render()
        toast(localOK && !conflict ? '企业名称已更新' : '仅保存在当前页面，请立即备份')
      } else {
        const next = createBook(name, form.elements.start.value, form.elements.standard.value)
        next.taxId = taxId
        validateBook(next)
        resetFilters()
        tab = 2
        update(next)
      }
    },
  )
}
function restoreBook(source) {
  const b = clone(source)
  verifyBook(b)
  b.id = crypto.randomUUID()
  modal(
    '确认恢复',
    '<p>' +
      esc(b.name) +
      '，启用于 ' +
      monthLabel(b.start) +
      '，共 ' +
      b.entries.length +
      ' 笔流水。原账套保持不变。</p>',
    '恢复到新账套',
    () => {
      resetFilters()
      tab = 0
      update(b, '已恢复账套')
    },
  )
}
function backup() {
  return (
    heading() +
    `<section class="panel block"><h2>本机数据</h2>
    <div class="listrow"><div><b>下载当前账套备份</b><small>含 ${esc(book.name)} 的全部期初数据和 ${book.entries.length} 笔流水。</small></div><div class="actions">${btn('secure', '加密备份')}${btn('backup', '下载备份', 'Download', 'primary')}</div></div>
    <div class="listrow"><div><b>从备份恢复</b><small>选择简财报 JSON 备份，恢复到独立账套，保留已有数据。</small></div>${btn('restore', '恢复账套', 'Upload')}</div>
    ${(store?.damaged || []).map((item, i) => '<div class="listrow"><span>已隔离 · ' + esc(item.reason) + '</span>' + btn('raw:' + i, '下载原始记录') + '</div>').join('')}
    <h2>本机恢复点</h2><p class="hint">每个账套最多保留 10 份，含已删除账套。清理本机数据会一并清除，请另存外部备份。</p>
    ${(store?.history || []).map((r, i) => '<div class="listrow"><span>' + esc(r.name) + ' · ' + esc(r.why) + '<br><small>' + new Date(r.at).toLocaleString() + '</small></span>' + btn('snapshot:' + i, '恢复为新账套') + '</div>').join('') || '<p class="hint">暂无恢复点</p>'}
    ${notice('数据保存在当前应用或浏览器的本地存储中。更换浏览器、移动程序、清理缓存或使用隐私窗口可能导致无法读取。请定期备份，并妥善保管未加密的备份文件。')}</section>`
  )
}
function help() {
  modal(
    '使用帮助',
    `<div class="guide"><h3>1　建立账套</h3><p>点击左上方企业名称新建账套。新设企业可从零开始，已有企业请填入启用月之前的报表。年中启用需区分年初和上月末。</p>
  <h3>2　录入本期业务</h3><p>使用业务模板记账，或在自定义分录中选择借贷科目。销售收款一次确认收入和收款，已赊销的货款到账请选择应收回款。复合分录可在账目流水中整组录入。销售和采购可选价税拆分，请核对适用税率和抵扣资格。</p>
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
    ${draft.log?.length ? btn('trace', '查看导入记录与修改明细', 'FileText', 'link') : ''}
    <div id="openSummary">${openSummary()}</div>
    <div class="tabs">${list.map((k) => btn('openTab:' + k, title(k), '', key === k ? 'light' : 'plain')).join('')}</div>
    <p class="hint">${desc}${extra ? ' 现金口径为货币资金扣除受限款、加交易性金融资产中的现金等价物。两项明细需手填，已包含在总额内。' : ''} 金额最多两位小数，空白按零处理。</p>
    ${!hasColumn(draft, key) ? btn('zeroColumn', '确认本栏全为零', '', 'link') : ''}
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
    option('month', (long ? monthLabel(result.m) + ' · ' : '') + '月报', mode) +
    (quarterAvailable(book.start, result.m)
      ? option('quarter', (long ? quarterLabel(result.m) + ' · ' : '') + '季报', mode)
      : '') +
    (result.m.endsWith('-12')
      ? option('year', (long ? result.m.slice(0, 4) + '年 · ' : '') + '年报', mode)
      : '')
  )
}
function reportSwitch() {
  return `<select id="reportMode" aria-label="报表类型">${periodOptions()}</select>`
}
function checkIssues(kind = mode) {
  const issues = result.issues.slice()
  const gaps = requiredGaps(book, result.m, kind)
  if (gaps.length) issues.push('缺少导入 · 数据未齐，暂不能导出，请补齐 ' + gaps.join('、'))
  if (result.b[1] < 0) issues.push('期末货币资金为负，请核对期初余额及收付款')
  if (result.b[9] < 0) issues.push('期末存货为负，请核对入库和成本结转')
  if (kind === 'year' && result.lc[standard.end] !== standard.cash(result.y))
    issues.push(
      result.m.slice(0, 4) === book.start.slice(0, 4) &&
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
    risks(book, result)
      .map((n) => notice('待复核 · ' + esc(n)))
      .join('') +
    (issues.length
      ? notice(
          issues.map(esc).join('<br>') +
            (requiredGaps(book, result.m, mode).length ? btn('nav:2', '前往期初数据', '', 'link') : ''),
          true,
        )
      : '') +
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
    ${risks(book, result)
      .map((n) => notice('待复核 · ' + esc(n)))
      .join('')}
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
        anchor = result.m
        render()
      }
      const n = +scope.value
      const forms = reports(result, kind)
        .map((f) => ({ ...f, taxId: book.taxId || book.open.identity?.taxId || '' }))
        .filter((_, i) => !n || i === n - 1)
      if (format.value !== 'excel') return print(forms, format.value === 'pdf', kind)
      await exportForms(
        forms,
        book.name,
        book.name +
          '_' +
          (kind === 'year'
            ? result.m.slice(0, 4) + '年'
            : kind === 'quarter'
              ? quarterLabel(result.m)
              : result.m) +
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
    res = parseStatements(
      data.sheets,
      book.start,
      draft,
      { period, company: book.name, aliases: book.aliases, taxId: book.taxId },
      standard,
    )
  } catch (err) {
    if (!err.edit) throw err
    return editReport(data, standard, modal, reviewImport, err)
  }
  const status = importStatus(res.open)
  const notes = reconcile({ ...book, open: res.open })
  const columns = statementColumns(data.sheets, standard)
  const destinations = res.found.map((k) => (k === 'history' ? periodLabel : labels[k] || '同期比较'))
  modal(
    '确认导入期初',
    `
    <div class="spread reviewHeader"><p>来源单位　${esc(res.company || '未识别，请核对文件')}<br>目标账套　${esc(book.name)}<br>数据期间　${esc(periodLabel)} · ${standard.label}</p>
    <button type="button" class="btn light" id="editReport">修改数据</button></div>
    ${statusNotices(status, true)}
    ${notes.map((n) => notice('待复核 · ' + esc(n))).join('')}
    <p class="hint">${esc([data.filename, res.taxId, res.ranges.join('、')].filter(Boolean).join(' · '))}</p>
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
      const amounts = [],
        changes = []
      for (const column of columns)
        for (const cell of column.cells) {
          const { row, off, col } = cell,
            original = data.originals.get(row)
          amounts.push([column.title, row[off], original[col] ?? '', row[col] ?? ''])
          if (original[col] !== row[col] || original[off] !== row[off]) {
            const label = original[off] === row[off] ? row[off] : original[off] + ' → ' + row[off]
            changes.push([column.title, label, col + 1, original[col] ?? '', row[col] ?? ''])
          }
        }
      res.open.log ??= []
      res.open.log.push({
        period,
        filename: data.filename,
        at: Date.now(),
        company: res.company || '',
        taxId: res.taxId || '',
        ranges: res.ranges,
        amounts,
        changes,
        adjustments: res.adjustments,
        notes: [...notes, ...status.mismatches, ...status.annual, ...status.missing, ...data.warnings],
        values: res.review,
      })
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
      check(file && (restore || file.size <= 10 * 1024 * 1024), '请选择不超过 10 MB 的文件')
      if (restore) {
        const backup = JSON.parse(await file.text())
        if (!form.isConnected) return
        if (backup.version === 2) {
          modal(
            '解密备份',
            field('密码', input('password', '', 'type="password" required autofocus')),
            '解密',
            async (f) => {
              const data = await decryptBackup(backup, f.elements.password.value)
              if (f.isConnected) restoreBook(data.book)
            },
          )
          return
        }
        check(backup.version === 1, '不支持的备份格式')
        restoreBook(backup.book)
      } else if (flow) {
        const rows = await importRows(file, book.start, standard)
        check(rows.length, '没有找到流水，请检查文件')
        if (!form.isConnected) return
        const matches = duplicateRows(book.entries, rows)
        const desc = (e) =>
          [
            e.date,
            e.type,
            e.serial,
            e.desc,
            money(e.amount) + ' 元',
            standard.accounts[e.d] + ' / ' + standard.accounts[e.k],
          ]
            .filter(Boolean)
            .join('　')
        const repeats = matches
          .map((m, i) =>
            m
              ? `<label class="repeat"><input type="checkbox" name="include" value="${i}">
          <span>导入第 ${i + 1} 笔 · ${m.scope}第 ${m.number} 笔<br>待导入　${esc(desc(rows[i]))}<br>对照项　${esc(desc(m.original))}</span></label>`
              : '',
          )
          .join('')
        const dates = rows.map((e) => e.date).sort()
        modal(
          '确认导入流水',
          `<p>${dates[0]} 至 ${dates.at(-1)}，共 ${rows.length} 笔流水。</p>
      ${repeats ? '<p>以下疑似重复项默认跳过，勾选要保留的记录。复合分录按整组导入。</p><div class="duplicates">' + repeats + '</div>' : ''}
      <div class="hint">${rows
        .slice(0, 5)
        .map((e) => esc(e.date + '　' + e.type + '　' + money(e.amount) + ' 元'))
        .join('<br>')}</div>`,
          '确认导入',
          (f) => {
            const keep = new Set(
              [...f.querySelectorAll('[name=include]:checked')].map((el) => Number(el.value)),
            )
            const add = rows.filter((_, i) => !matches[i] || keep.has(i))
            const groups = new Set(add.map((r) => r.group).filter(Boolean))
            check(
              rows.every((r, i) => !groups.has(r.group) || !matches[i] || keep.has(i)),
              '复合分录请整组选择或跳过',
            )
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
          reviewImport({
            ...editableCopy(fileData),
            filename: file.name,
            period: period.value,
            periodLabel: period.textContent,
          })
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
  const target = periodEnd(anchor || book.period, mode)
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
      check(localOK && store && !saving, '请等待账套保存成功后再删除')
      const b = state.books[i]
      confirmBox(
        '删除账套？',
        '将删除「' +
          b.name +
          '」及其中的 ' +
          b.entries.length +
          ' 笔流水。删除前会保留本机恢复点，请先确认已备份。',
        '删除账套',
        () => {
          if (b.id === book.id) resetFilters()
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
    case 'compound':
      compound()
      break
    case 'add':
      editEntry()
      break
    case 'edit':
      editEntry(i)
      break
    case 'delete':
      confirmBox(
        book.entries[i].group
          ? '删除整组 ' + grouped(book.entries, i).length + ' 条分录？'
          : '删除这笔流水？',
        book.entries[i].date +
          '　' +
          book.entries[i].type +
          '　' +
          money(book.entries[i].amount) +
          ' 元。删除后报表将重新计算。',
        '确认删除',
        () =>
          update(
            {
              ...book,
              entries: book.entries.filter((row, n) =>
                book.entries[i].group ? row.group !== book.entries[i].group : n !== i,
              ),
            },
            '已删除流水',
          ),
      )
      break
    case 'template':
      return exportRows([], '账目流水导入模板', standard)
    case 'rows': {
      const name = book.name + '_' + (mode === 'month' ? result.m : periodTitle()) + '_账目流水'
      if (!query.trim() && !+filter) return exportRows(view.rows, name, standard)
      const selected = filteredRows().map((r) => r.e)
      modal(
        '导出账目流水',
        field(
          '导出范围',
          '<select name="scope">' +
            option('filter', '筛选结果 · ' + selected.length + ' 笔', 'filter') +
            option('all', '本期全部 · ' + view.rows.length + ' 笔') +
            '</select>',
        ) + notice('筛选导出只含匹配行，拆开的复合分录将按独立分录导出。'),
        '导出 Excel',
        async (form) => {
          const all = form.elements.scope.value === 'all'
          check(all || selected.length, '筛选结果为空')
          const set = new Set(selected)
          const partial = new Set(view.rows.filter((r) => r.group && !set.has(r)).map((r) => r.group))
          await exportRows(
            all ? view.rows : selected.map((r) => (partial.has(r.group) ? { ...r, group: '' } : r)),
            name + (all ? '' : '_筛选'),
            standard,
          )
          dialog.close()
        },
      )
      break
    }
    case 'trace':
      modal(
        '导入记录',
        draft.log
          .slice()
          .reverse()
          .map(
            (r) =>
              '<details class="integrity"><summary>' +
              esc(new Date(r.at).toLocaleString() + ' · ' + r.filename) +
              '</summary><p>' +
              esc(
                [
                  r.company,
                  r.taxId,
                  importPeriods(book.start, standard).find((a) => a[0] === r.period)?.[1],
                  ...r.ranges,
                ]
                  .filter(Boolean)
                  .join(' · '),
              ) +
              '</p>' +
              '<p>' +
              esc([...r.notes, ...r.adjustments].join('；') || '导入时表内核对通过') +
              '</p>' +
              r.changes
                .map(
                  ([title, name, col, before, after]) =>
                    '<p>' +
                    esc(title + ' · ' + name + ' 第 ' + col + ' 列：' + (before ?? '空白') + ' → ' + after) +
                    '</p>',
                )
                .join('') +
              '<details><summary>原表金额 → 修改后（补列前）</summary>' +
              (r.amounts || [])
                .map(
                  ([t, n, a, b]) =>
                    '<p>' +
                    esc(t + ' · ' + n + '　' + (a === '' ? '空白' : a) + ' → ' + (b === '' ? '空白' : b)) +
                    '</p>',
                )
                .join('') +
              '</details>' +
              '<details><summary>已核对的非零金额及合计</summary>' +
              r.values.map(([t, n, v]) => '<p>' + esc(t + ' · ' + n + '　' + money(v)) + '</p>').join('') +
              '</details></details>',
          )
          .join(''),
      )
      break
    case 'inspect':
      showPast(pastReports(book.open, book.start, standard), k, book, standard, modal)
      break
    case 'past':
      showPast(pastReports(draft, book.start, standard), k, book, standard, modal)
      break
    case 'gap':
      go(2)
      importDialog('uploadForms')
      dialog.querySelector('[name=source]').value = k
      break
    case 'uploadForms':
      readDraft()
      importDialog(cmd)
      break
    case 'import':
    case 'restore':
      importDialog(cmd)
      break
    case 'raw': {
      const raw = store.damaged[i].raw
      download(
        typeof raw === 'string' ? raw : JSON.stringify({ version: 1, book: raw }),
        '隔离记录-' + (i + 1) + '.json',
        'application/json',
      )
      break
    }
    case 'snapshot':
      return store.read(store.history[i].id).then(restoreBook)
    case 'secure':
      modal(
        '加密备份',
        '<div class="stack">' +
          field('密码（至少 8 位）', input('password', '', 'type="password" minlength="8" required')) +
          field('确认密码', input('repeat', '', 'type="password" required')) +
          notice('密码无法找回。加密仅适用于此次下载的文件。') +
          '</div>',
        '下载加密备份',
        async (form) => {
          const { password, repeat } = form.elements
          check(password.value === repeat.value, '两次密码不一致')
          const text = await encryptBackup(book, password.value)
          if (!form.isConnected) return
          download(text, book.name + '_' + today + '_加密.json', 'application/json')
          dialog.close()
        },
      )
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
    case 'zeroColumn':
      readDraft()
      check(
        Object.values(draft[openKey]).every((v) => v === 0),
        '本栏有非零金额，无法确认全零',
      )
      draft[openKey] = Object.fromEntries(standard.keys(openKey).map((i) => [i, 0]))
      dirty = true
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
      verifyBook(next)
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
    anchor = result.m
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
    if (mode === 'quarter' && !quarterAvailable(book.start, result.m)) {
      $('#print').textContent = '季报需覆盖完整季度，请选择月报。'
      return
    }
    const forms = reports(result, mode)
    const selected = tab >= 3 && tab <= 5 ? [forms[tab - 3]] : forms
    $('#print').innerHTML = selected.map((f) => paper(f, book.name)).join('')
  }
})
window.addEventListener('beforeunload', (e) => {
  if (dirty || saving || conflict || !localOK) {
    e.preventDefault()
    e.returnValue = true
  }
})
load()
