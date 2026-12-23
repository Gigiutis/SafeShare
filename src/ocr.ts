import { english, ocrWorker } from 'safeshare:assets'
import { scriptUrl, unpack } from './assets.ts'
import { canvasOf, clip, limits } from './model.ts'
import type { Sheet, Word } from './model.ts'

function parse(tsv: string, sheet: Sheet, sx: number, sy: number) {
  const lines: Word[][] = []
  let words: Word[] = [], count = 0
  for (const row of tsv.split('\n')) {
    const fields = row.split('\t')
    if (fields[0] === '4') {
      if (words.length) lines.push(words)
      words = []
    }
    if (fields[0] !== '5' || !fields[11]) continue
    const [x, y, w, h] = fields.slice(6, 10).map(Number)
    const box = clip({ x: x * sx, y: y * sy, w: w * sx, h: h * sy }, sheet.canvas.width, sheet.canvas.height)
    if (box) words.push({ text: fields[11].slice(0, 512), box })
    if (++count >= limits.words || lines.length >= limits.lines) {
      sheet.partial = true
      break
    }
  }
  if (words.length) lines.push(words)
  return lines
}

export async function readImage(sheet: Sheet, signal: AbortSignal, progress: (percent: number) => void) {
  const { width, height } = sheet.canvas
  const scale = Math.min(2, 2600 / Math.max(width, height), Math.sqrt(4_000_000 / (width * height)))
  const input = canvasOf(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
  const sx = width / input.width, sy = height / input.height
  input.getContext('2d')!.drawImage(sheet.canvas, 0, 0, input.width, input.height)
  const png = await new Promise<Blob | null>(resolve => input.toBlob(resolve, 'image/png'))
  input.width = input.height = 0
  if (!png) throw new Error('OCR input unavailable')
  const [script, model, buffer] = await Promise.all([unpack(ocrWorker), unpack(english), png.arrayBuffer()])
  signal.throwIfAborted()
  const url = scriptUrl(script)
  let worker: Worker | undefined
  try {
    const tsv = await new Promise<string>((resolve, reject) => {
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      worker = new Worker(url)
      worker.onmessage = ({ data }) => {
        if (data.failed) reject(new Error('OCR failed'))
        else if (data.progress !== undefined) progress(data.progress)
        else resolve(data.tsv)
      }
      worker.onerror = () => reject(new Error('OCR worker failed'))
      worker.postMessage({ image: new Uint8Array(buffer), model }, [buffer, model.buffer])
    })
    return parse(tsv, sheet, sx, sy)
  } finally {
    worker?.terminate()
    URL.revokeObjectURL(url)
  }
}
