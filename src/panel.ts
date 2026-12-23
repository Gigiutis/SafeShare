import type { Source, Mask, Sheet } from './model.ts'
import type { Copy } from './export.ts'
import { limits } from './model.ts'
import { inspectText } from './rules.ts'
import { button, count, el, input, label, make, pressed, size, symbol } from './ui.ts'
import type { Stage } from './stage.ts'

export function tab(metadata: boolean) {
  pressed('tab-details', !metadata)
  pressed('tab-meta', metadata)
  el('details').hidden = metadata
  el('metadata').hidden = !metadata
  el('review').querySelector('.scrollable')!.scrollTop = 0
}

export function metadata(source: Source) {
  const list = el('meta-list')
  list.replaceChildren()
  label('n-meta', String(source.details.length))
  for (const { label: key, value } of source.details) {
    const row = make('div')
    row.append(make('dt', '', key), make('dd', '', value))
    list.append(row)
  }
  if (!source.details.length) list.append(make('p', '', 'No common fields detected.'))
  label('meta-note', source.format === 'PDF'
    ? 'Only rendered pages are kept. A form value or annotation that is visible on the page can still be read.'
    : 'Export makes a new PNG on a white background. Original metadata, thumbnails and transparent pixels aren’t copied.')
}

export function scanStatus(page: Sheet, index: number, busy: boolean) {
  const running = page.ocr === 'running', done = page.ocr === 'done'
  const native = !!page.points && page.lines.length > 0
  label('findings-title', page.points ? 'Page ' + (index + 1) + ' details' : 'Image details')
  let message = native ? 'Suggestions use PDF text, which can be invisible. Check the highlighted area. Scan for text inside images too.'
    : 'Scan for text on this device, or draw a box to cover details manually.'
  if (done) message = page.points ? 'Checked PDF text and page pixels with English OCR.' : 'English text scan complete. Review each suggestion before covering it.'
  if (running) message = 'Looking for text with English OCR. You can keep drawing while it runs.'
  if (page.ocr === 'failed') message = 'Text scan unavailable. Drag over details manually or try again.'
  if (page.partial) message += ' Some text could not be inspected.'
  label('scan-note', message)
  el('scan').hidden = done
  button('scan').disabled = busy
  el('scan').querySelector('span')!.textContent = running ? 'Scanning…' : busy ? 'Scanning another page…' : page.points ? 'Scan page for text' : 'Scan image for text'
  el('stop-scan').hidden = !running
  el('search-wrap').hidden = !page.lines.length
  button('words').disabled = !page.lines.length
}

function focusButton(mask: Mask, stage: Stage) {
  const target = make('button', 'focus')
  target.onmouseenter = target.onfocus = () => stage.highlight(mask.box)
  target.onmouseleave = target.onblur = () => stage.highlight()
  target.onclick = () => stage.highlight(mask.box, true)
  target.title = 'Show this area on the page'
  return target
}

export function renderFindings(stage: Stage, masks: Mask[]) {
  const page = stage.page!
  const query = input('query').value
  const results = inspectText(page, stage.index, query)
  label('n-details', String(query ? inspectText(page, stage.index).length : results.length))
  const list = el('findings')
  list.replaceChildren()
  if (!results.length && page.ocr !== 'running') {
    const message = query ? 'No matching text on this page.' :
      page.lines.length ? 'No matches for the built-in rules.' : 'No readable text detected yet.'
    list.append(make('p', '', message))
  }
  const selected = new Set(masks.map(m => m.id))
  for (const item of results) {
    const active = selected.has(item.id)
    const row = make('div', 'finding' + (active ? ' active' : ''))
    const target = focusButton(item, stage)
    target.append(make('strong', '', item.label), make('bdi', '', active ? 'Covered' : item.value))
    const action = make('button', 'action', active ? 'Undo' : 'Cover')
    action.setAttribute('aria-label', (active ? 'Uncover ' : 'Cover ') + item.label)
    action.onmouseenter = action.onfocus = () => stage.highlight(item.box)
    action.onmouseleave = action.onblur = () => stage.highlight()
    action.onclick = () => {
      const { id, page, box, label } = item
      stage.highlight()
      const wasFocused = document.activeElement === action
      stage.onToggle({ id, page, box, label })
      if (wasFocused) list.querySelectorAll<HTMLButtonElement>('.action')[results.indexOf(item)]?.focus({ preventScroll: true })
    }
    row.append(target, action)
    list.append(row)
  }
  label('notice', (results.length === limits.findings ? 'Showing up to 100 matches. ' : '') +
    'Scans can miss details. Check names, faces, addresses and codes yourself.' +
    (page.points ? ' A selection may cover a whole PDF text run.' : ''))
}

export function renderMasks(stage: Stage, masks: Mask[]) {
  const local = masks.filter(m => m.page === stage.index)
  el('redactions').hidden = !local.length
  label('redaction-title', 'Covered on this page · ' + local.length)
  const list = el('mask-list')
  list.replaceChildren()
  for (const [index, mask] of local.entries()) {
    const row = make('div', 'redaction')
    const focus = focusButton(mask, stage)
    focus.textContent = (index + 1) + '. ' + mask.label
    const remove = make('button', 'icon-btn')
    remove.setAttribute('aria-label', 'Remove redaction ' + (index + 1))
    remove.title = 'Remove redaction'
    remove.append(symbol('trash'))
    remove.onclick = () => { stage.highlight(); stage.onToggle(mask) }
    row.append(focus, remove)
    list.append(row)
  }
}

export function summary(source: Source, masks: Mask[], copy: Copy) {
  const pdf = source.format === 'PDF'
  label('output-name', copy.filename + ' · ' + size(copy.file.size))
  label('output-masks', masks.length ? count(masks.length, 'area') + ' replaced with black pixels'
    : 'No areas covered. All visible details remain.')
  el('coverage').querySelector('svg')!.replaceWith(symbol(masks.length ? 'check' : 'info'))
  el('coverage').classList.toggle('uncovered', !masks.length)
  label('output-meta', 'Original metadata omitted')
  const removed = el('removed') as HTMLDetailsElement
  removed.open = false
  removed.hidden = !source.details.length
  const labels = new Set(source.details.map(detail => detail.label))
  el('removed-list').replaceChildren(...Array.from(labels, name => make('li', '', name)))
  el('pdf-report').hidden = !pdf
  label('export-note', pdf
    ? 'Image-only PDF at 144 dpi. Text won’t be searchable or screen-reader accessible. Signatures no longer apply. Check fonts, forms and annotations.'
    : 'Opaque PNG at the displayed pixel dimensions. Transparency becomes white. The original file is unchanged.')
  el('finish').hidden = true
  el('verify').querySelector('.scrollable')!.scrollTop = 0
}
