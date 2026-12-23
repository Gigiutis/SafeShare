import { ticket, receipt } from 'safeshare:assets'
import { decode } from './assets.ts'
import { inspect } from './inspect.ts'
import { readImage } from './ocr.ts'
import { prepareCopy } from './export.ts'
import type { Copy } from './export.ts'
import { bounded, dispose, History, InputError } from './model.ts'
import type { Source, Mask, Box } from './model.ts'
import { Stage } from './stage.ts'
import { tab, metadata, renderFindings, renderMasks, scanStatus, summary } from './panel.ts'
import { announce, button, click, count, dialog, el, input, label, size, toast } from './ui.ts'

let source: Source | undefined
let edits = new History()
let copy: Copy | undefined
let page = 0, nextId = 0, paint = 0
let loading: AbortController | undefined
let scanning: AbortController | undefined
const checked = new Set<number>()
const stage = new Stage(addBox, toggle)
const urls = new Set<string>()
const current = () => source!.pages[page]

function screen(editing: boolean) {
  document.body.classList.toggle('editing', editing)
  el('home').hidden = editing
  label('workspace-title', copy ? 'Preview copy' : 'Review file')
  for (const key of ['editor', 'file-info']) el(key).hidden = !editing
  for (const key of ['preview', 'tools', 'review']) el(key).hidden = !editing || !!copy
  for (const key of ['back', 'preview-title', 'verify']) el(key).hidden = !copy
  el('toast').hidden = true
  el('editor').scrollTop = 0
}

function refresh() {
  if (!source || copy) return
  button('undo').disabled = !edits.past.length
  button('redo').disabled = !edits.future.length
  label('total', count(edits.masks.length, 'redaction'))
  stage.highlight()
  stage.overlays(edits.masks)
  scanStatus(current(), page, !!scanning)
  renderFindings(stage, edits.masks)
  renderMasks(stage, edits.masks)
}

function toggle(mask: Mask) {
  if (copy || !source || loading) return
  if (edits.masks.length >= 1000 && !edits.masks.some(m => m.id === mask.id)) {
    toast('Limit reached. Use larger areas to combine redactions.')
    return
  }
  edits.toggle(mask)
  refresh()
  announce(count(edits.masks.length, 'redaction'))
}

function addBox(box: Box) {
  toggle({ box, page, id: 'area-' + (++nextId), label: 'Manual area' })
}

function undo(redo: boolean) {
  if (!source || copy || loading) return
  const before = edits.masks
  edits.move(redo)
  const longer = before.length > edits.masks.length ? before : edits.masks
  const shorter = longer === before ? edits.masks : before
  const changed = longer.find(m => !shorter.includes(m))
  if (changed && changed.page !== page) void show(changed.page)
  else refresh()
}

function approvals() {
  if (!source || !copy) return
  const n = source.pages.length
  const ok = checked.has(page)
  input('approved').checked = ok
  label('approval', n === 1 ? 'I reviewed this copy for remaining private details.'
    : 'I reviewed page ' + (page + 1) + ' for remaining private details.')
  label('review-count', checked.size + ' of ' + n + ' pages reviewed')
  el('review-count').hidden = n === 1
  button('save').disabled = !ok
  el('save').querySelector('span')!.textContent = checked.size + (ok ? 0 : 1) === n ? 'Download copy' : 'Review next page'
}

async function show(index: number) {
  if (!source || index < 0 || index >= source.pages.length) return
  const request = ++paint
  const n = source.pages.length
  page = index
  input('query').value = ''
  el('pages').hidden = n === 1
  button('prev').disabled = index === 0
  button('next').disabled = index === n - 1
  label('counter', (index + 1) + ' of ' + n)
  el('editor').scrollTop = 0
  if (copy) {
    stage.clear()
    input('approved').disabled = button('save').disabled = true
    try {
      const image = await createImageBitmap(copy.previews[index])
      if (request !== paint) { image.close(); return }
      stage.show(current(), index, edits.masks, image)
      image.close()
      input('approved').disabled = false
      approvals()
    } catch {
      if (request !== paint) return
      edit()
      toast('Could not display the export. Try a smaller file.')
    }
  } else {
    tab(false)
    stage.show(current(), index, edits.masks)
    refresh()
  }
}

function cancelScan() {
  scanning?.abort()
}

async function scan() {
  if (!source || scanning || copy || loading) return
  const sheet = current(), controller = new AbortController()
  scanning = controller
  sheet.ocr = 'running'
  refresh()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, 90_000)
  const signal = controller.signal
  try {
    const lines = await interruptible(readImage(sheet, signal, percent => {
      if (sheet === stage.page && !copy) el('scan').querySelector('span')!.textContent = 'Scanning ' + percent + '%'
    }), signal)
    signal.throwIfAborted()
    sheet.lines.push(...lines)
    sheet.ocr = 'done'
    announce('English scan complete. Check for missed details.')
  } catch {
    sheet.ocr = signal.aborted && !timedOut ? 'idle' : 'failed'
    if (sheet.ocr === 'failed' && sheet === stage.page) toast('Scan unavailable. You can still draw over sensitive areas.')
  } finally {
    clearTimeout(timer)
    if (scanning === controller) {
      scanning = undefined
      refresh()
    }
  }
}

function interruptible<T>(job: Promise<T>, signal: AbortSignal) {
  return Promise.race([job, new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })])
}

async function busy<T>(title: string, work: (signal: AbortSignal, report: (message: string) => void) => Promise<T>) {
  if (loading) return
  const controller = new AbortController()
  loading = controller
  const signal = controller.signal
  const report = (message: string) => { if (!signal.aborted) label('status', message) }
  report(title)
  el('toast').hidden = true
  dialog('processing').showModal()
  let timeout = false
  const timer = setTimeout(() => { timeout = true; controller.abort() }, 90_000)
  try {
    return await interruptible(work(signal, report), signal)
  } catch (error) {
    if (timeout) toast('This file took too long to process. Try a smaller copy.')
    else if (!signal.aborted) toast(error instanceof InputError ? error.message : 'Processing failed. Try a smaller file in an up-to-date browser.')
  } finally {
    clearTimeout(timer)
    loading = undefined
    dialog('processing').close()
  }
}

async function openFile(file: File) {
  if (source || loading) return
  const result = await busy('Inspecting file', (signal, report) => inspect(file, signal, report))
  if (!result) return
  source = result
  const n = source.pages.length
  label('filename', bounded(file.name, 100))
  label('file-stats', source.format + ' · ' + size(file.size) + (source.format === 'PDF' ? ' · ' + count(n, 'page') : ''))
  metadata(source)
  screen(true)
  window.scrollTo(0, 0)
  await show(0)
  button('draw').focus({ preventScroll: true })
  announce('File ready for review.')
  if (source?.format !== 'PDF') void scan()
}

async function preview() {
  if (!source || copy || loading) return
  cancelScan()
  stage.cancel()
  const pages = source.pages
  const result = await busy('Building your copy', (signal, report) =>
    prepareCopy(pages, edits.masks, signal, n => report('Preparing page ' + n + ' of ' + pages.length)))
  if (!result || !source) return
  copy = result
  checked.clear()
  summary(source, edits.masks, copy)
  screen(true)
  await show(0)
  button('back').focus({ preventScroll: true })
  announce('Preview ready. Check every page before download.')
}

function edit() {
  copy = undefined
  checked.clear()
  screen(true)
  void show(page)
  button('preview').focus({ preventScroll: true })
}

function revoke(url: string) {
  URL.revokeObjectURL(url)
  urls.delete(url)
}

function save() {
  if (!copy || !source || !checked.has(page) || button('save').disabled) return
  const remaining = source.pages.findIndex((_, index) => !checked.has(index))
  if (remaining >= 0) { void show(remaining); return }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(copy.file)
  a.download = copy.filename
  urls.add(a.href)
  document.body.append(a)
  a.click()
  a.remove()
  const url = a.href
  setTimeout(() => revoke(url), 15_000)
  el('finish').hidden = false
  toast('Download requested. Open the saved copy to check it before sharing.')
}

function clear() {
  cancelScan()
  scanning = undefined
  paint++
  stage.clear()
  if (source) dispose(source.pages)
  source = undefined
  copy = undefined
  checked.clear()
  edits = new History()
  page = nextId = 0
  for (const url of urls) revoke(url)
  for (const id of ['file','query','x','y','w','h']) input(id).value = ''
  for (const id of ['filename','file-stats','findings','meta-list','mask-list','removed-list','announcement','output-name',
    'output-meta','output-masks','scan-note','dimensions','total','review-count','approval','pixel-help']) label(id, '')
  input('approved').checked = false
  dialog('discard').close()
  screen(false)
  button('choose').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

function accept(files: FileList) {
  if (source) { toast('Close the current file before opening another one.'); return }
  if (files.length !== 1) { toast('Choose one file at a time.'); return }
  void openFile(files[0])
}

function coordinates() {
  const { width, height } = current().canvas
  label('pixel-help', 'From the top left of the ' + width + ' × ' + height + ' pixel page.')
  input('x').max = String(width - 1)
  input('y').max = String(height - 1)
  input('x').value = input('y').value = '0'
  input('w').value = input('h').value = ''
  const bounds = () => {
    input('w').max = String(width - Number(input('x').value))
    input('h').max = String(height - Number(input('y').value))
  }
  bounds()
  input('x').oninput = input('y').oninput = bounds
  dialog('rectangle').showModal()
}

el('rectangle-form').onsubmit = e => {
  e.preventDefault()
  addBox({ x: +input('x').value, y: +input('y').value, w: +input('w').value, h: +input('h').value })
  dialog('rectangle').close()
}

click('help', () => dialog('instructions').showModal())
click('choose', () => input('file').click())
input('file').onchange = () => {
  const picker = input('file')
  if (picker.files?.length) accept(picker.files)
  picker.value = ''
}
click('sample-image', () => void openFile(new File([decode(ticket)], 'Travel booking.png', { type: 'image/png' })))
click('sample-pdf', () => void openFile(new File([decode(receipt)], 'Studio invoice.pdf', { type: 'application/pdf' })))
click('close-file', () => { if (edits.masks.length || copy) dialog('discard').showModal(); else clear() })
click('cancel', () => loading?.abort())
dialog('processing').oncancel = () => loading?.abort()
click('cancel-rect', () => dialog('rectangle').close())
click('keep', () => dialog('discard').close())
click('clear', clear)
click('finish', clear)
click('undo', () => undo(false))
click('redo', () => undo(true))
click('coords', coordinates)
click('scan', scan)
click('stop-scan', cancelScan)
click('prev', () => void show(page - 1))
click('next', () => void show(page + 1))
click('preview', preview)
click('back', edit)
click('save', save)
click('tab-details', () => tab(false))
click('tab-meta', () => tab(true))
input('query').oninput = () => { stage.highlight(); renderFindings(stage, edits.masks) }
input('approved').onchange = () => {
  if (input('approved').checked) checked.add(page)
  else checked.delete(page)
  approvals()
}

window.addEventListener('dragover', e => {
  e.preventDefault()
  if (!source && !loading && e.dataTransfer?.types.includes('Files')) el('dragging').hidden = false
})
window.addEventListener('dragleave', e => { if (!e.relatedTarget) el('dragging').hidden = true })
window.addEventListener('drop', e => {
  e.preventDefault()
  el('dragging').hidden = true
  if (e.dataTransfer?.files.length && !document.querySelector('dialog[open]')) accept(e.dataTransfer.files)
})
window.addEventListener('paste', e => {
  if (document.querySelector('dialog[open]') || e.target instanceof HTMLInputElement) return
  if (e.clipboardData?.files.length) { e.preventDefault(); accept(e.clipboardData.files) }
})
window.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]') || !source || copy) return
  const key = e.key.toLowerCase()
  if (e.metaKey || e.ctrlKey) {
    if (key === 'z') { e.preventDefault(); undo(e.shiftKey) }
    return
  }
  if (key === 'escape') stage.cancel()
  if (key === 'h') stage.tool('pan')
  if (key === 't') stage.tool('words')
  if (key === 'r') stage.tool('draw')
})
window.addEventListener('pagehide', () => { if (source) clear() })

if (/Mac|iPhone|iPad/.test(navigator.platform)) label('mod', '⌘')
const offline = 'This standalone file includes the app, English scan data and PDF engine. Keep it to use offline.'
if (location.protocol === 'file:') label('offline', offline)
else if ('serviceWorker' in navigator) {
  label('offline', 'Preparing offline access. Keep this tab open until setup is complete.')
  void navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    label('offline', 'App files are cached on this device. Reopen this address offline, or use your browser’s Install or Add to Home Screen option.')
  }).catch(() => label('offline', 'Offline installation is unavailable. Use the standalone HTML download instead.'))
} else label('offline', 'Offline installation requires HTTPS or localhost. The standalone file also works offline.')
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault()
  button('install').hidden = false
  click('install', () => {
    void (e as Event & { prompt: () => Promise<void> }).prompt()
    button('install').hidden = true
  })
})
