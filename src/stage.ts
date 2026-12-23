import { clip } from './model.ts'
import type { Sheet, Box, Mask } from './model.ts'
import { wordBox } from './rules.ts'
import { button, click, el, label, make, pressed, toast } from './ui.ts'

type Mode = 'draw' | 'words' | 'pan'
const surface = el('surface')
const viewport = el('viewport')
const paper = el('paper')
const outline = el('outline')
const display = el('display') as HTMLCanvasElement

export class Stage {
  mode: Mode = 'draw'
  page?: Sheet
  index = 0
  preview = false
  factor = 1
  drag?: { id: number, x: number, y: number, left: number, top: number }
  onAdd: (b: Box) => void
  onToggle: (mask: Mask) => void
  masks: Mask[] = []

  constructor(add: (box: Box) => void, toggle: (mask: Mask) => void) {
    this.onAdd = add
    this.onToggle = toggle
    for (const mode of ['draw', 'words', 'pan'] as const) click(mode, () => this.tool(mode))
    click('in', () => this.zoom(1.3))
    click('out', () => this.zoom(1 / 1.3))
    click('scale', () => this.fit())
    click('fit', () => this.fit())
    new ResizeObserver(() => this.layout()).observe(viewport)
    surface.onpointerdown = e => this.start(e)
    surface.onpointermove = e => this.move(e)
    surface.onpointerup = e => this.end(e)
    surface.onlostpointercapture = () => this.cancel()
    surface.onpointercancel = () => this.cancel()
  }

  tool(mode: Mode) {
    if (this.preview) mode = 'pan'
    if (mode === 'words' && !this.page?.lines.length) {
      toast('No selectable text yet. Try scanning or draw an area instead.')
      return
    }
    this.cancel()
    this.mode = mode
    surface.dataset.mode = mode
    for (const key of ['draw', 'words', 'pan']) pressed(key, key === mode)
    this.overlays(this.masks)
  }

  clear() {
    this.cancel()
    this.page = undefined
    this.masks = []
    el('marks').replaceChildren()
    display.width = display.height = 0
  }

  show(page: Sheet, index: number, masks: Mask[], preview?: ImageBitmap) {
    this.page = page
    this.index = index
    this.preview = !!preview
    this.masks = masks
    this.tool(preview ? 'pan' : 'draw')
    display.width = page.canvas.width
    display.height = page.canvas.height
    display.getContext('2d', { alpha: false })!.drawImage(preview ?? page.canvas, 0, 0)
    label('dimensions', display.width + ' × ' + display.height + ' px')
    this.fit()
  }

  layout() {
    if (!this.page || !viewport.clientWidth) return
    const padding = 2 * parseFloat(getComputedStyle(viewport).paddingLeft)
    const ratio = Math.min((viewport.clientWidth - padding) / display.width,
      (viewport.clientHeight - padding) / display.height, 2)
    const scale = Math.max(.001, ratio * this.factor)
    paper.style.width = display.width * scale + 'px'
    paper.style.height = display.height * scale + 'px'
    label('scale', Math.round(scale * 100) + '%')
    button('scale').setAttribute('aria-label', el('scale').textContent + ' · Reset zoom')
    button('in').disabled = this.factor >= 12
    button('out').disabled = this.factor <= .5
  }

  fit() {
    this.factor = 1
    this.layout()
    viewport.scrollTo(0, 0)
  }

  zoom(step: number) {
    const previous = this.factor
    this.factor = Math.min(12, Math.max(.5, this.factor * step))
    const by = this.factor / previous
    const x = (viewport.scrollLeft + viewport.clientWidth / 2) * by - viewport.clientWidth / 2
    const y = (viewport.scrollTop + viewport.clientHeight / 2) * by - viewport.clientHeight / 2
    this.layout()
    viewport.scrollTo(x, y)
  }

  place(node: HTMLElement, b: Box) {
    if (!this.page) return
    const { width, height } = this.page.canvas
    Object.assign(node.style, {
      left: b.x / width * 100 + '%', top: b.y / height * 100 + '%',
      width: b.w / width * 100 + '%', height: b.h / height * 100 + '%',
    })
  }

  highlight(box?: Box, center = false) {
    if (this.drag) return
    outline.hidden = !box
    if (!box) return
    this.place(outline, box)
    if (center) outline.scrollIntoView({ block: 'center', inline: 'center' })
  }

  overlays(masks: Mask[]) {
    this.masks = masks
    const marks = el('marks')
    marks.replaceChildren()
    if (!this.page || this.preview) return
    for (const mask of masks) {
      if (mask.page !== this.index) continue
      const node = make('div', 'mask')
      this.place(node, mask.box)
      marks.append(node)
    }
    if (this.mode !== 'words') return
    const { width, height } = this.page.canvas
    let count = 0
    for (const line of this.page.lines) {
      for (const word of line) {
        if (++count > 1200) {
          toast('Showing the first 1,200 text areas. Use search or draw over the rest.')
          return
        }
        const box = wordBox([word], width, height)
        if (!box) continue
        const target = make('button', 'hit')
        target.tabIndex = -1
        target.setAttribute('aria-label', 'Cover text at ' + box.x + ', ' + box.y)
        this.place(target, word.box)
        target.onclick = () => this.onToggle({
          id: 'text-' + [this.index, box.x, box.y, box.w, box.h].join('-'),
          box, page: this.index, label: 'Selected text',
        })
        marks.append(target)
      }
    }
  }

  start(e: PointerEvent) {
    if (e.button !== 0 || this.drag || this.mode === 'words' || !this.page || !e.isPrimary) return
    this.highlight()
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop }
    surface.setPointerCapture(e.pointerId)
    outline.classList.add('drawing')
    e.preventDefault()
  }

  selection(e: PointerEvent): Box | null {
    if (!this.drag) return null
    const rect = surface.getBoundingClientRect()
    const sx = display.width / rect.width, sy = display.height / rect.height
    const w = e.clientX - this.drag.x, h = e.clientY - this.drag.y
    if (Math.abs(w) < 2 || Math.abs(h) < 2) return null
    return clip({
      x: (this.drag.x - rect.left) * sx, y: (this.drag.y - rect.top) * sy, w: w * sx, h: h * sy,
    }, display.width, display.height)
  }

  move(e: PointerEvent) {
    if (this.drag?.id !== e.pointerId) return
    if (this.mode === 'pan') {
      viewport.scrollTo(this.drag.left + this.drag.x - e.clientX, this.drag.top + this.drag.y - e.clientY)
      return
    }
    const box = this.selection(e)
    outline.hidden = !box
    if (box) this.place(outline, box)
  }

  end(e: PointerEvent) {
    if (this.drag?.id !== e.pointerId) return
    const box = this.selection(e)
    this.cancel()
    if (box && this.mode === 'draw') this.onAdd(box)
  }

  cancel() {
    if (this.drag && surface.hasPointerCapture(this.drag.id)) surface.releasePointerCapture(this.drag.id)
    this.drag = undefined
    outline.hidden = true
    outline.classList.remove('drawing')
  }
}
