import test from 'node:test'
import assert from 'node:assert/strict'
import { createBook } from '../src/demo.js'
import { calculate, entry, validateBook, schema } from '../src/model.js'
import { taxAmounts, splitTax, journal, duplicateRows } from '../src/journal.js'
import { encryptBackup, decryptBackup, isolate } from '../src/storage.js'
import { risks } from '../src/integrity.js'

test('税额按分四舍五入、负数冲销对称，避免大数乘法失真', () => {
  assert.equal(taxAmounts(-50, '1', false).tax, -1)
  assert.deepEqual(taxAmounts(10000, '13', false), { net: 10000, tax: 1300, gross: 11300 })
  assert.equal(taxAmounts(999999999999999, '13').tax, 115044247787611)
})
for (const id of ['general', 'small']) {
  test(id + ' 价税分离、可抵扣进项、复合还本付息', () => {
    const b = createBook('示例', '2025-01', id),
      s = schema(b)
    const row = (t, v) => entry(t, '2025-01-01', '', v, s)
    b.entries = splitTax(row('销售收款', 11300), s, 13, true, false)
    b.entries.push(...splitTax(row('采购商品', 5650), s, 13, true, true))
    b.entries.push(
      row('取得借款', 20000),
      ...journal([row('偿还借款', 10000), row('支付利息', 300)], s, b.start),
    )
    validateBook(b)
    const r = calculate(b)
    assert.deepEqual(r.issues, [])
    assert.equal(r.b[1], 15350)
    assert.equal(r.b[9], 5000)
    assert.equal(r.b[id === 'general' ? 43 : 36], 650)
    assert.equal(r.p[s.profit], 9700)
    assert.equal(r.c[s.end], 15350)
    assert.equal(splitTax(row('采购商品', 5000), s, 13, false, false)[0].amount, 5650)
    assert.equal(risks(b, calculate(b, '2025-03')).length, 0)
    b.entries = [row('取得借款', 20000)]
    assert.match(risks(b, calculate(b, '2025-03')).join(''), /利息/)
  })
}
test('同金额不同流水号可区分文件内与账套已有流水', () => {
  const a = { ...entry('销售收款', '2025-01-01', '', 100), serial: '001' },
    b = { ...a, serial: '002' }
  const r = duplicateRows([a], [a, b, b])
  assert.match(r[0].scope, /账套已有/)
  assert.equal(r[1], null)
  assert.match(r[2].scope, /文件内/)
})
test('隔离损坏账套，校验加密备份、密码错误和损坏文件', async () => {
  const book = createBook('虚构甲', '2025-01', 'general')
  const { books, damaged } = isolate([null, book, { ...book, id: 'other', entries: [{}] }])
  assert.equal(damaged.length, 2)
  assert.deepEqual(books, [book])
  const encrypted = await encryptBackup(book, '测试密码0123')
  assert.ok(!encrypted.includes(book.name))
  const file = JSON.parse(encrypted)
  assert.deepEqual((await decryptBackup(file, '测试密码0123')).book, book)
  await assert.rejects(decryptBackup(file, '错误密码0000'))
  await assert.rejects(decryptBackup({ ...file, data: file.data.slice(4) }, '测试密码0123'))
})
