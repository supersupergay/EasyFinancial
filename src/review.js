import { rules } from './rules.js'
import { money } from './amounts.js'
import { esc, icon } from './views.js'
import { statementColumns } from './tables.js'

// Give each source row an immutable reference value for the life of the dialog.
export function editableCopy(file) {
  const sheets = structuredClone(file.sheets)
  const originals = new WeakMap()
  sheets.forEach((sheet, s) => sheet.forEach((row, r) => originals.set(row, file.sheets[s][r])))
  return { sheets, originals, warnings: file.warnings }
}

export function editReport(data, standard, modal, review, error) {
  const columns = statementColumns(data.sheets, standard)
  if (!columns.length) throw error || Error('没有可修改的报表项目')
  const focus = error?.edit || data.lastEdit
  let selected =
    columns.find((c) => c.sheet === focus?.sheet && c.col === focus?.col) ||
    columns.find((c) => c.kind === focus?.kind) ||
    columns[0]
  modal(
    '修改导入数据',
    `
    ${error ? `<div class="notice warn" role="alert">${icon('TriangleAlert', 17)}<span>${error.edit?.mismatch ? '<b>数据不符</b>　' : ''}${esc(error.message)}</span></div>` : ''}
    <div class="editTools">
      <select aria-label="报表金额列" id="editColumn">${columns.map((c, i) => `<option value="${i}" ${c === selected ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select>
      <input type="search" placeholder="查找项目" aria-label="查找项目" id="editSearch">
      <button type="button" class="btn light" id="recalculate">按明细重算合计</button>
    </div>
    <div id="calcDetail" class="hint"></div>
    <div class="editGrid"><table>
      <thead><tr><th>报表项目</th><th>原金额（元）</th><th>导入金额（元）</th></tr></thead>
      <tbody></tbody>
    </table></div>
    <div class="spread editFoot"><span class="hint">仅修改本次导入的副本，原文件保持不变。</span>
    <button type="button" id="resetColumn" class="btn link">恢复本列</button></div>`,
    '重新核对',
    () => review(data),
    'editReport',
  )
  const root = document.querySelector('dialog')
  const grid = root.querySelector('.editGrid')
  const search = root.querySelector('#editSearch')
  const tbody = grid.querySelector('tbody')
  const value = (v) => (typeof v === 'number' ? String(v) : (v ?? ''))
  function draw() {
    const term = search.value.trim()
    tbody.innerHTML =
      selected.cells
        .map((cell, i) => {
          const { row, off, col, subtotal, id } = cell
          const label = id ? standard.names[selected.kind][id] : row[off] || '未识别项目'
          if (term && !String(label).includes(term)) return ''
          const original = data.originals.get(row)
          const changed = value(original[col]) !== value(row[col]) || original[off] !== row[off]
          const name = id
            ? esc(label)
            : `<input data-name="${i}" value="${esc(row[off])}" aria-label="修正项目名称">`
          return `<tr class="${subtotal ? 'subtotal ' : ''}${changed ? 'edited' : ''}">
        <td>${name}</td><td>${esc(value(original[col])) || '—'}</td>
        <td><input aria-label="${esc(label)}" data-cell="${i}" inputmode="decimal" value="${esc(value(row[col]))}" placeholder="0.00"></td></tr>`
        })
        .join('') || '<tr><td colspan="3">没有匹配的项目</td></tr>'
  }
  const detail = root.querySelector('#calcDetail')
  function explain(index) {
    const cell = selected.cells[index]
    if (!cell) return
    const terms = rules[standard.id][selected.kind][cell.id]
    const line = standard.names[selected.kind][cell.id]
    const original = data.originals.get(cell.row)[cell.col]
    detail.innerHTML = '<button class="btn link" type="button" id="restoreOne">恢复本格</button>'
    detail.querySelector('button').onclick = () => {
      cell.row[cell.col] = original
      draw()
      explain(index)
    }
    if (!terms) return
    const text = document.createElement('details')
    try {
      const calculated = selected.calculate()
      const operands = terms.map(
        (n) =>
          (n < 0 ? '− ' : '＋ ') +
          standard.names[selected.kind][Math.abs(n)] +
          ' ' +
          money(calculated[Math.abs(n)]) +
          ' 元',
      )
      text.innerHTML =
        '<summary>' +
        esc(line) +
        ' · 按明细 ' +
        money(calculated[cell.id]) +
        ' 元 · 查看计算明细</summary>' +
        operands.map((v) => '<div>' + esc(v) + '</div>').join('')
    } catch (e) {
      text.textContent = e.message
    }
    detail.prepend(text)
  }
  tbody.addEventListener('focusin', ({ target }) => explain(target.dataset.cell))
  function refresh() {
    detail.replaceChildren()
    data.lastEdit = { sheet: selected.sheet, col: selected.col }
    root.querySelector('#error').textContent = ''
    draw()
    grid.scrollTop = 0
  }
  tbody.addEventListener('input', ({ target }) => {
    const { cell, name } = target.dataset
    const { row, off, col } = selected.cells[cell ?? name]
    row[name != null ? off : col] = target.value
    target.closest('tr').classList.add('edited')
    explain(cell)
  })
  root.querySelector('#editColumn').onchange = (e) => {
    selected = columns[+e.target.value]
    search.value = ''
    refresh()
  }
  search.oninput = refresh
  root.querySelector('#resetColumn').onclick = () => {
    for (const { row, col, off } of selected.cells) {
      row[col] = data.originals.get(row)[col]
      row[off] = data.originals.get(row)[off]
    }
    refresh()
  }
  root.querySelector('#recalculate').onclick = () => {
    try {
      selected.recalculate()
      search.value = ''
      refresh()
    } catch (err) {
      root.querySelector('#error').textContent = err.message
    }
  }
  refresh()
  if (error) {
    const match = selected.cells.findIndex((c) => {
      if (error.line) return c.id === error.line
      const name = c.id ? standard.names[selected.kind][c.id] : c.name
      const item = name.replace(/^(?:[一二三四五六七]、|（[一二]）)/, '').replace(/（.*$/, '')
      return (
        item &&
        error.message.includes(item) &&
        (!error.message.includes('持续经营净利润') || item === '持续经营净利润')
      )
    })
    const input = tbody.querySelector('[data-cell="' + match + '"]')
    if (input) {
      input.closest('tr').classList.add('mismatch')
      input.focus()
      input.scrollIntoView({ block: 'center' })
    }
  }
}
