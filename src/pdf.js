import { getDocument, Util } from 'pdfjs-dist/build/pdf.mjs'
import { WorkerMessageHandler } from 'pdfjs-dist/build/pdf.worker.mjs'
import { check } from './amounts.js'

// PDF.js uses the bundled handler in this page. No worker URL, CDN or external font request.
globalThis.pdfjsWorker = { WorkerMessageHandler }
const maps = __GB_MAPS__
class LocalMaps {
  async fetch({ name }) {
    check(Object.hasOwn(maps, name), '不支持的 PDF 字符映射')
    return { cMapData: Uint8Array.from(atob(maps[name]), (c) => c.charCodeAt(0)), isCompressed: true }
  }
}
function linesOf(viewport, items) {
  const itemsXY = []
  for (const item of items) {
    if (!item.str?.trim()) continue
    const tr = Util.transform(viewport.transform, item.transform)
    const height = Math.max(1, Math.hypot(tr[2], tr[3]))
    const x = tr[4],
      y = tr[5] - height * 0.35
    itemsXY.push({ x, y, w: item.width, t: item.str.trim(), height })
  }
  itemsXY.sort((a, b) => a.y - b.y)
  const lines = []
  for (const v of itemsXY) {
    let line = lines.at(-1)
    if (!line || Math.abs(line.y - v.y) > Math.max(v.height * 0.38, 1.5)) {
      line = { y: v.y, cells: [] }
      lines.push(line)
    }
    line.cells.push(v)
  }
  return lines.map(({ cells, y }) => {
    const parts = []
    for (const v of cells.sort((a, b) => a.x - b.x)) {
      const prev = parts.at(-1)
      // Narrow gutters can place the last digit of an amount right next
      // to the item name on the opposite half of a balance sheet.
      const boundary =
        prev && /^[+-]?[\d,.]+$/.test(prev.t) && /^[\u3400-\u9fff]/.test(v.t) && !/^[年月日]/.test(v.t)
      if (prev && !boundary && v.x - prev.x - prev.w < 0.4 * v.height) {
        prev.t += v.t
        prev.w = v.x + v.w - prev.x
      } else parts.push({ ...v })
    }
    return {
      y,
      parts,
      text: parts
        .map((p) => p.t)
        .join('')
        .replace(/\s/g, ''),
    }
  })
}
export async function extractPdf(file) {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    disableFontFace: true,
    stopAtErrors: true,
    disableAutoFetch: true,
    useWorkerFetch: false,
    useWasm: false,
    CMapReaderFactory: LocalMaps,
  })
  try {
    const doc = await task.promise
    check(doc.numPages <= 80, 'PDF 最多支持 80 页，请按期间拆分')
    const pages = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const { items } = await page.getTextContent()
      const lines = linesOf(page.getViewport({ scale: 1 }), items)
      check(lines.length, '第 ' + n + ' 页无可识别文字，请使用文字版 PDF 或 Excel')
      pages.push(lines)
      page.cleanup()
    }
    return pages
  } catch (err) {
    if (err.name === 'PasswordException') throw Error('请先使用无密码的 PDF 副本')
    if (err.name === 'InvalidPDFException') throw Error('PDF 文件损坏或格式不正确')
    throw err
  } finally {
    await task.destroy()
  }
}
