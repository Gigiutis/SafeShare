import { readFile, writeFile, mkdir, readdir, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { build, transform } from 'esbuild'
import { icon, symbols } from './icons.mjs'

const read = path => readFile(path, 'utf8')
const base64 = async path => (await readFile(path)).toString('base64')
const packed = bytes => gzipSync(bytes, { level: 9 }).toString('base64')
const pdf = 'node_modules/pdfjs-dist/'
const core = 'node_modules/tesseract.js-core/'
const fonts = 'node_modules/@fontsource-variable/dm-sans/'
const files = {}
const notices = ['SafeShare 1.0.0', await read('LICENSE')]
for (const dir of ['standard_fonts', 'cmaps', 'wasm']) {
  for (const name of (await readdir(pdf + dir)).sort()) {
    if (name.includes('QUICKJS') || name.startsWith('quickjs') || name.endsWith('.js')) continue
    const path = pdf + dir + '/' + name
    if (name.startsWith('LICENSE')) notices.push(dir + '/' + name, await read(path))
    else files[name] = packed(await readFile(path))
  }
}
for (const path of [
  'pdfjs-dist/LICENSE', 'tesseract.js-core/LICENSE', '@fontsource-variable/dm-sans/LICENSE',
]) notices.push(path, await read('node_modules/' + path))
notices.push(await read('THIRD_PARTY.md'))

// No runtime URL resolution for OCR, fonts or PDF workers, even from file://.
// A classic worker also runs under the opaque origin of a local HTML file.
const pdfScript = await transform(await read(pdf + 'legacy/build/pdf.worker.min.mjs'), {
  format: 'iife', minify: true, legalComments: 'inline', define: { 'import.meta.url': 'location.href' },
})
const assets = {
  pdfWorker: packed(pdfScript.code),
  pdfFiles: files,
  ocrWorker: packed(await read(core + 'tesseract-core-lstm.wasm.js') + '\n;\n' + await read('src/ocr-worker.js')),
  english: await base64('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
  ticket: await base64('public/booking.png'),
  receipt: await base64('public/invoice.pdf'),
}
const result = await build({
  entryPoints: ['src/app.ts'], bundle: true, write: false, minify: true,
  platform: 'browser', target: 'es2022', format: 'iife', charset: 'ascii',
  legalComments: 'inline', define: { 'import.meta.url': 'location.href' },
  plugins: [{
    name: 'embedded-files',
    setup(builder) {
      builder.onResolve({ filter: /^safeshare:assets$/ }, () => ({ path: 'all', namespace: 'embedded' }))
      builder.onLoad({ filter: /.*/, namespace: 'embedded' }, () => ({
        contents: Object.entries(assets).map(([name, content]) => 'export const ' + name + '=' + JSON.stringify(content)).join(';\n'),
      }))
    },
  }],
})
const app = result.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script')
const hash = createHash('sha256').update(app).digest('base64')
const csp = "default-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; " +
  "img-src data: blob: 'self'; style-src 'unsafe-inline'; font-src data: blob:; script-src 'sha256-" + hash +
  "' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; manifest-src 'self'"
const logo = 'data:image/svg+xml;base64,' + await base64('public/icon.svg')
const font = await base64(fonts + 'files/dm-sans-latin-wght-normal.woff2')
const style = (await read('src/style.css')).replace('{{font}}', font)
const illustration = await read('public/drop.svg')
const page = (await read('src/index.html'))
  .replace(/\[\[(\w+)\]\]/g, (_, name) => icon(name))
  .replaceAll('{{logo}}', logo).replace('{{csp}}', csp).replace('{{symbols}}', symbols)
  .replace('{{illustration}}', illustration).replace('{{style}}', () => style)
const credits = notices.join('\n\n').replaceAll('--', '- -')
const shell = manifest => page.replace('{{manifest}}', manifest).replace('{{app}}', () => app) + '\n<!--\n' + credits + '\n-->\n'
const index = shell('<link rel="manifest" href="./app.webmanifest"><link rel="apple-touch-icon" href="data:image/png;base64,' + await base64('public/icon-192.png') + '">')
await mkdir('dist', { recursive: true })
await mkdir('artifacts', { recursive: true })
await writeFile('artifacts/SafeShare.html', shell(''))
await writeFile('dist/index.html', index)
await writeFile('dist/NOTICES.txt', notices.join('\n\n'))
const paths = ['app.webmanifest','icon-192.png','icon-512.png']
for (const path of paths) await copyFile('public/' + path, 'dist/' + path)
const checksum = createHash('sha256').update(index)
for (const path of paths) checksum.update(await readFile('dist/' + path))
const serviceWorker = await read('src/sw.js')
const version = checksum.update(serviceWorker).digest('hex').slice(0, 16)
await writeFile('dist/sw.js', serviceWorker.replace('__VERSION__', version))
console.log('Built dist/ and artifacts/SafeShare.html · ' + (Buffer.byteLength(index) / 1048576).toFixed(1) + ' MiB with offline OCR')
