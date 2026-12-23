import { deflateSync } from 'node:zlib'
import { chunk } from '../src/export.ts'
import { pngSignature } from '../src/formats.ts'

export function png({ width = 80, height = 64, animated = false, tag = 'NOT_FOR_EXPORT', corrupt = false } = {}) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const row = Buffer.alloc(1 + Math.min(width, 512) * 4)
  for (let x = 0; x < row.length - 1; x += 4) row.set([210, 42, 22, x ? 255 : 0], 1 + x)
  const pixels = deflateSync(Buffer.concat(Array(Math.min(height, 512)).fill(row)))
  const result = Buffer.concat([
    pngSignature, chunk('IHDR', header), chunk('tEXt', Buffer.from('Comment\0' + tag)),
    ...(animated ? [chunk('acTL', Buffer.alloc(8))] : []),
    chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0)),
  ])
  if (corrupt) result[result.length - 17] ^= 1
  return result
}

// Minimal, bounded TIFF with a camera model, timestamp, orientation and GPS IFD.
export function tiff() {
  const data = Buffer.alloc(194)
  data.write('II')
  const short = (at, val) => data.writeUInt16LE(val, at)
  const long = (at, val) => data.writeUInt32LE(val, at)
  const entry = (p, id, type, n, value) => {
    short(p, id); short(p + 2, type); long(p + 4, n); long(p + 8, value)
  }
  short(2, 42); long(4, 8)
  short(8, 4)
  entry(10, 0x0110, 2, 11, 62)
  entry(22, 0x0112, 3, 1, 6)
  entry(34, 0x8825, 4, 1, 92)
  entry(46, 0x0132, 2, 19, 73)
  data.write('DemoCam X1', 62)
  data.write('2031:04:13 13:33:17', 73)
  short(92, 4)
  entry(94, 1, 2, 2, 78)
  entry(106, 2, 5, 3, 146)
  entry(118, 3, 2, 2, 87)
  entry(130, 4, 5, 3, 170)
  for (const [i, value] of [12,30,0,40,15,0].entries()) {
    long(146 + i * 8, value)
    long(150 + i * 8, 1)
  }
  return data
}

export function jpegWithTags(buffer) {
  function segment(marker, payload) {
    const len = Buffer.alloc(2)
    len.writeUInt16BE(payload.length + 2)
    return Buffer.concat([Buffer.from([255, marker]), len, payload])
  }
  return Buffer.concat([
    buffer.subarray(0, 2), segment(225, Buffer.concat([Buffer.from('Exif\0\0'), tiff()])),
    segment(254, Buffer.from('PRIVATE_COMMENT')), buffer.subarray(2),
  ])
}

// Valid classic PDF with controllable page size and count for limits tests.
export function pdf({ count = 1, width = 612, height = 792, script = false, rotate = 0, content = '0.3 0.2 0.5 rg 0 0 60 60 re f' } = {}) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R ' + (script ? '/OpenAction << /S /JavaScript /JS (app.alert\\(42\\)) >>' : '') + ' >>',
    '<< /Type /Pages /Count ' + count + ' /Kids [' + Array.from({ length: count }, (_, i) => (4 + i) + ' 0 R').join(' ') + '] >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ]
  for (let i = 0; i < count; i++) {
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height + '] /Rotate ' +
      rotate + ' /Resources << >> /Contents 3 0 R >>')
  }
  let text = '%PDF-1.7\n'
  let table = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  objects.forEach((obj, index) => {
    table += String(text.length).padStart(10, '0') + ' 00000 n \n'
    text += (index + 1) + ' 0 obj\n' + obj + '\nendobj\n'
  })
  return Buffer.from(text + table + 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + text.length + '\n%%EOF\n')
}
