import { flowColumnChoices } from './tables.js'
import { check } from './amounts.js'
import { convertReport, packageReports } from './files.js'
import { esc, icon } from './views.js'

export function chosenColumns(form) {
  const columns = {}
  for (const select of form.querySelectorAll('[data-pdf-page]')) {
    const labels = (columns[select.dataset.pdfPage] ??= [])
    check(select.value, '请先选择列名')
    check(!labels.includes(select.value), '同一页的列名不能重复，请对照 PDF 核对列序')
    labels.push(select.value)
  }
  return columns
}
export function confirmColumns(form, { page, title, samples }, prefix = '') {
  if (form.querySelector('[data-pdf-page="' + page + '"]')) return
  const host = document.createElement('section')
  host.className = 'pdfColumns'
  host.innerHTML = `<b>第 ${page} 页 · ${esc(title)} · 请确认列名</b>
    <p>表头无法完整读取。请对照原表，从左到右为下列数据选择列名，再次点击下方按钮。</p>
    <div class="pdfSamples" style="--samples:${samples.length}">
       <strong>原表列序</strong>${samples.map((s) => `<span>${esc(s.name)}</span>`).join('')}<strong>列名</strong>
       ${samples[0].values
         .map(
           (_, i) => `
       <label for="col-${prefix}${page}-${i}">第 ${i + 1} 列</label>
       ${samples.map((s) => `<span>${esc(s.values[i])}</span>`).join('')}
       <select required id="col-${prefix}${page}-${i}" data-pdf-page="${page}">
         <option value="">请选择</option>
         ${flowColumnChoices.map((name) => `<option>${esc(name)}</option>`).join('')}
       </select>`,
         )
         .join('')}
    </div>`
  if (prefix) for (const select of host.querySelectorAll('select')) select.required = false
  const target = form.querySelector('.stack') || form
  target.append(host)
  host.querySelector('select').focus()
}
export function clearColumns(form) {
  form.querySelectorAll('.pdfColumns').forEach((el) => el.remove())
  form.querySelector('#error').textContent = ''
}
export function convertDialog(dialog, modal, notice) {
  document.body.classList.remove('menu')
  let jobs = []
  modal(
    '财务报表 PDF 转 XLSX',
    `
    <div class="stack">
      <label class="reportFiles">
        ${icon('FileSpreadsheet', 28)}
        <strong id="pdfName">选择一份或多份财务报表 PDF</strong>
        <span>支持多选 · 每份文字版 PDF 小于 10 MB，最多 80 页</span>
        <input type="file" name="pdf" multiple accept=".pdf,application/pdf" aria-label="选择财务报表 PDF" required>
      </label>
      <div class="auditLegend">
        <div><b>计算不符</b><span>明细与合计不符，或资产负债不平</span></div>
        <div><b>待复核</b><span>现金口径差异、缺项或识别不确定</span></div>
      </div>
      <div id="auditStatus" aria-live="polite"></div>
      ${notice('每份 PDF 生成一个 Excel，多份打包为 ZIP。修改明细后「核对清单」自动更新。有差异的合计默认保留原值，可在表内选择按明细重算。仅在本机处理，不写入账套。')}
    </div>`,
    '转换并下载',
    async (form) => {
      const status = form.querySelector('#auditStatus')
      const input = form.elements.pdf
      status.textContent = '正在提取报表并核对金额…'
      input.disabled = true
      try {
        if (jobs.length > 1) {
          await batchConvert(jobs, form, dialog)
          return
        }
        const result = await convertReport(input.files[0], chosenColumns(form))
        if (!form.isConnected || !dialog.open) return
        result.save()
        status.innerHTML = `<strong>${esc(result.filename)}</strong>
      <div>${result.forms.map(esc).join('、')}</div>
      ${result.equityNotice ? '<div>' + esc(result.equityNotice) + '</div>' : ''}
      <div>计算不符 ${result.errors} 处　·　待复核 ${result.warnings} 处</div>`
      } catch (err) {
        status.textContent = ''
        if (form.isConnected && dialog.open) throw err
      } finally {
        input.disabled = false
      }
    },
    'convertDialog',
  )
  const form = dialog.querySelector('form')
  const list = document.createElement('div')
  list.className = 'batchList'
  form.querySelector('#auditStatus').after(list)
  form.elements.pdf.onchange = () => {
    const files = Array.from(form.elements.pdf.files)
    const batch = files.length > 1
    dialog.classList.toggle('batch', batch)
    form.querySelector('#pdfName').textContent = batch
      ? '已选择 ' + files.length + ' 份 PDF'
      : files[0]?.name || '选择一份或多份财务报表 PDF'
    form.querySelector('#auditStatus').textContent = ''
    form.querySelector('[type=submit]').textContent = batch ? '批量转换并下载 ZIP' : '转换并下载'
    clearColumns(form)
    list.replaceChildren()
    jobs = batch
      ? files.map((file, index) => {
          const row = document.createElement('div')
          row.className = 'batchRow'
          row.innerHTML = `<div class="spread"><strong>${esc(file.name)}</strong></div><span>等待转换</span>`
          list.append(row)
          return { file, row, index }
        })
      : []
  }
  dialog.addEventListener(
    'close',
    () => {
      jobs = []
      list.replaceChildren()
      form.reset()
    },
    { once: true },
  )
}

async function batchConvert(jobs, form, dialog) {
  const status = form.querySelector('#auditStatus')
  const active = () => dialog.open && form.isConnected
  for (const job of jobs) {
    if (job.result || job.failed) continue
    const { file, row, index } = job
    const state = row.querySelector('span')
    status.textContent = '正在转换第 ' + (index + 1) + ' 份，共 ' + jobs.length + ' 份'
    state.textContent = '正在核对…'
    try {
      const result = await convertReport(file, chosenColumns(row))
      if (!active()) return
      job.result = result
      row.querySelectorAll('.pdfColumns').forEach((el) => el.remove())
      state.className = ''
      state.innerHTML = `<span class="up">已生成</span> · <span class="${result.errors ? 'down' : ''}">计算不符 ${result.errors} 处</span> · <span class="${result.warnings ? 'reviewCount' : ''}">待复核 ${result.warnings} 处</span>`
      if (result.equityNotice) state.append(document.createElement('br'), result.equityNotice)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'btn link'
      button.textContent = '下载 Excel'
      button.onclick = result.save
      row.firstElementChild.append(button)
    } catch (err) {
      if (!active()) return
      state.className = 'down'
      if (err.columnRequest) confirmColumns(row, err.columnRequest, index + '-')
      else if (!row.querySelector('.pdfColumns')) job.failed = true
      state.textContent = err.message
    }
  }
  const results = jobs.flatMap((job) => (job.result ? [job.result] : []))
  const failed = jobs.filter((job) => job.failed).length
  const pending = jobs.length - results.length - failed
  const summary =
    '已生成 ' +
    results.length +
    ' 份' +
    (pending ? ' · 待确认 ' + pending + ' 份' : '') +
    (failed ? ' · 失败 ' + failed + ' 份' : '')
  status.textContent = summary
  form.querySelector('[type=submit]').textContent = pending
    ? '继续转换并下载 ZIP'
    : results.length
      ? failed
        ? '重试失败项并下载 ZIP'
        : '下载 ZIP'
      : '重新转换'
  if (failed && !pending) jobs.forEach((job) => (job.failed = false))
  if (!results.length) return
  const save = await packageReports(results)
  if (active()) {
    save()
    status.textContent = summary + (pending || failed ? '。ZIP 仅包含已生成的 Excel。' : '，已打包为 ZIP。')
  }
}
