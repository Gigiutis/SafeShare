import { bounded } from './model.ts'
import type { Detail } from './model.ts'

const labels: Record<number, string> = {
  0x010e: 'Description', 0x010f: 'Camera make', 0x0110: 'Camera model',
  0x0131: 'Software', 0x0132: 'Modified', 0x013b: 'Artist', 0x8298: 'Copyright',
  0x9003: 'Taken', 0x9004: 'Digitized', 0xa430: 'Owner', 0xa431: 'Camera serial',
  0xa434: 'Lens', 0xa435: 'Lens serial', 0xa420: 'Image ID',
}

// Only follow known directories, once each. Bad optional EXIF need not stop re-encoding.
export function exif(bytes: Uint8Array): Detail[] {
  const result: Detail[] = [{ label: 'EXIF', value: 'Camera or editing data' }]
  if (bytes[0] === 69 && bytes[1] === 120) bytes = bytes.subarray(6)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const little = bytes[0] === 0x49
  const u16 = (p: number) => view.getUint16(p, little)
  const u32 = (p: number) => view.getUint32(p, little)
  const ascii = (p: number, n: number) =>
    bounded(new TextDecoder('latin1').decode(bytes.subarray(p, p + Math.min(150, n))))
  const dirs: [number, string][] = []
  try {
    if (![0x4949, 0x4d4d].includes(u16(0)) || u16(2) !== 42) throw new Error()
    dirs.push([u32(4), 'main'])
    for (const [p, kind] of dirs) {
      const size = u16(p)
      if (size > 512 || p + 2 + size * 12 > view.byteLength) throw new Error()
      const gps: string[] = []
      for (let i = 0; i < size; i++) {
        const entry = p + 2 + i * 12
        const tag = u16(entry), type = u16(entry + 2), n = u32(entry + 4)
        const value = u32(entry + 8)
        const text = () => ascii(n <= 4 ? entry + 8 : value, n)
        if (kind === 'gps') {
          if ([1, 3].includes(tag) && type === 2) gps[tag] = text()
          if ([2, 4].includes(tag) && type === 5 && n === 3) {
            const part = (j: number) => u32(value + j) / u32(value + j + 4)
            const degrees = part(0) + part(8) / 60 + part(16) / 3600
            if (Number.isFinite(degrees)) gps[tag] = degrees.toFixed(5)
          }
        } else if (kind === 'main' && (tag === 0x8769 || tag === 0x8825)) {
          const name = tag === 0x8769 ? 'camera' : 'gps'
          if (!dirs.some(d => d[1] === name)) dirs.push([value, name])
        } else if (labels[tag] && type === 2) {
          result.push({ label: labels[tag], value: text() || 'Present' })
        } else if (tag === 0x9286 || tag === 0x927c) {
          result.push({ label: tag === 0x9286 ? 'User comment' : 'Maker notes', value: 'Present' })
        } else if (tag === 0x112 && type === 3) {
          result.push({ label: 'Orientation', value: 'Applied to the image' })
        }
      }
      const next = p + 2 + size * 12
      if (kind === 'main' && next + 4 <= view.byteLength && u32(next)) {
        result.push({ label: 'Extra EXIF directory', value: 'May contain a thumbnail' })
      }
      if (kind === 'gps') {
        const value = gps[2] && gps[4] ? [gps[2], gps[1], gps[4], gps[3]].join(' ') : 'Location tags present'
        result.push({ label: 'GPS location', value })
      }
    }
  } catch {
    result[0].value = 'Present, could not read all fields'
  }
  return result
}
