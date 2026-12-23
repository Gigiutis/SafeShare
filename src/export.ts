import { canvasOf, clip, InputError } from './model.ts'
import type { Mask, Sheet } from './model.ts'
import { crc32, pngSignature } from './formats.ts'

type Bytes = Uint8Array<ArrayBuffer>
type Raster = {
  width: number, height: number, points?: [number, number], pixels: Bytes,
}
export type Copy = { previews: Blob[], file: Blob, filename: string }

function uint32(n: number) {
  return Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n)
}

export function chunk(key: string, bytes: Bytes): Bytes {
  const result = new Uint8Array(12 + bytes.length)
  result.set(uint32(bytes.length))
  result.set(new TextEncoder().encode(key), 4)
  result.set(bytes, 8)
  result.set(uint32(crc32(result.subarray(4, -4))), result.length - 4)
  return result
}

// The same lossless RGB scanlines drive both preview and download. Only the
// raster crosses this boundary. No original container, alpha, strings or file name.
export function makePng({ width, height, pixels }: Raster) {
  return new Blob([
    pngSignature,
    chunk('IHDR', Uint8Array.of(...uint32(width), ...uint32(height), 8, 2, 0, 0, 0)),
    chunk('IDAT', pixels),
    chunk('IEND', new Uint8Array()),
  ], { type: 'image/png' })
}

export function makePdf(pages: Raster[]) {
  const parts: BlobPart[] = []
  const offsets = [0]
  let size = 0
  function append(value: string | Bytes) {
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
    parts.push(bytes)
    size += bytes.length
  }
  function object(contents: string, stream?: Bytes) {
    const id = offsets.length
    offsets.push(size)
    append(id + ' 0 obj\n<< ' + contents)
    if (stream) {
      append(' /Length ' + stream.length + ' >>\nstream\n')
      append(stream)
      append('\nendstream\nendobj\n')
    } else append(' >>\nendobj\n')
  }
  append('%PDF-1.7\n%âãÏÓ\n')
  object('/Type /Catalog /Pages 2 0 R')
  object('/Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (3 + 3 * i) + ' 0 R').join(' ') + ']')
  for (const page of pages) {
    const { width, height, pixels, points } = page
    if (!points || !points.every(n => Number.isFinite(n) && n > 0 && n <= 2500)) {
      throw new InputError('Invalid physical page size.')
    }
    const [w, h] = points.map(n => n.toFixed(4))
    const id = offsets.length
    object('/Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im0 ' +
      (id + 1) + ' 0 R >> >> /Contents ' + (id + 2) + ' 0 R')
    object('/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode' +
      ' /DecodeParms << /Predictor 15 /Columns ' + width + ' /Colors 3 /BitsPerComponent 8 >>', pixels)
    object('', new TextEncoder().encode('q\n' + w + ' 0 0 ' + h + ' 0 0 cm\n/Im0 Do\nQ'))
  }
  const xref = size
  append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n')
  for (const offset of offsets.slice(1)) append(String(offset).padStart(10, '0') + ' 00000 n \n')
  append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}

// Work in strips so large images do not require another full RGB buffer.
async function rasterize(page: Sheet, masks: Mask[], signal: AbortSignal): Promise<Raster> {
  const { width, height } = page.canvas
  const strip = canvasOf(width, Math.min(64, height))
  const ctx = strip.getContext('2d')!
  const rects = masks.map(({ box }) => {
    const rect = clip(box, width, height)
    if (!rect) throw new InputError('A redaction is outside the page. Please draw it again.')
    return rect
  })
  const compressor = new CompressionStream('deflate')
  const writer = compressor.writable.getWriter()
  const output = new Response(compressor.readable).arrayBuffer()
  try {
    for (let y = 0; y < height; y += strip.height) {
      signal.throwIfAborted()
      const rows = Math.min(strip.height, height - y)
      ctx.drawImage(page.canvas, 0, y, width, rows, 0, 0, width, rows)
      ctx.fillStyle = '#000'
      for (const r of rects) ctx.fillRect(r.x, r.y - y, r.w, r.h)
      const rgba = ctx.getImageData(0, 0, width, rows).data
      if (ctx.isContextLost() || page.canvas.getContext('2d')!.isContextLost()) {
        throw new InputError('Not enough memory to export. Reopen a smaller file.')
      }
      const rgb = new Uint8Array(rows * (1 + width * 3))
      let j = 0, k = 0
      for (let row = 0; row < rows; row++) {
        rgb[j++] = 1 // PNG Sub filter, reset at each row.
        for (let x = 0; x < width; x++, k += 4) {
          for (let c = 0; c < 3; c++) rgb[j++] = rgba[k + c] - (x ? rgba[k - 4 + c] : 0)
        }
      }
      await writer.write(rgb)
    }
    await writer.close()
    return { width, height, points: page.points, pixels: new Uint8Array(await output) }
  } catch (error) {
    await writer.abort().catch(() => {})
    await output.catch(() => {})
    throw error
  } finally {
    strip.width = strip.height = 0
  }
}

export async function prepareCopy(pages: Sheet[], masks: Mask[], signal: AbortSignal, report: (page: number) => void) {
  const rasters: Raster[] = []
  for (const [i, page] of pages.entries()) {
    report(i + 1)
    rasters.push(await rasterize(page, masks.filter(m => m.page === i), signal))
  }
  const previews = rasters.map(makePng)
  return pages[0].points
    ? { previews, file: makePdf(rasters), filename: 'redacted.pdf' }
    : { previews, file: previews[0], filename: 'redacted.png' }
}
