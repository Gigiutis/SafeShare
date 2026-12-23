import { InputError, bounded, limits } from './model.ts'
import type { Detail, Format } from './model.ts'
import { exif } from './exif.ts'

export const pngSignature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)

const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; ++i) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})

export function crc32(data: Uint8Array) {
  let n = -1
  for (const byte of data) n = table[(n ^ byte) & 255] ^ (n >>> 8)
  return (n ^ -1) >>> 0
}

export function checkSize(n: number) {
  if (!n) throw new InputError('This file is empty. Choose another file.')
  if (n > limits.file) throw new InputError('This file exceeds the 20 MiB limit. Choose a smaller copy.')
}

function check(ok: unknown, message = 'This file is incomplete or malformed. Choose a valid copy.'): asserts ok {
  if (!ok) throw new InputError(message)
}

export function checkDimensions(w: number, h: number, pdf = false) {
  const max = pdf ? limits.pageSide : limits.imageSide
  check(w > 0 && h > 0 && w <= max && h <= max && w * h <= (pdf ? limits.pagePixels : limits.imagePixels),
    pdf ? 'A PDF page exceeds 8 megapixels or 5,000 pixels per side at 144 dpi.'
      : 'Image exceeds 24 megapixels or 8,192 pixels per side. Resize it first.')
}

export function inspectBytes(b: Uint8Array, name: string, mime: string) {
  checkSize(b.length)
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const u16 = (p: number) => view.getUint16(p)
  const u32 = (p: number, le = false) => view.getUint32(p, le)
  const le24 = (p: number) => b[p] | b[p + 1] << 8 | b[p + 2] << 16
  const text = (p: number, n: number) => new TextDecoder('latin1').decode(b.subarray(p, p + n))
  const details: Detail[] = []
  let width = 0, height = 0, chunks = 0
  const animated = 'Animated images are unsupported. Export a single still frame first.'
  function add(label: string, value = 'Present') {
    if (details.length < limits.metadata) details.push({ label, value: bounded(value) || 'Present' })
    else if (details.length === limits.metadata) details.push({ label: 'More fields', value: 'List shortened' })
  }
  function camera(start: number, size: number) {
    if (details.length > limits.metadata) return
    for (const pair of exif(b.subarray(start, start + size))) add(pair.label, pair.value)
  }
  function png() {
    let data = false, end = false, pastData = false, palette = false
    let color = 0
    for (let p = 8; p < b.length;) {
      check(++chunks < 50_000 && p + 12 <= b.length)
      const size = u32(p), key = text(p + 4, 4), start = p + 8, next = start + size
      check(next + 4 <= b.length && /^[A-Za-z]{4}$/.test(key))
      check(crc32(b.subarray(p + 4, next)) === u32(next), 'PNG integrity check failed. Choose an undamaged original.')
      check(!['acTL', 'fcTL', 'fdAT'].includes(key), animated)
      check(!end && (p !== 8 || key === 'IHDR'))
      if (data && key !== 'IDAT') pastData = true
      if (key === 'IHDR') {
        check(p === 8 && size === 13)
        width = u32(start)
        height = u32(start + 4)
        checkDimensions(width, height)
        const depth = b[start + 8]
        color = b[start + 9]
        check([0, 2, 3, 4, 6].includes(color) && [1, 2, 4, 8, 16].includes(depth))
        check((depth >= 8 || [0,3].includes(color)) && !(depth === 16 && color === 3))
        check(!b[start + 10] && !b[start + 11] && b[start + 12] <= 1)
      } else if (key === 'PLTE') {
        check(!data && !palette && size > 0 && size <= 768 && size % 3 === 0 && ![0, 4].includes(color))
        palette = true
      } else if (key === 'IDAT') {
        check(!pastData && (color !== 3 || palette))
        data = true
      } else if (key === 'IEND') {
        check(data && size === 0 && next + 4 === b.length)
        end = true
      } else if (key === 'eXIf') camera(start, size)
      else if (['tEXt', 'iTXt', 'zTXt'].includes(key)) {
        const [label, value] = text(start, Math.min(250, size)).split('\0')
        add('PNG · ' + bounded(label, 40), key === 'tEXt' ? value : 'Embedded text')
      } else if (key === 'tIME') add('Last modified')
      else if (key === 'iCCP') add('Color profile')
      else if (key === 'pHYs') add('Pixel density')
      else if (key === 'caBX') add('Content credentials')
      else if (key === 'tRNS') add('Transparency', 'Flattened onto white')
      else check(key[0] === key[0].toLowerCase(), 'Unsupported PNG chunk.')
      p = next + 4
    }
    check(end)
    if (color === 4 || color === 6) add('Alpha channel', 'Flattened onto white')
  }

  function jpeg() {
    let scan = false, end = false
    for (let p = 2; p < b.length;) {
      check(++chunks < 50_000 && b[p++] === 255)
      while (b[p] === 255) p++
      const marker = b[p++]
      if (marker === 0xd9) {
        check(scan && p === b.length)
        end = true
        break
      }
      check(marker >= 0xc0 && (marker < 0xd0 || marker > 0xd8) && p + 2 <= b.length)
      const size = u16(p) - 2, start = p + 2
      check(size >= 0 && start + size <= b.length)
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        check(!width && size >= 9 && size === 6 + b[start + 5] * 3)
        height = u16(start + 1)
        width = u16(start + 3)
        checkDimensions(width, height)
      } else if (marker === 0xe1 && size >= 6 && text(start, 6) === 'Exif\0\0') camera(start, size)
      else if (marker === 0xe1) add('XMP or application data')
      else if (marker === 0xed) add('IPTC or Photoshop data')
      else if (marker === 0xfe) add('JPEG comment', text(start, Math.min(size, 150)))
      else if (marker === 0xe2 && text(start, 4) === 'MPF\0') throw new InputError(animated)
      else if (marker >= 0xe2 && marker <= 0xef) add('Application data', 'JPEG APP' + (marker - 0xe0))
      else if (marker === 0xe0 && size > 14) add('Embedded preview or application data')
      p = start + size
      if (marker === 0xda) {
        check(width && height && size >= 6)
        scan = true
        // Entropy-coded data can contain stuffed bytes and restart markers.
        while (p < b.length) {
          if (b[p] !== 255) { p++; continue }
          const next = b[p + 1]
          if (next === 0 || (next >= 0xd0 && next <= 0xd7)) p += 2
          else break
        }
      }
    }
    check(end)
  }

  function webp() {
    check(u32(4, true) === b.length - 8)
    let image = false, extended = false
    for (let p = 12; p < b.length;) {
      check(++chunks < 50_000 && p + 8 <= b.length)
      const key = text(p, 4), size = u32(p + 4, true), start = p + 8
      p = start + size + (size % 2)
      check(p <= b.length)
      check(key !== 'ANIM' && key !== 'ANMF', animated)
      if (key === 'VP8X') {
        check(start === 20 && size === 10)
        check(!(b[start] & 2), animated)
        width = 1 + le24(start + 4)
        height = 1 + le24(start + 7)
        checkDimensions(width, height)
        extended = true
      } else if (key === 'VP8 ' || key === 'VP8L') {
        check(!image && (extended || start === 20))
        let w, h
        if (key === 'VP8 ') {
          check(size >= 10 && le24(start + 3) === 0x2a019d)
          w = view.getUint16(start + 6, true) & 16383
          h = view.getUint16(start + 8, true) & 16383
        } else {
          check(size >= 5 && b[start] === 47)
          const sizeBits = u32(start + 1, true)
          w = 1 + (sizeBits & 16383)
          h = 1 + ((sizeBits >>> 14) & 16383)
        }
        check(!extended || (w === width && h === height))
        width = w
        height = h
        image = true
      } else if (key === 'EXIF') camera(start, size)
      else if (key === 'XMP ') add('XMP metadata')
      else if (key === 'ICCP') add('Color profile')
    }
    check(image)
  }

  function pdf() {
    check(/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(text(0, 10)), 'Unsupported PDF header.')
    const end = text(Math.max(0, b.length - 2048), 2048)
    const match = /startxref\s+(\d{1,12})\s+%%EOF[\t\n\r ]*$/.exec(end)
    check(match && +match[1] < b.length, 'Missing PDF trailer or unexpected trailing data.')
    check(/^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(text(+match[1], 60)), 'Invalid PDF cross-reference table.')
  }

  let format: Format
  if (pngSignature.every((byte, i) => b[i] === byte)) format = 'PNG'
  else if (b[0] === 255 && b[1] === 216 && b[2] === 255) format = 'JPEG'
  else if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') format = 'WebP'
  else if (text(0, 5) === '%PDF-') format = 'PDF'
  else throw new InputError('Unsupported file. Choose a PNG, JPEG, WebP or PDF.')
  const types = { PNG: 'image/png', JPEG: 'image/jpeg', WebP: 'image/webp', PDF: 'application/pdf' }
  const ext = name.toLowerCase().split('.').pop()
  const extensions = { PNG: ['png'], JPEG: ['jpeg','jpg','jpe'], WebP: ['webp'], PDF: ['pdf'] }
  check((!name.includes('.') || extensions[format].includes(ext!)) &&
    (!mime || mime === 'application/octet-stream' || mime === types[format]),
    'File name or type does not match its contents. Choose a correctly named original.')
  if (format === 'PDF') pdf()
  else {
    if (format === 'PNG') png()
    if (format === 'JPEG') jpeg()
    if (format === 'WebP') webp()
    checkDimensions(width, height)
  }
  return { format, details, width, height, mime: types[format] }
}
