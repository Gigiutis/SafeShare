// Concatenated after the self-contained Tesseract.js LSTM core at build time.
// The worker receives a freshly rendered PNG and model bytes, never a URL.
self.onmessage = async ({ data: { image, model } }) => {
  try {
    const core = await TesseractCore({
      TesseractProgress: p => self.postMessage({ progress: Math.max(0, Math.min(100, Math.round(p))) }),
      printErr: () => {},
    })
    core.FS.writeFile('/eng.traineddata', model)
    core.FS.writeFile('/input', image)
    const api = new core.TessBaseAPI()
    if (api.Init(null, 'eng', 1) !== 0) throw new Error()
    api.SetVariable('tessedit_pageseg_mode', '11') // sparse text
    api.SetVariable('user_defined_dpi', '180')
    if (api.SetImageFile(1, 0) !== 0) throw new Error()
    api.Recognize(null)
    const tsv = api.GetTSVText()
    api.End()
    self.postMessage({ tsv })
  } catch {
    self.postMessage({ failed: true })
  }
}
