import { opening, schema, entry, shift, pad } from './model.js'
const now = new Date()
export const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
export const thisMonth = today.slice(0, 7)
export const createBook = (name, start, standard = 'small') => ({
  standard,
  name,
  start,
  period: start,
  open: opening(),
  entries: [],
  id: crypto.randomUUID(),
})
export function demo(standard = 'small') {
  const book = createBook('杭州青禾科技有限公司', shift(thisMonth, -12).slice(0, 4) + '-01', standard)
  book.demo = true
  book.period = thisMonth
  book.open.b = {
    1: 8600000,
    4: 3000000,
    9: 1000000,
    12: 1000000,
    18: 4800000,
    19: 1200000,
    48: 15000000,
    51: 1200000,
  }
  book.open.lc = { 15: 8600000 }
  if (standard === 'general') {
    book.open.b = { 1: 8600000, 5: 3000000, 9: 1000000, 22: 3600000, 61: 15000000, 70: 1200000 }
    book.open.lc = { 23: 8600000 }
  }
  const ins = [72, 93, 88, 116, 101, 135, 109, 129, 155, 126, 172, 148.6, 186.8]
  const outs = [50, 62, 57, 89, 73, 86, 65, 84, 102, 72, 105, 94.2, 112.36]
  for (let m = book.start; m <= thisMonth; m = shift(m, 1)) {
    const n = Array.from({ length: 13 }, (_, j) => shift(thisMonth, j - 12)).indexOf(m)
    const i = n < 0 ? +m.slice(5) % 6 : n
    const income = Math.round(ins[i] * 100000),
      expense = Math.round(outs[i] * 100000)
    const wages = Math.round(expense * 0.35),
      labor = Math.round(expense * 0.3)
    const tax = Math.round(expense * 0.1),
      ads = Math.round(expense * 0.09)
    const add = (day, type, desc, amount) => {
      const d = m === thisMonth ? Math.ceil((day * now.getDate()) / 28) : day
      book.entries.push(entry(type, m + '-' + pad(d), desc, amount, schema(book)))
    }
    add(1, '销售收款', '软件订阅服务费', Math.floor(income / 2))
    add(3, '房租水电', '办公室租金及物业费', expense - wages - labor - tax - ads - 168000)
    add(5, '计提工资', '计提员工薪酬', wages)
    add(7, '发放工资', '员工工资发放', wages)
    add(10, '计提折旧', '办公设备折旧', 80000)
    add(11, '计提所得税', '计提企业所得税', tax)
    add(13, '缴纳税费', '缴纳企业所得税', tax)
    add(17, '销售收款', '云平台技术服务费', Math.ceil(income / 2) - 2680000)
    add(20, '广告宣传', '线上推广服务费', ads)
    add(22, '劳务成本', '项目外包服务费', labor)
    add(25, '办公费用', '采购办公用品', 168000)
    add(28, '销售收款', '星河项目设计服务款', 2680000)
  }
  return book
}
