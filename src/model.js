import { totalsFor, fill } from './rules.js'
import { check, money, LIMIT, add, sum, range, seq } from './amounts.js'
export { check, money, cents } from './amounts.js'
import { general, generalForms } from './general.js'
// 财会〔2011〕17 号附件。下标就是报表行次，空行和标题仅用于显示。
export const titles = ['资产负债表', '利润表', '现金流量表']
const lines = (text) => [''].concat(text.trim().split('\n'))
export const B = lines(`
货币资金
短期投资
应收票据
应收账款
预付账款
应收股利
应收利息
其他应收款
存货
其中：原材料
在产品
库存商品
周转材料
其他流动资产
流动资产合计
长期债券投资
长期股权投资
固定资产原价
减：累计折旧
固定资产账面价值
在建工程
工程物资
固定资产清理
生产性生物资产
无形资产
开发支出
长期待摊费用
其他非流动资产
非流动资产合计
资产总计
短期借款
应付票据
应付账款
预收账款
应付职工薪酬
应交税费
应付利息
应付利润
其他应付款
其他流动负债
流动负债合计
长期借款
长期应付款
递延收益
其他非流动负债
非流动负债合计
负债合计
实收资本（或股本）
资本公积
盈余公积
未分配利润
所有者权益（或股东权益）合计
负债和所有者权益（或股东权益）总计`)
export const P = lines(`
一、营业收入
减：营业成本
营业税金及附加
其中：消费税
营业税
城市维护建设税
资源税
土地增值税
城镇土地使用税、房产税、车船税、印花税
教育费附加、矿产资源补偿费、排污费
销售费用
其中：商品维修费
广告费和业务宣传费
管理费用
其中：开办费
业务招待费
研究费用
财务费用
其中：利息费用（收入以“-”号填列）
加：投资收益（损失以“-”号填列）
二、营业利润（亏损以“-”号填列）
加：营业外收入
其中：政府补助
减：营业外支出
其中：坏账损失
无法收回的长期债券投资损失
无法收回的长期股权投资损失
自然灾害等不可抗力因素造成的损失
税收滞纳金
三、利润总额（亏损总额以“-”号填列）
减：所得税费用
四、净利润（净亏损以“-”号填列）`)
export const C = lines(`
销售产成品、商品、提供劳务收到的现金
收到其他与经营活动有关的现金
购买原材料、商品、接受劳务支付的现金
支付的职工薪酬
支付的税费
支付其他与经营活动有关的现金
经营活动产生的现金流量净额
收回短期投资、长期债券投资和长期股权投资收到的现金
取得投资收益收到的现金
处置固定资产、无形资产和其他非流动资产收回的现金净额
短期投资、长期债券投资和长期股权投资支付的现金
购建固定资产、无形资产和其他非流动资产支付的现金
投资活动产生的现金流量净额
取得借款收到的现金
吸收投资者投资收到的现金
偿还借款本金支付的现金
偿还借款利息支付的现金
分配利润支付的现金
筹资活动产生的现金流量净额
四、现金净增加额
加：期初现金余额
五、期末现金余额`)
export const names = { b: B, y: B, p: P, c: C, lp: P, lc: C }
export const totals = totalsFor('small')
export const keys = (key) =>
  names[key].map((_, i) => i).filter((i) => i && !totals[key === 'y' ? 'b' : key.slice(-1)].includes(i))
export const opening = () => Object.fromEntries(Object.keys(names).map((k) => [k, {}]))
export const pad = (n) => String(n).padStart(2, '0')
export function shift(month, n) {
  const [y, m] = month.split('-').map(Number)
  const date = new Date(y, m - 1 + n, 1)
  return date.getFullYear() + '-' + pad(date.getMonth() + 1)
}
export const lastDay = (m) => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate()
export const goodMonth = (m) => typeof m === 'string' && /^(19|20|21)\d\d-(0[1-9]|1[0-2])$/.test(m)
export function full(type, values = {}) {
  return fill('small', type, names, values)
}
const parents = { b: { 10: 9, 11: 9, 12: 9, 13: 9 }, p: {} }
for (const [parent, end] of [
  [3, 10],
  [11, 13],
  [14, 17],
  [18, 19],
  [22, 23],
  [24, 29],
])
  for (const n of seq(parent + 1, end)) parents.p[n] = parent
export const detail = (key, n) => parents[key]?.[n]
export const short = (s) => s.replace(/^(?:[一二三四五]、|其中：|减：|加：)/, '').replace(/（.*$/, '')
export const accounts = Object.fromEntries(
  ['b', 'p'].flatMap((k) => keys(k).map((i) => [k + i, short(names[k][i])])),
)
export const inflows = [1, 2, 8, 9, 10, 14, 15]
const cashAccount = (id) => Number(id === 'b1' || id === 'b74')
export const direction = (e) => cashAccount(e.d) - cashAccount(e.k)
export const templates = {
  销售收款: ['b1', 'p1', 1],
  应收回款: ['b1', 'b4', 1],
  预收货款: ['b1', 'b34', 1],
  政府补助: ['b1', 'p23', 2],
  利息收入: ['b1', 'p19', 2],
  取得借款: ['b1', 'b31', 14],
  股东出资: ['b1', 'b48', 15],
  投资收益: ['b1', 'p20', 9],
  采购商品: ['b12', 'b1', 3],
  采购材料: ['b10', 'b1', 3],
  支付货款: ['b33', 'b1', 3],
  劳务成本: ['p2', 'b1', 3],
  发放工资: ['b35', 'b1', 4],
  缴纳税费: ['b36', 'b1', 5],
  办公费用: ['p14', 'b1', 6],
  房租水电: ['p14', 'b1', 6],
  销售费用: ['p11', 'b1', 6],
  广告宣传: ['p13', 'b1', 6],
  银行手续费: ['p18', 'b1', 6],
  购置设备: ['b18', 'b1', 12],
  偿还借款: ['b31', 'b1', 16],
  支付利息: ['p19', 'b1', 17],
  支付利润: ['b38', 'b1', 18],
  赊销商品: ['b4', 'p1', 0],
  赊购商品: ['b12', 'b33', 0],
  结转成本: ['p2', 'b12', 0],
  计提工资: ['p14', 'b35', 0],
  计提折旧: ['p14', 'b19', 0],
  计提税金: ['p3', 'b36', 0],
  计提所得税: ['p31', 'b36', 0],
  分配利润: ['b51', 'b38', 0],
}
export const custom = '自定义分录'
export const templateList = Object.keys(templates)
export const small = {
  id: 'small',
  label: '小企业会计准则',
  accounts,
  names,
  templates,
  keys,
  inflows,
  totals,
  full,
  detail,
  credit: (kind, i) => (kind === 'b' ? i === 19 || i >= 31 : [1, 20, 22].includes(i)),
  cash: (r) => r[1],
  assets: 30,
  liabilities: 31,
  total: 53,
  retained: 51,
  profit: 32,
  begin: 21,
  end: 22,
}
export function schema(book) {
  check(!book.standard || ['general', 'small'].includes(book.standard), '不支持的会计制度')
  return book.standard === 'general' ? general : small
}
export function entry(type, date, desc, amount, standard = small) {
  const { templates } = standard
  const [d, k, cf] = templates[type] || []
  return { type, date, desc, amount, d, k, cf }
}
export function validateEntry(e, start, standard = small) {
  const { templates, accounts, inflows, keys, begin } = standard
  const { type, date, desc, amount, d, k, cf } = e
  check(
    typeof date === 'string' &&
      goodMonth(date.slice(0, 7)) &&
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      +date.slice(8) >= 1 &&
      +date.slice(8) <= lastDay(date.slice(0, 7)) &&
      date.slice(0, 7) >= start,
    '日期无效或早于启用月份',
  )
  for (const k of ['serial', 'group'])
    if (e[k] != null) check(typeof e[k] === 'string' && e[k].length <= 80, '单号或分组无效')
  check(typeof desc === 'string' && desc.length <= 120, '摘要请控制在 120 字以内')
  check(Number.isSafeInteger(amount) && amount !== 0 && Math.abs(amount) <= LIMIT, '请填写非零金额')
  check(
    typeof d === 'string' &&
      typeof k === 'string' &&
      Object.hasOwn(accounts, d) &&
      Object.hasOwn(accounts, k) &&
      d !== k,
    '请选择不同的借贷科目',
  )
  check(
    direction(e)
      ? keys('c').includes(cf) && cf !== begin && inflows.includes(cf) === direction(e) > 0
      : cf === 0,
    '现金流项目与借贷方向不符',
  )
  check(
    type === custom ||
      (Object.hasOwn(templates, type) && templates[type].every((v, i) => v === [d, k, cf][i])),
    '流水类别与科目不符',
  )
}
export function validateBook(book) {
  const standard = schema(book)
  const { keys, names } = standard
  const { start, name, period, open, entries } = book
  check(typeof book.id === 'string' && book.id.length > 0, '账套标识无效')
  check(typeof name === 'string' && name.trim() && name.length <= 50, '请填写企业名称（最多 50 字）')
  check(goodMonth(start) && goodMonth(period) && period >= start, '账期设置无效')
  check(Array.isArray(entries), '账套数据无效')
  for (const key of Object.keys(names)) {
    check(open[key] && typeof open[key] === 'object', '缺少期初数据')
    for (const [n, v] of Object.entries(open[key]))
      check(
        keys(key).includes(+n) && String(+n) === n && Number.isSafeInteger(v) && Math.abs(v) <= LIMIT,
        '期初金额或行次无效',
      )
  }
  check(
    !book.aliases || (Array.isArray(book.aliases) && book.aliases.every((v) => typeof v === 'string')),
    '曾用名无效',
  )
  check(!book.taxId || typeof book.taxId === 'string', '税号无效')
  check(
    !open.log ||
      (Array.isArray(open.log) &&
        open.log.every(
          (r) =>
            r && ['changes', 'adjustments', 'values', 'notes', 'ranges'].every((k) => Array.isArray(r[k])),
        )),
    '导入记录无效',
  )
  const groups = new Map()
  for (const e of entries) {
    validateEntry(e, start, standard)
    if (e.group) {
      const group = groups.get(e.group) || { date: e.date, count: 0 }
      check(group.date === e.date, '复合分录不能跨日期')
      group.count++
      groups.set(e.group, group)
    }
  }
  for (const g of groups.values()) check(g.count >= 2, '复合分录缺少明细')
  function validateReport(type, values, title = '历史报表') {
    check(Array.isArray(values) && values.length === names[type].length, title + '数据格式无效')
    check(
      values.every((v) => Number.isSafeInteger(v) && Math.abs(v) <= LIMIT) &&
        standard.full(type, values).every((v, i) => v === values[i]),
      title + '数据不平衡',
    )
    if (type === 'b') check(values[standard.assets] === values[standard.total], '历史资产负债表不平衡')
  }
  for (const row of Object.values(open.references || {})) {
    for (const [key, v] of Object.entries(row)) {
      check(['p', 'yp', 'c', 'yc'].includes(key), '参考列格式无效')
      if (v !== null) validateReport(key.slice(-1), v, '参考列')
    }
  }
  if (open.identity) {
    const { company, taxId } = open.identity
    check((!company || typeof company === 'string') && (!taxId || typeof taxId === 'string'), '来源企业无效')
    check(!taxId || !book.taxId || taxId === book.taxId, '来源企业税号不一致')
  }
  for (const [period, data] of Object.entries(open.filings || {})) {
    const fields =
      period === 'year' ? ['b', 'y', 'p', 'c'] : period === 'prior' ? ['b', 'y', 'yp', 'yc'] : ['b', 'y']
    check(/^(year|prior|compare[1-4])$/.test(period), '往期报表期间无效')
    for (const [key, values] of Object.entries(data)) {
      check(fields.includes(key), '往期报表列无效')
      validateReport(key === 'y' ? 'b' : key.slice(-1), values, '往期报表')
    }
  }
  for (const [period, data] of Object.entries(open.comparisons || {})) {
    check(/^\d{4}-Q[1-4]$/.test(period), '比较期间无效')
    for (const [k, values] of Object.entries(data)) {
      if (k === 'company') {
        check(typeof values === 'string', '季报单位无效')
        continue
      }
      check(['p', 'c', 'yp', 'yc'].includes(k), '比较数据格式无效')
      validateReport(k.slice(-1), values, '比较')
    }
  }
  for (const [period, data] of Object.entries(open.quarters || {})) {
    check(
      /^\d{4}-Q[1-3]$/.test(period) &&
        period.slice(0, 4) === start.slice(0, 4) &&
        Number(period.at(-1)) * 3 < Number(start.slice(-2)),
      '历史季报期间无效',
    )
    for (const [key, values] of Object.entries(data)) {
      if (key === 'company') {
        check(typeof values === 'string', '季报单位无效')
        continue
      }
      check(['b', 'y', 'p', 'yp', 'c', 'yc'].includes(key), '历史季报数据格式无效')
      validateReport(key === 'y' ? 'b' : key.slice(-1), values)
    }
  }
}
function post(e, b, p, c, s) {
  for (const [id, amount] of [
    [e.d, e.amount],
    [e.k, -e.amount],
  ]) {
    const kind = id[0],
      i = Number(id.slice(1)),
      parent = s.detail(kind, i)
    const r = kind === 'b' ? b : p
    const delta = s.credit(kind, s === small ? parent || i : i) ? -amount : amount
    r[i] = add(r[i], delta)
    if (parent) r[parent] = add(r[parent], s === general && kind === 'p' && i === 9 ? -delta : delta)
  }
  if (e.cf) c[e.cf] = add(c[e.cf], e.amount)
}
// 仅相加可填列项目。期初现金取区间首日的余额，不逐月累加。
export function combine(k, prior, current, s) {
  return s.full(
    k,
    Object.fromEntries(
      s.keys(k).map((i) => [i, k === 'c' && i === s.begin ? prior[i] : add(prior[i], current[i])]),
    ),
  )
}
// An imported column contains its detail keys even when every amount is zero.
export const hasColumn = (open, key) => Object.keys(open[key]).length > 0

// 上月期末用于滚动，年初与本年累计用于比较列，跨年时分别重置。
export function calculate(book, until = book.period) {
  const { open, start, entries } = book
  const s = schema(book),
    { full, assets, total, begin, end, profit, retained } = s
  check(goodMonth(until) && until >= start, '请选择启用后的月份')
  const groups = new Map()
  for (const e of entries) {
    const m = e.date.slice(0, 7)
    if (!groups.has(m)) groups.set(m, [])
    groups.get(m).push(e)
  }
  let b = full('b', open.b),
    y = full('b', open.y),
    p = full('p', open.p),
    c = full('c', open.c)
  let lp = full('p', open.lp),
    lc = full('c', open.lc)
  const issues = [],
    history = []
  function balance(r, label) {
    if (r[assets] !== r[total])
      issues.push(label + '资产与负债及权益相差 ' + money(r[assets] - r[total]) + ' 元')
    if (s === general) {
      if (r[73] < 0 || r[73] > Math.max(0, r[1])) issues.push(label + '受限货币资金需在零至货币资金总额之间')
      if (r[74] < 0 || r[74] > Math.max(0, r[2]))
        issues.push(label + '现金等价物需在零至交易性金融资产总额之间')
    }
    if (s === small && range(r, 10, 13) > r[9]) issues.push(label + '存货明细超过存货总额')
  }
  balance(b, '期初')
  let missingCash = false
  if (!start.endsWith('-01')) {
    balance(y, '年初')
    for (const [key, amount, balance, label] of [
      ['y', c[begin], s.cash(y), '年初'],
      ['b', c[end], s.cash(b), '上期末'],
    ]) {
      if (amount === balance) continue
      if (!hasColumn(open, 'c') || !hasColumn(open, key)) missingCash = true
      else issues.push(label + '现金与资产负债表相差 ' + money(amount - balance) + ' 元，请核对现金口径')
    }
  }
  // Keep incomplete cash checks blocking as before, separate from real differences.
  const openingCheck = { mismatches: issues.slice(), missingCash }
  if (missingCash) issues.push('缺少导入，请补齐资产负债表和现金流量表或手工填写后再核对')
  for (let m = start; m <= until; m = shift(m, 1)) {
    if (m.endsWith('-01')) {
      if (m !== start) {
        lp = p
        lc = c
      }
      y = b
      p = full('p')
      c = full('c', { [begin]: s.cash(b) })
    }
    const mb = b.slice(),
      mp = full('p'),
      mc = full('c', { [begin]: s.cash(b) })
    const rows = groups.get(m) || []
    for (const e of rows) post(e, mb, mp, mc, s)
    const monthP = full('p', mp),
      monthC = full('c', mc)
    mb[retained] = add(mb[retained], monthP[profit])
    if (s === general) mb[67] = add(mb[67], monthP[27])
    b = full('b', mb)
    p = combine('p', p, monthP, s)
    c = combine('c', c, monthC, s)
    const cash = rows.map((e) => e.amount * direction(e))
    history.push({
      m,
      b,
      y,
      p,
      c,
      lp,
      lc,
      net: monthP[profit],
      monthP,
      monthC,
      rows,
      income: cash.filter((v) => v > 0).reduce(add, 0),
      out: -cash.filter((v) => v < 0).reduce(add, 0),
    })
  }
  balance(b, '期末')
  if (!missingCash && c[end] !== s.cash(b)) issues.push('期末现金余额与资产负债表的现金口径不符')
  return {
    ...history.at(-1),
    history,
    issues,
    openingCheck,
    standard: s.id,
    comparisons: open.comparisons,
    quarters: open.quarters,
  }
}
export const quarterNumber = (m) => Math.ceil(Number(m.slice(-2)) / 3)
export const quarterEnd = (m) => m.slice(0, 5) + pad(quarterNumber(m) * 3)
export const quarterLabel = (m) => m.slice(0, 4) + '年第' + quarterNumber(m) + '季度'
export const quarterAvailable = (start, m) => quarterEnd(m) === m && start <= shift(m, -2)
function periodFlows(history, s) {
  let p = history[0].monthP,
    c = history[0].monthC
  for (const row of history.slice(1)) {
    p = combine('p', p, row.monthP, s)
    c = combine('c', c, row.monthC, s)
  }
  return { p, c, yp: history.at(-1).p, yc: history.at(-1).c }
}
export function periodData(r, mode) {
  const quarterly = mode === 'quarter',
    s = schema(r)
  check(
    !quarterly || quarterAvailable(r.history[0].m, r.m),
    '季报需覆盖完整自然季度，请选择季末月份并从季初或更早启用账套',
  )
  const count = quarterly ? 3 : 1
  const flows = periodFlows(r.history.slice(-count), s)
  const prior = r.history.slice(0, -12).slice(-count)
  const qid = shift(r.m, -12).slice(0, 4) + '-Q' + quarterNumber(r.m)
  const comparative =
    prior.length === count
      ? periodFlows(prior, s)
      : quarterly
        ? r.comparisons?.[qid] || r.quarters?.[qid]
        : null
  return { flows, comparative }
}
export function reports(r, mode = 'month') {
  if (typeof mode === 'boolean') mode = mode ? 'year' : 'month'
  const annual = mode === 'year',
    quarterly = mode === 'quarter'
  const [year, month] = r.m.split('-')
  check(!annual || month === '12', '年报请选择 12 月')
  const date = year + '年' + Number(month) + '月' + lastDay(r.m) + '日'
  const stamp = quarterly ? quarterLabel(r.m) : year + '年' + (annual ? '' : Number(month) + '月')
  const { flows, comparative } = periodData(r, mode)
  if (r.standard === 'general') {
    const from = annual ? year + '-01' : quarterly ? shift(r.m, -2) : r.m
    return generalForms(r, mode, date, stamp, flows, comparative).map((form) => ({
      ...form,
      startDate: from + '-01',
      endDate: r.m + '-' + lastDay(r.m),
    }))
  }
  const flowHeaders = [
    '项目',
    '行次',
    '本年累计金额',
    annual ? '上年金额' : quarterly ? '本季度金额' : '本月金额',
  ]
  const halves = [
    ['流动资产：', ...seq(1, 15), '非流动资产：', ...seq(16, 30)],
    [
      '流动负债：',
      ...seq(31, 41),
      '非流动负债：',
      ...seq(42, 47),
      ...Array(6).fill(''),
      '所有者权益（或股东权益）：',
      ...seq(48, 53),
    ],
  ]
  function row(k, i, a, b) {
    if (typeof i === 'string') return [i, '', '', '']
    const label = names[k][i]
    const indent = detail(k, i) ? (label.startsWith('其中') ? '　' : '　　 ') : ''
    return [indent + label, i, a[i], b[i]]
  }
  const flowRows = C.slice(1).map((_, i) => row('c', i + 1, r.c, annual ? r.lc : flows.c))
  for (const [pos, h] of [
    [13, '三、筹资活动产生的现金流量：'],
    [7, '二、投资活动产生的现金流量：'],
    [0, '一、经营活动产生的现金流量：'],
  ])
    flowRows.splice(pos, 0, [h, '', '', ''])
  const forms = [
    {
      headers: ['资产', '行次', '期末余额', '年初余额', '负债和所有者权益', '行次', '期末余额', '年初余额'],
      rows: halves[0].map((n, i) => [...row('b', n, r.b, r.y), ...row('b', halves[1][i], r.b, r.y)]),
    },
    { headers: flowHeaders, rows: P.slice(1).map((_, i) => row('p', i + 1, r.p, annual ? r.lp : flows.p)) },
    { headers: flowHeaders, rows: flowRows },
  ]
  return forms.map((f, i) => ({
    ...f,
    title: titles[i],
    code: '会小企 0' + (i + 1) + ' 表',
    date: i === 0 ? date : stamp,
  }))
}
