import { getDocument, PDFWorker, Util, AnnotationMode } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { pdfFiles, pdfWorker } from 'safeshare:assets'
import { unpack, scriptUrl } from './assets.ts'
import { checkDimensions, checkSize, inspectBytes } from './formats.ts'
import { canvasOf, clip, InputError, bounded, dispose, limits } from './model.ts'
import type { Detail, Source, Sheet, Word } from './model.ts'

class BundledResources {
  async fetch({ filename }: { filename: string }) {
    if (!Object.hasOwn(pdfFiles, filename)) throw new Error('Missing built-in PDF resource')
    return unpack(pdfFiles[filename])
  }
}

async function pdfDetails(pdf: PDFDocumentProxy) {
  const details: Detail[] = []
  const { info, metadata } = await pdf.getMetadata()
  const fields = info as Record<string, unknown>
  if (fields.EncryptFilterName) throw new InputError('Encrypted PDFs are unsupported.')
  if (fields.IsXFAPresent) throw new InputError('Dynamic XFA forms cannot be rendered reliably.')
  const common = ['Author', 'Title', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate']
  for (const label of common) {
    if (fields[label]) details.push({ label, value: bounded(fields[label]) })
  }
  if (fields.Custom instanceof Map) details.push({ label: 'Custom fields', value: String(fields.Custom.size) })
  if (metadata) details.push({ label: 'XMP metadata', value: bounded(metadata.get('dc:title')) || 'Present' })
  if (fields.IsAcroFormPresent) details.push({ label: 'Form fields', value: 'Check visible values' })
  if (fields.IsSignaturesPresent) details.push({ label: 'Digital signatures', value: 'Will not remain valid' })
  const attachments = await pdf.getAttachments()
  if (attachments?.size) {
    const names: string[] = []
    for (const attachment of attachments.values()) {
      names.push(bounded(attachment.filename, 50))
      if (names.length === 3) break
    }
    details.push({ label: 'Attachments (' + attachments.size + ')', value: names.join(', ') })
  }
  if (await pdf.hasJSActions()) details.push({ label: 'Document scripts', value: 'Not executed' })
  return details
}

// Native PDF text can include invisible OCR. Highlight full text runs, never
// estimate individual glyph widths from character count in proportional fonts.
async function readText(page: PDFPageProxy, sheet: Sheet) {
  const viewport = page.getViewport({ scale: 2 })
  const { width, height } = sheet.canvas
  const reader = page.streamTextContent().getReader()
  let line: Word[] = []
  let count = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      for (const item of value.items) {
        if (!item.str?.trim()) {
          if (item.hasEOL && line.length) { sheet.lines.push(line); line = [] }
          continue
        }
        if (++count > limits.words || sheet.lines.length >= limits.lines) {
          sheet.partial = true
          await reader.cancel()
          return
        }
        const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform)
        const length = Math.hypot(a, b)
        const advance = item.width * viewport.scale / length
        if (!Number.isFinite(advance)) continue
        const xs = [x - c * .35, x + c * 1.1, x + a * advance - c * .35, x + a * advance + c * 1.1]
        const ys = [y - d * .35, y + d * 1.1, y + b * advance - d * .35, y + b * advance + d * 1.1]
        const left = Math.min(...xs), top = Math.min(...ys)
        const box = clip({ x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top }, width, height)
        if (box) {
          if (item.str.length > 4000) sheet.partial = true
          line.push({ text: item.str.slice(0, 4000), box })
        }
        if (item.hasEOL || line.length >= 128) {
          if (line.length) sheet.lines.push(line)
          line = []
        }
      }
    }
    if (line.length) sheet.lines.push(line)
  } catch {
    sheet.partial = true
  } finally {
    reader.releaseLock()
  }
}

async function renderPages(pdf: PDFDocumentProxy, pages: Sheet[], signal: AbortSignal,
  report: (text: string) => void): Promise<Source> {
  if (pdf.numPages < 1 || pdf.numPages > limits.pages) {
    throw new InputError('Choose a PDF with 1–12 pages.')
  }
  const details = await pdfDetails(pdf)
  // Validate the full document before allocating any page-sized surfaces.
  const plan = []
  let total = 0, annotations = 0, hasText = false
  for (let n = 1; n <= pdf.numPages; n++) {
    signal.throwIfAborted()
    report('Checking page ' + n + ' of ' + pdf.numPages)
    const page = await pdf.getPage(n)
    const viewport = page.getViewport({ scale: 2 })
    const w = Math.ceil(viewport.width), h = Math.ceil(viewport.height)
    checkDimensions(w, h, true)
    total += w * h
    if (total > limits.totalPixels) throw new InputError('PDF exceeds 36 megapixels in total. Try fewer pages.')
    plan.push({ page, viewport, w, h })
  }
  for (const { page, viewport, w, h } of plan) {
    signal.throwIfAborted()
    report('Rendering page ' + (pages.length + 1) + ' of ' + pdf.numPages)
    const canvas = canvasOf(w, h)
    const sheet: Sheet = {
      canvas, points: [viewport.width / 2, viewport.height / 2], lines: [], ocr: 'idle',
    }
    pages.push(sheet)
    const render = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE, background: 'white' })
    await render.promise
    await readText(page, sheet)
    hasText ||= sheet.lines.length > 0
    annotations += (await page.getAnnotations({ intent: 'display' })).length
    page.cleanup()
  }
  if (annotations) details.push({ label: 'Annotations or links', value: String(annotations) + ' · visible appearances may remain' })
  if (hasText) details.push({ label: 'Text layer', value: 'May include invisible text' })
  return { format: 'PDF', pages, details }
}

async function readPdf(bytes: Uint8Array, signal: AbortSignal, report: (text: string) => void): Promise<Source> {
  const pages: Sheet[] = []
  const script = await unpack(pdfWorker)
  signal.throwIfAborted()
  const url = scriptUrl(script)
  let port: Worker | undefined
  let worker: PDFWorker | undefined
  let task: ReturnType<typeof getDocument> | undefined
  let abort: (() => void) | undefined
  let failed = false
  try {
    port = new Worker(url)
    worker = PDFWorker.create({ port, verbosity: 0 })
    const interrupted = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      port!.onerror = () => {
        failed = true
        reject(new InputError('The PDF worker stopped. Try an up-to-date browser.'))
      }
    })
    task = getDocument({
      data: bytes, worker, verbosity: 0, disableWorkerRendering: true,
      useWorkerFetch: false, useSystemFonts: false, BinaryDataFactory: BundledResources,
      disableAutoFetch: true, enableXfa: false, stopAtErrors: true,
      maxImageSize: limits.imagePixels, canvasMaxAreaInBytes: 4 * limits.imagePixels,
    })
    const pdf = await Promise.race([task.promise, interrupted])
    return await Promise.race([renderPages(pdf, pages, signal, report), interrupted])
  } catch (error) {
    dispose(pages)
    if (error instanceof InputError) throw error
    if (error instanceof Error && error.name === 'PasswordException') throw new InputError('Password-protected PDFs are unsupported.')
    throw new InputError('Could not render this PDF. It may be damaged or use unsupported features.')
  } finally {
    if (abort) signal.removeEventListener('abort', abort)
    const cleanup = task?.destroy().catch(() => {})
    if (cleanup && !signal.aborted && !failed) {
      await Promise.race([cleanup, new Promise(resolve => setTimeout(resolve, 1000))])
    }
    worker?.destroy()
    port?.terminate()
    URL.revokeObjectURL(url)
  }
}

export async function inspect(file: File, signal: AbortSignal, report: (text: string) => void): Promise<Source> {
  checkSize(file.size)
  const bytes = new Uint8Array(await file.arrayBuffer())
  signal.throwIfAborted()
  const { format, details, width, height, mime } = inspectBytes(bytes, file.name, file.type)
  if (format === 'PDF') return readPdf(bytes, signal, report)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }), { imageOrientation: 'from-image' })
    .catch(() => { throw new InputError('Could not decode this image. Choose an undamaged original.') })
  try {
    signal.throwIfAborted()
    if (!((bitmap.width === width && bitmap.height === height) || (bitmap.width === height && bitmap.height === width))) {
      throw new InputError('Decoded dimensions do not match the image header.')
    }
    const canvas = canvasOf(bitmap.width, bitmap.height)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    return { format, details, pages: [{ canvas, lines: [], ocr: 'idle' }] }
  } finally {
    bitmap.close()
  }
}
