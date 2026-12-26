import { check, cents, money, custom, direction, entry, validateEntry } from './model.js'
import { add, sum } from './amounts.js'
import { esc } from './views.js'

// Percentage expressed in hundredths of a percent. Round half away from zero once per invoice.
export function taxAmounts(amount, rate, inclusive = true) {
  const points = cents(rate)
  check(points >= 0 && points <= 10000, '税率请填写 0 至 100 之间的百分数')
  const divisor = BigInt(inclusive ? 10000 + points : 10000)
  const tax = Math.sign(amount) * Number((BigInt(Math.abs(amount)) * BigInt(points) + divisor / 2n) / divisor)
  return { net: inclusive ? add(amount, -tax) : amount, gross: inclusive ? amount : add(amount, tax), tax }
}
export const taxable = ['销售收款', '赊销商品', '采购商品', '采购材料', '赊购商品', '购置设备']
export function splitTax(row, standard, rate, inclusive, deductible) {
  check(taxable.includes(row.type), '此业务不支持价税拆分')
  const sale = ['销售收款', '赊销商品'].includes(row.type)
  const { gross, net, tax } = taxAmounts(row.amount, rate, inclusive)
  if (!tax || (!sale && !deductible)) return [{ ...row, amount: gross }]
  const account = standard.id === 'general' ? 'b43' : 'b36'
  const group = crypto.randomUUID()
  return [
    { ...row, amount: net, group },
    { ...row, group, type: custom, amount: tax, ...(sale ? { k: account } : { d: account }) },
  ]
}
export function journal(rows, standard, start) {
  check(rows.length >= 2, '复合分录至少需要两行')
  const group = crypto.randomUUID()
  const lines = rows.map((row) => {
    validateEntry(row, start, standard)
    check(row.date === rows[0].date, '同一凭证日期必须一致')
    return { ...row, group }
  })
  // Each line assigns a debit and credit to the same amount by construction.
  sum(...lines.map((r) => r.amount))
  return lines
}
export function duplicateRows(existing, rows) {
  const key = (e) => JSON.stringify([e.date, e.desc, e.amount, e.d, e.k, e.cf, e.serial || ''])
  const saved = new Map(existing.map((e, i) => [key(e), i + 1])),
    batch = new Map()
  return rows.map((e, i) => {
    const k = key(e)
    const match = saved.has(k)
      ? { scope: '账套已有', number: saved.get(k), original: existing[saved.get(k) - 1] }
      : batch.has(k)
        ? { scope: '文件内重复', number: batch.get(k), original: rows[batch.get(k) - 1] }
        : null
    if (!batch.has(k)) batch.set(k, i + 1)
    return match
  })
}
export function grouped(entries, idx) {
  const group = entries[idx]?.group
  return entries.map((e, i) => ({ e, i })).filter((r) => (group ? r.e.group === group : r.i === idx))
}
export function journalDialog(modal, book, s, original, date, save) {
  const base = original[0] || entry('销售收款', date, '', 0, s)
  const opts = (pairs, id) =>
    pairs
      .map(
        ([k, v]) =>
          '<option value="' + esc(k) + '" ' + (k === id ? 'selected' : '') + '>' + esc(v) + '</option>',
      )
      .join('')
  const accounts = Object.entries(s.accounts)
  modal(
    '复合分录',
    `<div class="grid">
    <label>业务日期<input name="date" type="date" required min="${book.start}-01" value="${base.date}"></label>
    <label>银行流水号 / 单号<input name="serial" maxlength="80" value="${esc(base.serial || '')}"></label>
    <label class="wide">摘要<input name="desc" maxlength="120" value="${esc(base.desc)}"></label></div>
    <p class="hint">每行借贷等额，重复选择同一科目可实现一借多贷或多借一贷。每行独立指定现金流项目，整组保存、编辑和删除。</p>
    <div id="legs"></div><button type="button" class="btn link" id="moreLeg">＋ 添加分录</button>
    <p id="balanceLeg"></p>`,
    '保存整组',
    (form) => {
      const lines = read()
      save(journal(lines, s, book.start))
    },
    'journal',
  )
  const host = document.querySelector('#legs'),
    form = host.closest('form')
  function read() {
    const { date, desc, serial } = form.elements
    return [...host.children].map((row) => {
      const [d, k, cf] = row.querySelectorAll('select')
      const previous = row.original
      const preserve =
        previous && previous.d === d.value && previous.k === k.value && previous.cf === +cf.value
      return {
        type: preserve ? previous.type : custom,
        date: date.value,
        desc: desc.value === base.desc ? previous.desc : desc.value.trim(),
        serial: serial.value === (base.serial || '') ? previous.serial || '' : serial.value.trim(),
        amount: cents(row.querySelector('input').value),
        d: d.value,
        k: k.value,
        cf: +cf.value,
      }
    })
  }
  function total() {
    const out = form.querySelector('#balanceLeg')
    try {
      const value = sum(...read().map((e) => e.amount))
      out.textContent = '借方合计 = 贷方合计　' + money(value) + ' 元'
    } catch (e) {
      out.textContent = e.message
    }
  }
  function append(e) {
    const row = document.createElement('div')
    row.original = e
    row.className = 'leg grid'
    row.innerHTML = `<label>借方<select>${opts(accounts, e.d)}</select></label><label>贷方<select>${opts(accounts, e.k)}</select></label>
      <label>金额（元）<input required inputmode="decimal" value="${e.amount ? money(e.amount, false) : ''}"></label>
      <label>现金流项目<select></select></label><button type="button" class="btn link">移除本行</button>`
    const [d, k, cf] = row.querySelectorAll('select')
    function choose(value) {
      const dir = direction({ d: d.value, k: k.value })
      cf.innerHTML = dir
        ? opts(
            s
              .keys('c')
              .filter((n) => n !== s.begin && s.inflows.includes(n) === dir > 0)
              .map((n) => [n, s.names.c[n]]),
            value,
          )
        : '<option value="0">非现金</option>'
    }
    d.onchange = k.onchange = () => choose(+cf.value)
    choose(e.cf)
    row.querySelector('button').onclick = () => {
      row.remove()
      total()
    }
    host.append(row)
    total()
  }
  form.querySelector('#moreLeg').onclick = () => append({ ...base, amount: 0 })
  host.oninput = total
  for (const line of original.length
    ? original
    : [entry('偿还借款', date, '', 0, s), entry('支付利息', date, '', 0, s)])
    append(line)
}
