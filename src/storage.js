import { validateBook, calculate, check } from './model.js'

const legacy = 'easyfinancial.v1'
const database = 'easyfinancial.v2'
function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
function completed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error || Error('其他窗口已修改账套，请先备份再重新打开'))
  })
}
function day() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function verifyBook(b) {
  validateBook(b)
  calculate(
    b,
    b.entries.reduce((m, e) => (e.date.slice(0, 7) > m ? e.date.slice(0, 7) : m), b.period),
  )
}
export function isolate(records) {
  const books = [],
    damaged = [],
    ids = new Set()
  for (const raw of records) {
    try {
      verifyBook(raw)
      check(!ids.has(raw.id), '账套标识重复')
      ids.add(raw.id)
      books.push(raw)
    } catch (e) {
      damaged.push({ raw, reason: e.message })
    }
  }
  return { books, damaged }
}

// One transactional store per type. Metadata records the exact book order and revision.
// Legacy localStorage remains untouched, even after a successful migration.
export async function openStore(sample) {
  const req = indexedDB.open(database, 1)
  req.onupgradeneeded = () => {
    for (const name of ['books', 'meta', 'copies', 'damaged']) req.result.createObjectStore(name)
  }
  const db = await request(req)
  db.onversionchange = () => db.close()
  const stores = ['books', 'meta', 'copies', 'damaged']
  const tx = db.transaction(stores)
  let [meta, records, archive] = await Promise.all(
    ['meta', 'books', 'damaged'].map((n) => {
      const store = tx.objectStore(n)
      return request(n === 'meta' ? store.get('state') : store.getAll())
    }),
  )
  if (!meta) {
    let original
    try {
      original = localStorage.getItem(legacy)
      if (original) {
        const parsed = JSON.parse(original)
        check(Array.isArray(parsed?.books), '旧版账套清单损坏')
        records = parsed.books
        meta = { active: parsed.active }
      }
    } catch (error) {
      if (!original) throw error
      archive.push({ raw: original, reason: '旧版数据无法读取，请下载原始记录' })
    }
  } else {
    const order = new Map(meta.ids.map((id, i) => [id, i]))
    records.sort((a, b) => (order.get(a?.id) ?? Infinity) - (order.get(b?.id) ?? Infinity))
  }
  const { books, damaged } = isolate(records)
  if (!books.length) books.push(sample())
  const state = { books, active: books.find((b) => b.id === meta?.active)?.id || books[0].id }
  let revision = meta?.revision,
    previous = new Map(),
    queue = Promise.resolve()
  let history = meta?.history || [],
    days = new Map(meta?.days || [])
  async function commit({ books, active }, initial = false) {
    const next = new Map(books.map((b) => [b.id, b]))
    const changes = books.filter((b) => previous.get(b.id) !== b)
    const removed = [...previous.values()].filter((b) => !next.has(b.id))
    const t = db.transaction(stores, 'readwrite'),
      done = completed(t)
    const m = t.objectStore('meta'),
      data = t.objectStore('books'),
      copies = t.objectStore('copies')
    const prior = await request(m.get('state'))
    if (prior?.revision !== revision) {
      t.abort()
      return done
    }
    const dates = new Map(days),
      list = history.slice()
    function snapshot(b, why) {
      const row = { id: crypto.randomUUID(), bookId: b.id, name: b.name, at: Date.now(), why }
      copies.put(b, row.id)
      list.unshift(row)
      const excess = list.filter((r) => r.bookId === b.id).slice(10)
      for (const item of excess) {
        copies.delete(item.id)
        list.splice(list.indexOf(item), 1)
      }
    }
    if (initial) {
      if (!revision) archive.forEach((r) => t.objectStore('damaged').put(r, crypto.randomUUID()))
      damaged.forEach((r) => t.objectStore('damaged').put(r, crypto.randomUUID()))
      if (damaged.length) data.clear()
    }
    for (const b of removed) {
      snapshot(b, '删除前')
      dates.delete(b.id)
      data.delete(b.id)
    }
    for (const b of changes) {
      const old = previous.get(b.id)
      if (
        old &&
        (old.open !== b.open ||
          old.entries !== b.entries ||
          old.name !== b.name ||
          old.taxId !== b.taxId ||
          old.aliases !== b.aliases)
      ) {
        if (old.open !== b.open || dates.get(b.id) !== day()) {
          snapshot(old, old.open !== b.open ? '保存期初前' : '每日首次修改前')
          dates.set(b.id, day())
        }
      }
      data.put(b, b.id)
    }
    const token = crypto.randomUUID()
    m.put({ active, ids: [...next.keys()], revision: token, history: list, days: [...dates] }, 'state')
    await done
    revision = token
    history = list
    days = dates
    previous = next
  }
  if (!revision || damaged.length || !records.length) await commit(state, true)
  else previous = new Map(books.map((b) => [b.id, b]))
  return {
    state,
    damaged: [...archive, ...damaged],
    get history() {
      return history
    },
    save(current) {
      const next = { active: current.active, books: current.books.slice() }
      queue = queue.then(() => commit(next))
      return queue
    },
    async read(id) {
      await queue
      return request(db.transaction('copies').objectStore('copies').get(id))
    },
  }
}

const bytes = new TextEncoder()
function encode(array) {
  let s = ''
  for (let i = 0; i < array.length; i += 16384) s += String.fromCharCode(...array.subarray(i, i + 16384))
  return btoa(s)
}
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
async function key(password, salt) {
  const raw = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function encryptBackup(book, password) {
  check(password.length >= 8, '请设置至少 8 位密码')
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await key(password, salt),
    bytes.encode(JSON.stringify({ version: 1, book })),
  )
  return JSON.stringify({
    version: 2,
    salt: encode(salt),
    iv: encode(iv),
    data: encode(new Uint8Array(data)),
  })
}
export async function decryptBackup(file, password) {
  try {
    const data = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(file.iv) },
      await key(password, decode(file.salt)),
      decode(file.data),
    )
    return JSON.parse(new TextDecoder().decode(data))
  } catch {
    throw Error('密码错误或备份文件损坏')
  }
}
