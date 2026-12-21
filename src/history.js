import { hasColumn, money, titles } from './model.js'
import { importPeriods } from './tables.js'
import { esc, icon } from './views.js'

const kinds = ['b', 'p', 'c']

// Existing backups already contain the checked quarterly columns. Read
// them directly so replacing one statement never leaves a stale copy.
export function pastReports(open, start, standard) {
  const periods = []
  const year = Number(start.slice(0, 4))
  for (const [key, label] of importPeriods(start, standard)) {
    const data = { ...open.filings?.[key] }
    if (key.startsWith('quarter')) Object.assign(data, open.quarters?.[year + '-Q' + key.at(-1)])
    if (key.startsWith('compare')) Object.assign(data, open.comparisons?.[year - 1 + '-Q' + key.at(-1)])
    let retained = false
    if (key === 'year' && !open.filings?.year && (hasColumn(open, 'lp') || hasColumn(open, 'lc'))) {
      // Legacy annual values may have been entered manually or aggregated.
      // Do not claim that they came from an imported, checked annual file.
      retained = true
      for (const kind of ['p', 'c']) {
        if (hasColumn(open, 'l' + kind)) data[kind] = standard.full(kind, open['l' + kind])
      }
      const balance = start.endsWith('-01') ? 'b' : 'y'
      if (hasColumn(open, balance)) data.b = standard.full('b', open[balance])
    }
    if (
      key === 'prior' &&
      !open.filings?.prior &&
      !start.endsWith('-01') &&
      (hasColumn(open, 'p') || hasColumn(open, 'c'))
    ) {
      retained = true
      for (const field of ['b', 'y', 'p', 'c']) {
        const balance = field === 'b' || field === 'y'
        if (hasColumn(open, field))
          data[balance ? field : 'y' + field] = standard.full(balance ? 'b' : field, open[field])
      }
    }
    const single = key === 'year' ? '本年金额' : '本季度金额'
    const columns = {
      b: [
        ['期末余额', data.b],
        [standard.id === 'general' ? '上年年末余额' : '年初余额', data.y],
      ],
      p: [
        [single, data.p],
        ['本年累计金额', data.yp],
      ],
      c: [
        [single, data.c],
        ['本年累计金额', data.yc],
      ],
    }
    for (const kind of kinds) columns[kind] = columns[kind].filter(([, values]) => values)
    if (kinds.some((k) => columns[k].length))
      periods.push({
        key,
        label: retained ? (key === 'year' ? year - 1 + '年全年' : label) + '（期初留存）' : label,
        retained,
        columns,
      })
  }
  return periods
}

export function historyLinks(periods) {
  if (!periods.length) return ''
  return `<div class="historyLinks"><b>${icon('BookMarked', 16)} 往期报表</b>${periods
    .map(
      ({ label, key }) =>
        `<button type="button" class="btn light" data-act="past:${key}">${label}${icon('ChevronRight', 14)}</button>`,
    )
    .join('')}</div>`
}

function statementRows(standard, kind, columns) {
  const limit = kind === 'b' ? standard.total : standard.names[kind].length - 1
  const rows = []
  for (let i = 1; i <= limit; i++) {
    const total = standard.totals[kind].includes(i)
    if (kind === 'b' && (i === 1 || i === standard.liabilities))
      rows.push(
        `<tr class="sideLabel"><td colspan="${columns.length + 1}">${i === 1 ? '资产' : '负债和所有者权益'}</td></tr>`,
      )
    rows.push(
      `<tr class="${total ? 'subtotal' : ''}"><td>${standard.names[kind][i]}</td>${columns.map(([, values]) => `<td>${money(values[i])}</td>`).join('')}</tr>`,
    )
  }
  return `<table><thead><tr><th>项目</th>${columns.map(([name]) => `<th>${name}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`
}

export function showPast(periods, key, book, standard, modal) {
  let kind = 'b'
  modal(
    '往期财务报表',
    `<div class="pastHead"><select aria-label="往期报表期间">${periods.map((p) => `<option value="${p.key}" ${key === p.key ? 'selected' : ''}>${p.label}</option>`).join('')}</select><span>${esc(book.name)} · 单位：元</span></div>
    <div class="pastTabs"></div><p class="pastHint"></p><div class="pastTable" tabindex="0"></div>`,
    null,
    null,
    'pastDialog',
  )
  const root = document.querySelector('dialog.pastDialog')
  const picker = root.querySelector('select')
  const saved = pastReports(book.open, book.start, standard)
  function draw() {
    const report = periods.find((p) => p.key === picker.value)
    const original = saved.find((p) => p.key === report.key)
    const pending = JSON.stringify(original?.columns) !== JSON.stringify(report.columns)
    const { columns, retained } = report
    if (!columns[kind].length) kind = kinds.find((k) => columns[k].length)
    root.querySelector('.pastTabs').innerHTML = kinds
      .map(
        (k, i) =>
          `<button type="button" class="btn ${k === kind ? 'light' : 'plain'}" aria-pressed="${k === kind}" data-kind="${k}" ${columns[k].length ? '' : 'disabled'}>${titles[i]}</button>`,
      )
      .join('')
    root.querySelector('.pastHint').textContent =
      (pending ? '尚未保存 · ' : '') +
      (retained
        ? '按当前期初金额列示，可能包含汇总或手填数据。'
        : '按已核对的导入金额列示，含确认补列的项目。未留存的金额列不显示。')
    const table = root.querySelector('.pastTable')
    table.innerHTML = statementRows(standard, kind, columns[kind])
    table.scrollTo(0, 0)
  }
  picker.onchange = draw
  root.querySelector('.pastTabs').onclick = (event) => {
    const button = event.target.closest('button')
    if (!button || button.disabled) return
    kind = button.dataset.kind
    draw()
    root.querySelector('[aria-pressed=true]').focus()
  }
  draw()
}
