export const limits = {
  file: 20 * 1024 * 1024, imagePixels: 24_000_000, imageSide: 8192,
  pages: 12, pagePixels: 8_000_000, pageSide: 5000, totalPixels: 36_000_000,
  lines: 10_000, words: 40_000, findings: 100, metadata: 80,
}

export type Format = 'JPEG' | 'PNG' | 'WebP' | 'PDF'
export type Detail = { label: string, value: string }
export type Box = { x: number, y: number, w: number, h: number }
export type Word = { text: string, box: Box }
export type Sheet = {
  canvas: HTMLCanvasElement
  points?: [number, number]
  lines: Word[][]
  ocr: 'idle' | 'running' | 'done' | 'failed'
  partial?: boolean
}
export type Source = {
  format: Format
  pages: Sheet[]
  details: Detail[]
}
export type Mask = { id: string, page: number, label: string, box: Box }

export class InputError extends Error {}

export function bounded(value: unknown, length = 140): string {
  if (typeof value !== 'string') return ''
  const clean = value.slice(0, length + 1)
    .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu, ' ').trim()
  return clean.length > length ? clean.slice(0, length) + '…' : clean
}

// All boundaries are in source pixels. Round out, including when dragging backwards.
export function clip(box: Box, width: number, height: number, pad = 0): Box | null {
  const x = Math.max(0, Math.floor(Math.min(box.x, box.x + box.w) - pad))
  const y = Math.max(0, Math.floor(Math.min(box.y, box.y + box.h) - pad))
  const w = Math.min(width, Math.ceil(Math.max(box.x, box.x + box.w) + pad)) - x
  const h = Math.min(height, Math.ceil(Math.max(box.y, box.y + box.h) + pad)) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

export function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw new InputError('Not enough memory to draw this file. Try a smaller copy.')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, width, height)
  return canvas
}

export function dispose(pages: Sheet[]) {
  for (const page of pages) {
    page.canvas.width = page.canvas.height = 0
    page.lines = []
  }
}

export class History {
  masks: Mask[] = []
  past: Mask[][] = []
  future: Mask[][] = []

  edit(next: Mask[]) {
    this.past.push(this.masks)
    if (this.past.length > 100) this.past.shift()
    this.future = []
    this.masks = next
  }

  toggle(mask: Mask) {
    this.edit(this.masks.some(item => item.id === mask.id)
      ? this.masks.filter(item => item.id !== mask.id) : [...this.masks, mask])
  }

  move(redo: boolean) {
    const from = redo ? this.future : this.past
    const to = redo ? this.past : this.future
    if (from.length) {
      to.push(this.masks)
      this.masks = from.pop()!
    }
  }
}
