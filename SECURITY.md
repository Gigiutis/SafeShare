# Privacy and security

SafeShare reduces what a shared copy contains. The important boundaries are the loaded app, the browser’s decoders and the visual review by the person exporting the file.

- Use a trusted build and an up-to-date browser. If you use the standalone HTML, you can disconnect before opening it. The PWA needs an initial load of static assets and may check for updates while online. A compromised host or extension could change what runs.
- Selection boxes are editable overlays while working. Only the downloaded output has the selected pixels replaced. Avoid sharing a screenshot of the editor, which may include findings, filenames or metadata.
- OCR can fail, especially on handwriting, small type, other languages and rotated text. PDF text can be invisible or inaccurate. Review every page, including the edges of each black area. Reopen the saved copy and verify its appearance.
- Metadata inspection covers common fields. The exporter does not copy source metadata or attachments. Visible annotations, signatures, comments printed on a page, steganography, barcodes and contextual clues can survive in pixels.
- The app uses memory for the editing session. Closing or reloading releases app state. Browser caches of the app, extensions, OS swap, clipboard history and downloaded files are outside this guarantee.
- Input limits reduce resource use. They cannot guarantee that a malicious file will never exhaust memory, encounter a decoder defect or delay cancellation. Avoid opening a file you suspect is hostile in your day-to-day browser profile.

## Reporting

Use GitHub’s private vulnerability reporting option on the repository Security tab if available. If it is unavailable, open a minimal issue requesting a private contact channel. Omit sensitive details, private files and reproduction steps that could expose someone. Share only synthetic examples through the agreed channel. Include the SafeShare version, browser version, expected behavior and actual result.
