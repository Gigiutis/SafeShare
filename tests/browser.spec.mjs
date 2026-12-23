import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { inflateSync } from 'node:zlib'
import { png, pdf, jpegWithTags } from './fixtures.mjs'

const portable = pathToFileURL(resolve('artifacts/SafeShare.html')).href
const failures = new WeakMap()

test.beforeEach(async ({ page }) => {
  const errors = []
  failures.set(page, errors)
  page.on('pageerror', error => errors.push(error.message.slice(0, 240)))
  page.on('dialog', async d => { errors.push('Unexpected ' + d.type()); await d.dismiss() })
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 240))
  })
})

test.afterEach(async ({ page }) => {
  expect(failures.get(page)).toEqual([])
})

async function local(page) {
  const network = []
  page.context().on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
  await page.context().setOffline(true)
  await page.goto(portable)
  await expect(page.locator('#choose')).toBeVisible()
  return network
}

async function choose(page, file) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose file' }).click()
  await (await chooser).setFiles(file)
}

async function preview(page) {
  await page.locator('#preview').click()
  await expect(page.locator('#approved')).toBeEnabled()
  await expect(page.locator('#save')).toBeDisabled()
  await expect(page.locator('#display')).toBeVisible()
  await expect(page.locator('.mask')).toHaveCount(0)
}

async function download(page, testInfo, name) {
  await page.locator('#approved').check()
  await expect(page.locator('#save')).toHaveText('Download copy')
  const pending = page.waitForEvent('download')
  await page.locator('#save').click()
  const file = await pending
  expect(file.suggestedFilename()).toBe(name)
  const path = testInfo.outputPath(name)
  await file.saveAs(path)
  return path
}

async function draw(page, x, y, toX, toY) {
  const box = await page.locator('#surface').boundingBox()
  expect(box.width).toBeGreaterThan(30)
  const point = (u,v) => [box.x + box.width*u, box.y + box.height*v]
  await page.mouse.move(...point(x,y))
  await page.mouse.down()
  await page.mouse.move(...point(toX,toY), { steps: 5 })
  await page.mouse.up()
}

async function pixel(page, x, y) {
  return page.locator('#display').evaluate((canvas, [x,y]) =>
    Array.from(canvas.getContext('2d').getImageData(x,y,1,1).data), [x,y])
}

// Decode the export independently from SafeShare, including the Sub prediction.
function readRgb(bytes, width, height) {
  const rows = inflateSync(bytes)
  expect(rows.length).toBe((width*3 + 1)*height)
  const result = Buffer.alloc(width*height*3)
  let src = 0, dst = 0
  for (let y = 0; y < height; ++y) {
    if (rows[src++] !== 1) throw Error('Bad predictor in row ' + y)
    for (let x = 0; x < width*3; x++, dst++) result[dst] = rows[src++] + (x >= 3 ? result[dst-3] : 0)
  }
  return (x, y) => Array.from(result.subarray((y*width + x)*3, (y*width + x + 1)*3))
}

async function cleanPng(path) {
  const bytes = await readFile(path)
  expect(bytes.subarray(1, 4).toString()).toBe('PNG')
  const chunks = []
  let p = 8, idat
  while (p < bytes.length) {
    const n = bytes.readUInt32BE(p)
    const key = bytes.subarray(p + 4, p + 8).toString()
    chunks.push(key)
    if (key === 'IDAT') idat = bytes.subarray(p + 8, p + 8 + n)
    p += n + 12
  }
  expect(p).toBe(bytes.length)
  expect(chunks).toEqual(['IHDR','IDAT','IEND'])
  expect(bytes[25]).toBe(2)
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  return { bytes, width, height, at: readRgb(idat, width, height) }
}

function pdfRasters(bytes) {
  const str = bytes.toString('latin1')
  const matches = [...str.matchAll(/\/Subtype \/Image \/Width (\d+) \/Height (\d+) .*?\/Length (\d+) >>\nstream\n/g)]
  return matches.map(match => {
    const start = match.index + match[0].length
    return readRgb(bytes.subarray(start, start + Number(match[3])), +match[1], +match[2])
  })
}

test('standalone picker, real offline OCR, search, undo, draw, preview, download and clear', async ({ page }, testInfo) => {
  const requests = await local(page)
  const original = await readFile('public/booking.png')
  await choose(page, 'public/booking.png')
  await expect(page.getByText('avery@example.com')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Phone number')).toBeVisible()
  await expect(page.locator('#display')).toBeVisible()
  await page.locator('#tab-meta').click()
  await expect(page.locator('#meta-list')).toContainText('Avery Brooks')
  await page.locator('#tab-details').click()
  await page.getByRole('button',{name:'Cover Email address',exact:true}).click()
  await page.locator('#query').fill('Brooks')
  await page.getByRole('button',{name:'Cover Search result'}).click()
  await page.locator('#query').fill('')
  await draw(page, .77, .75, .51, .66)
  await expect(page.locator('.mask')).toHaveCount(3)
  await page.locator('#undo').click()
  await expect(page.locator('.mask')).toHaveCount(2)
  await page.keyboard.press('Control+Shift+z')
  await expect(page.locator('.mask')).toHaveCount(3)
  await preview(page)
  expect(await pixel(page, 200, 775)).toEqual([0,0,0,255])
  expect(await pixel(page, 700, 620)).toEqual([0,0,0,255])
  await page.locator('#back').click()
  await expect(page.locator('.mask')).toHaveCount(3)
  await preview(page)
  const output = await cleanPng(await download(page, testInfo, 'redacted.png'))
  expect([output.width,output.height]).toEqual([1280,900])
  expect(output.at(200,775)).toEqual([0,0,0])
  expect(output.at(700,620)).toEqual([0,0,0])
  expect(output.at(320,620)).toEqual([0,0,0])
  expect(output.at(100,420)).toEqual([255,255,255])
  expect(await readFile('public/booking.png')).toEqual(original)
  await page.locator('#finish').click()
  await expect(page.locator('#home')).toBeVisible()
  expect(await page.locator('#display').evaluate(c => c.width)).toBe(0)
  await expect(page.locator('body')).not.toContainText('avery@example.com')
  await expect(page.locator('#file')).toHaveValue('')
  expect(requests).toEqual([])
})

test('two-page invoice, hidden text and attachment removal, per-page gate, Poppler rendering', async ({ page }, testInfo) => {
  const requests = await local(page)
  const poppler = (name, ...args) => execFileSync(name, args, { encoding: 'utf8' })
  const original = 'public/invoice.pdf'
  expect(poppler('pdftotext', original,'-')).toContain('INVISIBLE_LAYER_TEST')
  expect(poppler('pdfdetach','-list',original)).toContain('notes.txt')
  await page.locator('#sample-pdf').click()
  await expect(page.locator('#counter')).toHaveText('1 of 2')
  await page.locator('#tab-meta').click()
  const fields = page.locator('#meta-list')
  for (const item of ['Jordan Ellis','INVOICE_XMP_TEST','notes.txt','Annotations or links','Text layer']) {
    await expect(fields).toContainText(item)
  }
  await page.locator('#tab-details').click()
  await page.getByRole('button',{name:'Cover Email address',exact:true}).click()
  await page.locator('#next').click()
  await expect(page.locator('.mask')).toHaveCount(0)
  await expect(page.locator('#findings')).toContainText('casey@example.net')
  await page.locator('#words').click()
  await expect(page.locator('.hit').first()).toBeVisible()
  await page.locator('.hit').first().click()
  await expect(page.locator('.mask')).toHaveCount(1)
  await page.locator('#undo').click()
  await page.locator('#draw').click()
  await draw(page, .09, .5, .5, .59)
  await preview(page)
  await expect(page.locator('#counter')).toHaveText('1 of 2')
  await page.locator('#approved').check()
  await expect(page.locator('#save')).toHaveText('Review next page')
  await page.locator('#save').click()
  await expect(page.locator('#counter')).toHaveText('2 of 2')
  await expect(page.locator('#approved')).toBeEnabled()
  await expect(page.locator('#approved')).not.toBeChecked()
  await expect(page.locator('#save')).toBeDisabled()
  const path = await download(page, testInfo, 'redacted.pdf')
  const data = await readFile(path)
  expect(poppler('pdftotext', path, '-').trim()).toBe('')
  expect(poppler('pdfdetach', '-list', path)).toMatch(/0 embedded files/)
  expect(poppler('pdfinfo', path)).toMatch(/Pages:\s+2/)
  expect(poppler('pdfinfo', path)).toMatch(/Metadata Stream:\s+no/)
  expect(poppler('pdfinfo', '-url', path)).not.toContain('example.invalid')
  expect(poppler('pdfinfo', '-meta', path).trim()).toBe('')
  expect(poppler('pdffonts', path).trim().split('\n')).toHaveLength(2)
  expect(poppler('pdfimages', '-list', path).trim().split('\n')).toHaveLength(4)
  for (const part of ['INVISIBLE_LAYER_TEST','INVOICE_PRIVATE_TEST','INVOICE_XMP_TEST','ATTACHMENT_TEST',
    'Jordan Ellis','/JavaScript','/EmbeddedFiles','/Metadata','/Annots','/Info ','/Font','/AcroForm']) {
    expect(data.includes(Buffer.from(part))).toBe(false)
  }
  const pages = pdfRasters(data)
  expect(pages).toHaveLength(2)
  expect(pages[0](150,615)).toEqual([0,0,0])
  expect(pages[1](150,615)).toEqual([255,255,255])
  expect(pages[1](180,830)).toEqual([0,0,0])
  expect(pages[0](180,830)).not.toEqual([0,0,0])
  await page.locator('#finish').click()
  await choose(page, path)
  await expect(page.locator('#counter')).toHaveText('1 of 2')
  await expect(page.locator('#n-meta')).toHaveText('0')
  expect(await pixel(page,150,615)).toEqual([0,0,0,255])
  expect(requests).toEqual([])
})

test('drop, inert metadata, missing OCR, transparency, numeric redaction and unchanged original', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.Worker = class { constructor() { throw Error('Worker intentionally unavailable') } }
  })
  const requests = await local(page)
  const tag = '<img src="https://example.invalid/blocked" onerror="throw 42">'
  const file = png({ tag })
  await page.locator('#drop').evaluate((target, bytes) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([new Uint8Array(bytes)], 'private-name.png', { type: 'image/png' }))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  }, [...file])
  await expect(page.locator('#scan-note')).toContainText('unavailable')
  await page.locator('#tab-meta').click()
  await expect(page.locator('#meta-list')).toContainText(tag)
  await expect(page.locator('#meta-list img')).toHaveCount(0)
  await page.locator('#coords').click()
  for (const [id, n] of Object.entries({ x:4, y:5, w:10, h:12 })) await page.locator('#' + id).fill(String(n))
  await page.getByRole('button', { name: 'Cover area' }).click()
  await preview(page)
  const output = await cleanPng(await download(page, testInfo, 'redacted.png'))
  expect(output.at(0,0)).toEqual([255,255,255])
  expect(output.at(4,5)).toEqual([0,0,0])
  expect(output.at(13,16)).toEqual([0,0,0])
  expect(output.at(14,16)).toEqual([210,42,22])
  expect(output.bytes.includes(Buffer.from('example.invalid'))).toBe(false)
  expect(requests).toEqual([])
})

test('clipboard, EXIF orientation, GPS and JPEG comments disappear from exported PNG', async ({ page }, testInfo) => {
  await local(page)
  const jpeg = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 300; c.height = 200
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#c02f55'; ctx.fillRect(0,0,300,200)
    return c.toDataURL('image/jpeg').split(',')[1]
  })
  const bytes = jpegWithTags(Buffer.from(jpeg, 'base64'))
  await page.evaluate(bytes => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([new Uint8Array(bytes)], 'camera.jpg', { type:'image/jpeg' }))
    const paste = new ClipboardEvent('paste', { clipboardData, cancelable: true })
    // Firefox ignores the supplied FileList when constructing synthetic clipboard events.
    if (!paste.clipboardData?.files.length) Object.defineProperty(paste, 'clipboardData', { value: clipboardData })
    window.dispatchEvent(paste)
  }, [...bytes])
  await expect(page.locator('#dimensions')).toHaveText('200 × 300 px')
  await page.locator('#tab-meta').click()
  for (const detail of ['GPS location', '12.50000 N 40.25000 W','DemoCam X1','PRIVATE_COMMENT']) {
    await expect(page.locator('#meta-list')).toContainText(detail)
  }
  await preview(page)
  const output = await cleanPng(await download(page, testInfo, 'redacted.png'))
  expect([output.width,output.height]).toEqual([200,300])
  for (const term of ['GPS', 'DemoCam X1','PRIVATE_COMMENT','Exif']) expect(output.bytes.includes(Buffer.from(term))).toBe(false)
})

test('WebP input, cancel edit, delete a mask and confirm close', async ({ page }) => {
  await local(page)
  const webp = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 200; c.height = 150
    return c.toDataURL('image/webp').split(',')[1]
  })
  await choose(page, { name: 'demo.webp', mimeType: 'image/webp', buffer: Buffer.from(webp,'base64') })
  await expect(page.locator('#dimensions')).toHaveText('200 × 150 px')
  await draw(page,.25,.35,.65,.7)
  await page.locator('#close-file').click()
  await page.locator('#keep').click()
  await page.getByRole('button', { name:'Remove redaction 1' }).click()
  await expect(page.locator('.mask')).toHaveCount(0)
  await page.locator('#undo').click()
  await page.locator('#close-file').click()
  await page.locator('#clear').click()
  await expect(page.locator('#home')).toBeVisible()
})

test('malformed and oversized inputs never enter the editor and a valid file still opens', async ({ page }) => {
  await local(page)
  for (const [name, type, buffer, reason] of [
    ['a.png','image/png',Buffer.from('<svg onload="throw 42"></svg>'), /Unsupported/],
    ['a.png','image/png',png({ corrupt: true }), /integrity/],
    ['a.png','image/png',png({ animated: true }), /Animated/],
    ['a.png','image/png',png({ width: 8193 }), /megapixels/],
    ['a.png','image/png',Buffer.alloc(20*1024*1024+1), /20 MiB/],
    ['a.jpeg','image/jpeg',png(), /does not match/],
    ['a.webp','image/webp',Buffer.from('RIFFabcdWEBP'), /malformed/],
    ['a.pdf','application/pdf',Buffer.from('%PDF-1.7\nfake\n%%EOF'), /trailer/],
    ['a.pdf','application/pdf',pdf({ count:13 }), /1–12/],
    ['a.pdf','application/pdf',pdf({ width:5001 }), /8 megapixels/],
    ['a.pdf','application/pdf',pdf({ width:1100, height:1100, count:8 }), /36 megapixels/],
    ['a.pdf','application/pdf',await readFile('tests/locked.pdf'), /Password-protected|Encrypted/],
    ['a.pdf','application/pdf',Buffer.from('%PDF-1.7\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n9\n%%EOF'), /Could not render/],
  ]) {
    await choose(page, { name, mimeType: type, buffer })
    await expect(page.locator('#toast')).toBeVisible()
    await expect(page.locator('#toast')).toHaveText(reason)
    await expect(page.locator('#editor')).toBeHidden()
  }
  await choose(page, { name:'safe.pdf', mimeType:'application/pdf', buffer:pdf({ rotate:90, script:true }) })
  await expect(page.locator('#dimensions')).toHaveText('1584 × 1224 px')
})

test('installed PWA reloads offline and processes both formats without runtime requests or session storage', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once:true }))
  })
  const cachedPaths = () => page.evaluate(async () => {
    const paths = []
    for (const key of await caches.keys()) {
      const cache = await caches.open(key)
      for (const req of await cache.keys()) paths.push(new URL(req.url).pathname)
    }
    return paths.sort()
  })
  expect(await cachedPaths()).toEqual(['/app.webmanifest','/icon-192.png','/icon-512.png','/index.html'])
  await page.context().setOffline(true)
  expect((await page.reload()).fromServiceWorker()).toBe(true)
  const network = []
  page.context().on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
  await page.locator('#sample-image').click()
  await expect(page.getByText('avery@example.com')).toBeVisible({ timeout:30_000 })
  await page.locator('#close-file').click()
  await page.locator('#sample-pdf').click()
  await expect(page.locator('#counter')).toHaveText('1 of 2')
  await preview(page)
  expect(await page.evaluate(async () => [localStorage.length,sessionStorage.length,(await indexedDB.databases()).length])).toEqual([0,0,0])
  expect(await cachedPaths()).toEqual(['/app.webmanifest','/icon-192.png','/icon-512.png','/index.html'])
  expect(network).toEqual([])
  await page.reload()
  await expect(page.locator('#home')).toBeVisible()
  await expect(page.locator('#filename')).toBeEmpty()
})

test('phone layout shows the full viewport and zoomed redactions stay in source coordinates', async ({ page }) => {
  await page.setViewportSize({ width:390, height:844 })
  await local(page)
  await page.locator('#sample-image').click()
  await expect(page.locator('#display')).toBeVisible()
  await page.locator('#in').click()
  await draw(page,.42,.36,.54,.55)
  await page.locator('#scale').click()
  await expect(page.locator('.mask')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await preview(page)
  expect(await pixel(page,630,420)).toEqual([0,0,0,255])
  expect(await page.evaluate(() => document.getElementById('editor').scrollWidth)).toBe(390)
})

test('canceling a stalled PDF worker releases its URL and permits a different file', async ({ page }) => {
  await page.addInitScript(() => {
    const WorkerClass = window.Worker
    const revoke = URL.revokeObjectURL.bind(URL)
    window.workerCount = 0
    window.releases = 0
    URL.revokeObjectURL = url => { window.releases++; revoke(url) }
    window.Worker = class extends WorkerClass {
      constructor(...args) { super(...args); this.number = ++window.workerCount }
      postMessage(...args) {
        if (this.number > 1) super.postMessage(...args)
      }
    }
  })
  await local(page)
  await page.locator('#sample-pdf').click()
  await page.waitForFunction(() => window.workerCount === 1)
  await page.locator('#cancel').click()
  await page.waitForFunction(() => window.releases > 0)
  await expect(page.locator('#editor')).toBeHidden()
  await page.locator('#sample-image').click()
  await expect(page.locator('#dimensions')).toHaveText('1280 × 900 px')
  await page.locator('#stop-scan').click()
  await expect(page.locator('#scan')).toBeEnabled()
  await draw(page,.1,.1,.35,.22)
  await preview(page)
  expect(await pixel(page,200,120)).toEqual([0,0,0,255])
})

test('a rotated page with a document action exports as a rotated raster without scripts', async ({ page }, testInfo) => {
  const requests = await local(page)
  const buffer = pdf({ rotate:90, script:true })
  await choose(page, { name:'rotated.pdf', mimeType:'application/pdf', buffer })
  await expect(page.locator('#dimensions')).toHaveText('1584 × 1224 px')
  await preview(page)
  const path = await download(page, testInfo, 'redacted.pdf')
  const output = await readFile(path)
  expect(output.includes(Buffer.from('/OpenAction'))).toBe(false)
  expect(output.includes(Buffer.from('/JavaScript'))).toBe(false)
  expect(output.includes(Buffer.from('/MediaBox [0 0 792.0000 612.0000]'))).toBe(true)
  expect(pdfRasters(output)[0](30,30)).not.toEqual([255,255,255])
  expect(requests).toEqual([])
})

test('OCR of an image-only PDF can find and cover unredacted image text', async ({ page }, testInfo) => {
  const requests = await local(page)
  await page.locator('#sample-pdf').click()
  await page.getByRole('button',{name:'Cover Email address',exact:true}).click()
  await preview(page)
  await page.locator('#approved').check()
  await page.locator('#save').click()
  await expect(page.locator('#approved')).toBeEnabled()
  const path = await download(page, testInfo, 'redacted.pdf')
  await page.locator('#finish').click()
  await choose(page,path)
  await expect(page.locator('#n-details')).toHaveText('0')
  await page.locator('#next').click()
  await page.locator('#scan').click()
  await expect(page.locator('#scan-note')).toContainText('English OCR', { timeout:30_000 })
  await expect(page.locator('#findings')).toContainText('casey@example.net', { timeout:30_000 })
  await page.getByRole('button',{name:'Cover Email address',exact:true}).click()
  await expect(page.locator('.mask')).toHaveCount(1)
  await preview(page)
  await page.locator('#next').click()
  await expect(page.locator('#approved')).toBeEnabled()
  expect(await pixel(page,170,825)).toEqual([0,0,0,255])
  expect(requests).toEqual([])
})
