import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkSize, crc32, inspectBytes } from '../src/formats.ts'
import { exif } from '../src/exif.ts'
import { InputError, bounded, limits } from '../src/model.ts'
import { png, pdf, tiff } from './fixtures.mjs'

test('CRC-32 standard check value and valid PNG dimensions', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926)
  const info = inspectBytes(png(), 'photo.PNG', 'image/png')
  assert.equal(info.width, 80)
  assert.equal(info.height, 64)
  assert.equal(info.details[0].value, 'NOT_FOR_EXPORT')
})

test('recognizes real examples and does not mutate input', () => {
  for (const [filename, type] of [['invoice.pdf','PDF'],['booking.png','PNG']]) {
    const bytes = readFileSync('public/' + filename)
    const original = Buffer.from(bytes)
    assert.equal(inspectBytes(bytes, filename, '').format, type)
    assert.deepEqual(bytes, original)
  }
})

test('checks size before decoding, including boundary sizes', () => {
  assert.throws(() => checkSize(0), /empty/)
  checkSize(limits.file)
  assert.throws(() => checkSize(limits.file + 1), /20 MiB/)
})

test('EXIF handles bounded nested camera and GPS fields', () => {
  const tags = exif(tiff())
  assert.equal(tags.find(t => t.label === 'Camera model').value, 'DemoCam X1')
  assert.equal(tags.find(t => t.label === 'GPS location').value, '12.50000 N 40.25000 W')
  assert.ok(tags.some(t => t.label === 'Orientation'))
  assert.ok(tags.some(t => t.value === '2031:04:13 13:33:17'))
})

test('EXIF with bad offsets, cycles or missing end does not recurse', () => {
  const bad = tiff()
  bad.writeUInt32LE(0xffffffff, 42)
  assert.match(exif(bad)[0].value, /could not read/)
  bad.writeUInt32LE(8, 42)
  assert.ok(exif(bad).length < 10)
  assert.match(exif(new Uint8Array())[0].value, /could not read/)
})

test('metadata display limits length and strips control characters', () => {
  assert.equal(bounded('a\u202Ename\nb'), 'a name b')
  assert.equal(bounded('abcde', 3), 'abc…')
})

for (const [name, bytes, filename, mime] of [
  ['file extension mismatch', png(), 'secret.jpg', 'image/png'],
  ['MIME mismatch', png(), 'secret.png', 'application/pdf'],
  ['corrupt PNG checksum', png({ corrupt: true }), 'bad.png', ''],
  ['oversized image width', png({ width: 100_000 }), 'large.png', ''],
  ['too many pixels', png({ width: 8000, height: 5000 }), 'large.png', ''],
  ['animated image', png({ animated: true }), 'motion.png', ''],
  ['appended archive', Buffer.concat([png(),Buffer.from('PK\x03\x04')]), 'mix.png', ''],
  ['truncated JPEG', Buffer.from([255,216,255,224,0,30,0,0,255,217]), 'test.jpg', ''],
  ['truncated WebP', Buffer.from('RIFF\x04\x00\x00\x00WEBP','binary'), 'test.webp', ''],
  ['short PDF', Buffer.from('%PDF-1.7\n%%EOF'), 'bad.pdf', ''],
  ['PDF junk trailer', Buffer.concat([pdf(),Buffer.from('additional content')]), 'mix.pdf', ''],
  ['bad PDF xref', Buffer.from(pdf().toString().replace(/startxref\n\d+/, 'startxref\n9999999')), 'bad.pdf',''],
  ['disguised markup', Buffer.from('<svg onload="throw 42"/>'), 'photo.png', 'image/png'],
  ['Office zip', Buffer.from('PK\x03\x04document.xml'), 'draft.docx', ''],
]) test('rejects ' + name, () => assert.throws(() => inspectBytes(bytes, filename, mime), InputError))

test('truncated prefixes lead to a controlled input error', () => {
  for (const [data, name] of [[png(), 'x.png'], [pdf(), 'x.pdf']]) {
    for (let n = 0; n < data.length - 2; n++) {
      assert.throws(() => inspectBytes(data.subarray(0, n), name, ''), InputError)
    }
  }
})
