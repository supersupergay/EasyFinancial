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
export const totals = { b: [15, 20, 29, 30, 41, 46, 47, 52, 53], p: [21, 30, 32], c: [7, 13, 19, 20, 22] }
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
export function check(ok, msg) {
  if (!ok) throw Error(msg)
}
const LIMIT = 999999999999999
export function cents(v) {
  let s = String(v ?? '').trim()
  if (!s) return 0
  check(/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s), '金额请填写数字，最多两位小数')
  const [i, f = ''] = s.replace(/[,+-]/g, '').split('.')
  const n = Number(i + f.padEnd(2, '0'))
  check(n <= LIMIT, '金额超出范围')
  return s.startsWith('-') ? -n : n
}
export function money(n, group = true) {
  const v = Math.abs(n)
  let i = String(Math.floor(v / 100))
  if (group) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (n < 0 ? '-' : '') + i + '.' + pad(v % 100)
}
function add(a, b) {
  const result = a + b
  check(Number.isSafeInteger(result) && Math.abs(result) <= LIMIT, '金额合计超出可精确导出的范围')
  return result
}
const seq = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => i + a)
const sum = (...v) => v.reduce(add, 0)
const range = (r, i, j) => sum(...r.slice(i, j + 1))
export function full(type, values = {}) {
  const r = names[type].map((_, i) => values[i] ?? 0)
  if (type === 'b') {
    r[15] = sum(range(r, 1, 9), r[14])
    r[20] = add(r[18], -r[19])
    r[29] = sum(r[16], r[17], range(r, 20, 28))
    r[30] = add(r[15], r[29])
    r[41] = range(r, 31, 40)
    r[46] = range(r, 42, 45)
    r[47] = add(r[41], r[46])
    r[52] = range(r, 48, 51)
    r[53] = add(r[47], r[52])
  } else if (type === 'p') {
    r[21] = sum(r[1], -r[2], -r[3], -r[11], -r[14], -r[18], r[20])
    r[30] = sum(r[21], r[22], -r[24])
    r[32] = add(r[30], -r[31])
  } else {
    r[7] = sum(r[1], r[2], -range(r, 3, 6))
    r[13] = add(range(r, 8, 10), -range(r, 11, 12))
    r[19] = sum(r[14], r[15], -range(r, 16, 18))
    r[20] = sum(r[7], r[13], r[19])
    r[22] = add(r[20], r[21])
  }
  return r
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
export const direction = (e) => (e.d === 'b1' ? 1 : e.k === 'b1' ? -1 : 0)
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
export function entry(type, date, desc, amount) {
  const [d, k, cf] = templates[type] || []
  return { type, date, desc, amount, d, k, cf }
}
export function validateEntry(e, start) {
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
      ? keys('c').includes(cf) && cf !== 21 && inflows.includes(cf) === direction(e) > 0
      : cf === 0,
    '现金流项目与借贷方向不符',
  )
  check(
    type === custom || (templateList.includes(type) && templates[type].every((v, i) => v === [d, k, cf][i])),
    '流水类别与科目不符',
  )
}
export function validateBook(book) {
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
  for (const e of entries) validateEntry(e, start)
}
function post(e, b, p, c) {
  for (const [id, amount] of [
    [e.d, e.amount],
    [e.k, -e.amount],
  ]) {
    const kind = id[0],
      i = Number(id.slice(1)),
      parent = detail(kind, i) || i
    const credit = kind === 'b' ? i === 19 || i >= 31 : [1, 20, 22].includes(parent)
    const r = kind === 'b' ? b : p
    for (const n of new Set([i, parent])) r[n] = add(r[n], credit ? -amount : amount)
  }
  if (e.cf) c[e.cf] = add(c[e.cf], e.amount)
}
function combine(k, prior, current) {
  return full(
    k,
    current.map((v, i) => (k === 'c' && i === 21 ? prior[21] : add(prior[i], v))),
  )
}
// 上月期末用于滚动，年初与本年累计用于比较列，跨年时分别重置。
export function calculate(book, until = book.period) {
  const { open, start, entries } = book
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
    if (r[30] !== r[53]) issues.push(label + '资产与负债及权益相差 ' + money(r[30] - r[53]) + ' 元')
    if (range(r, 10, 13) > r[9]) issues.push(label + '存货明细超过存货总额')
  }
  balance(b, '期初')
  if (!start.endsWith('-01')) {
    balance(y, '年初')
    if (c[21] !== y[1]) issues.push('上期累计的期初现金余额与年初货币资金不符')
    if (c[22] !== b[1]) issues.push('上期累计的期末现金余额与期初货币资金相差 ' + money(c[22] - b[1]) + ' 元')
  }
  for (let m = start; m <= until; m = shift(m, 1)) {
    if (m.endsWith('-01')) {
      if (m !== start) {
        lp = p
        lc = c
      }
      y = b
      p = full('p')
      c = full('c', { 21: b[1] })
    }
    const mb = b.slice(),
      mp = full('p'),
      mc = full('c', { 21: b[1] })
    const rows = groups.get(m) || []
    for (const e of rows) post(e, mb, mp, mc)
    const monthP = full('p', mp),
      monthC = full('c', mc)
    mb[51] = add(mb[51], monthP[32])
    b = full('b', mb)
    p = combine('p', p, monthP)
    c = combine('c', c, monthC)
    const cash = rows.map((e) => e.amount * direction(e))
    history.push({
      m,
      b,
      y,
      p,
      c,
      lp,
      lc,
      monthP,
      monthC,
      rows,
      income: cash.filter((v) => v > 0).reduce(add, 0),
      out: -cash.filter((v) => v < 0).reduce(add, 0),
    })
  }
  balance(b, '期末')
  if (c[22] !== b[1]) issues.push('期末现金余额与货币资金不符')
  return { ...history.at(-1), history, issues }
}
export function reports(r, annual = false) {
  const [year, month] = r.m.split('-')
  check(!annual || month === '12', '年报请选择 12 月')
  const stamp = year + '年' + Number(month) + '月'
  const flowHeaders = ['项目', '行次', '本年累计金额', annual ? '上年金额' : '本月金额']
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
  const flowRows = C.slice(1).map((_, i) => row('c', i + 1, r.c, annual ? r.lc : r.monthC))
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
    { headers: flowHeaders, rows: P.slice(1).map((_, i) => row('p', i + 1, r.p, annual ? r.lp : r.monthP)) },
    { headers: flowHeaders, rows: flowRows },
  ]
  return forms.map((f, i) => ({
    ...f,
    title: titles[i],
    code: '会小企 0' + (i + 1) + ' 表',
    date: i === 0 ? stamp + lastDay(r.m) + '日' : annual ? year + '年' : stamp,
  }))
}
