# SafeShare

Check a screenshot, photo or PDF before you send it. SafeShare shows common private details, lets you cover anything you choose and writes a new file made from the reviewed pixels. Your original stays untouched.

**[Get SafeShare](https://github.com/Gigiutis/SafeShare/releases)** · [Run from source](#run-from-source) · [Privacy and limits](#what-to-check-yourself) · [Contribute a rule](CONTRIBUTING.md)

![SafeShare highlighting an email and covering the phone number and booking reference in a synthetic travel screenshot](docs/review.png)

## Try it offline

1. In [Releases](https://github.com/Gigiutis/SafeShare/releases), download **SafeShare.html**. Open it in a current desktop browser. The single file includes the English OCR model, PDF engine and font. You can disconnect before opening it.
2. Try **Travel booking** or **Studio invoice**. Both examples use invented data. You can also drop one file, choose it from disk or paste an image.
3. Look through **Findings** and **Metadata**. Click a finding to see its area. Choose **Cover** to redact it. Search for a word or switch to **Text** to cover a recognized word or PDF text run. For scanned PDFs, choose **Scan page for text** on each page that needs it.
4. Drag with **Redact** to cover other details. The sliders button accepts exact pixel coordinates. Undo or remove a box if its edges are wrong.
5. Open **Preview & export**. Zoom in, review each page and confirm it before downloading. Share the new `redacted.png` or `redacted.pdf`. Reopen the downloaded copy first.

<details>
<summary>See the start screen, metadata inspection and export review</summary>

![Drop area with two built-in examples](docs/start.png)

![Original PDF metadata, including document author and an embedded file](docs/metadata.png)

![Reviewing the rendered PDF copy before download](docs/preview.png)

</details>

## What changes in the copy

| Input | Output | What changes |
| --- | --- | --- |
| PNG, JPEG or still WebP | Lossless RGB PNG | Opaque black pixels replace covered regions. Transparency is flattened on white. Original metadata, thumbnails and non-pixel chunks are omitted. |
| PDF | Image-only PDF at 144 dpi | A new page tree references one lossless RGB image per page. No source text objects, attachments, JavaScript, links, forms, signatures, XMP or document information are copied. Visible appearances may remain. |

The preview and the export share the same compressed scanlines. Black boxes are editable until export. The new file contains no hidden original layer beneath a box. Width, height, visible page size and anything left visible still convey information. Exports can be larger than the originals.

## What to check yourself

- English OCR and simple rules can miss details or suggest the wrong area. The rules look for email addresses, phone numbers, IPv4 addresses, possible payment cards and US Social Security numbers. PDF text can be invisible or out of alignment. A selection can cover a whole line. Check every edge.
- Review names, faces, handwriting, signatures, barcodes, QR codes, surroundings and reflections yourself. Someone may still infer a covered detail from context. This tool does not detect steganography or guarantee anonymity.
- Metadata inspection lists common fields, including EXIF GPS and device tags when readable. It is not exhaustive. Export constructs a new container even when no metadata was recognized.
- PDF rendering can change fonts, annotations, color, layers or forms. Check the preview against the original. Image-only PDFs lose text search, accessibility tags, live fields and signature validity. Keep the original if any of those matter.
- One file at a time, up to **20 MiB**. Images allow **24 megapixels** and **8,192 pixels per side**. PDFs allow **12 pages**, **8 megapixels per page**, **5,000 pixels per side** and **36 megapixels total** after rendering. Large inputs may exceed a device’s memory sooner. Animated images, encrypted PDFs, XFA, SVG and Office documents are unsupported.

### Local processing

There is no account, telemetry, paid API or file upload. The standalone file needs no server. The installable version loads static app files once and caches only those assets. An online browser can still check for app updates. The app keeps edits in memory. Closing a file or reloading discards them. Your clipboard, downloads, extensions and device backups are outside its control. Read the [security notes](SECURITY.md) before handling sensitive material.

### Install the PWA

Extract **SafeShare-PWA.zip** from Releases and serve the folder at a trusted HTTPS origin or on localhost. Visit it once and open **How it works → Privacy and offline use** to check that caching finished. Use your browser’s install or Add to Home Screen command where available. For a quick local run from the extracted folder, use `python3 -m http.server 4173 --bind 127.0.0.1` and visit [127.0.0.1:4173](http://127.0.0.1:4173/). The standalone HTML is the simpler option for double-click use.

## Run from source

Use Node.js 24 and npm. The initial dependency installation requires network access.

```sh
git clone https://github.com/Gigiutis/SafeShare.git
cd SafeShare
npm ci --ignore-scripts
npm run build
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/) or use `artifacts/SafeShare.html` directly. The local server serves a fixed list of build assets and accepts only GET and HEAD. The static PWA goes in `dist/`. To produce the PWA zip and checksums, run `python3 scripts/package.py` after building.

### Verify the build

Install Poppler command-line tools (`poppler-utils` on Debian/Ubuntu or `poppler` on macOS) and a Playwright browser.

```sh
npx playwright install chromium
npm run verify
```

To use an existing browser, set `CHROMIUM_PATH` to its executable. For Firefox, run `npx playwright install firefox` and `SAFESHARE_BROWSER=firefox npm run test:e2e`.

The tests launch the actual offline file and the served PWA, inspect downloaded pixel data and use Poppler to check PDFs independently. All fixtures are synthetic. See [CONTRIBUTING.md](CONTRIBUTING.md) for a small first change and [the design notes](docs/design.md) for the file boundaries.

## License

[MIT](LICENSE). Bundled engines, data and fonts have [their own licenses](THIRD_PARTY.md).
