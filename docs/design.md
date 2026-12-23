# How a file becomes a copy

### Input

`src/formats.ts` checks the byte limit, signature and container structure before an image decoder or PDF renderer sees the file. It cross-checks the supplied file extension and MIME type, where present. It verifies PNG CRCs and critical ordering, walks JPEG segments and scan boundaries, checks WebP RIFF lengths and dimensions, and checks the PDF header, trailer and cross-reference offset. Accepted images must also decode with consistent dimensions. These are targeted checks. They do not prove that every byte is conformant or safe.

`src/exif.ts` only follows known TIFF directories and bounds directory counts and field sizes. Malformed optional metadata may be reported as unreadable. Metadata values and filenames enter the interface as text.

### Working pages

`src/inspect.ts` builds white-backed canvases. A disposable PDF.js worker receives a byte array. Its auxiliary CMaps, standard fonts and decoders come from an in-memory lookup. The app doesn’t activate document links, execute PDF actions or open attachments. The page plan is checked against the size budget before drawing. Text runs are mapped through the PDF viewport transform. A text layer can contain invisible or inaccurate OCR.

`src/ocr.ts` supplies a freshly rendered PNG and the bundled integer English model to a single-use WebAssembly worker. It scales the working image to at most roughly four megapixels and converts word positions back to source coordinates. Closing the file or stopping the scan terminates the worker. The app can draw redactions without OCR.

`src/rules.ts` reports possible matches. The working state in `src/model.ts` holds page-relative rectangles, with coordinates rounded outwards. Suggestions and masks are separate. Drawing and selection never edit a source canvas. Built-in rules return at most 100 matches per page and direct text selection shows up to 1,200 areas. Search is literal and page-local.

### Output

`src/export.ts` processes the original canvas in strips, paints opaque black rectangles and packs each row as RGB. A PNG Sub filter and Deflate compression produce the image data. The preview decodes a new PNG built from those rows. The PNG download has only IHDR, IDAT and IEND. PDF pages use the same compressed image streams with a PNG predictor. The PDF writer emits a fixed set of objects and accepts only pixel data and bounded numeric geometry.

A preview belongs to exactly one edit state. Returning to Edit discards it and clears all page approvals. Original names never enter the output filename. Closing a file clears the canvases, findings, masks, preview, search string and tracked download URLs. This makes objects available for garbage collection. It does not promise physical erasure from memory.

### Delivery

`scripts/build.mjs` creates a standalone HTML file and an installable web app from the same source. A content security policy blocks fetch and XHR connections. PDF and OCR workers run from local blobs. The service worker precaches four fixed app assets, with a cache name derived from the build and scope. The local development server never accepts uploads. No browser storage API holds user documents or edit history.

The end-to-end tests check the bytes of actual downloads as well as the visible interface. Use `CHROMIUM_PATH=/path/to/chromium node scripts/screenshots.mjs` after building to regenerate the README images.
